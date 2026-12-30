import { randomBytes, randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, gte, inArray } from 'drizzle-orm';
import {
  chestCommitments,
  chestPools,
  cosmeticItems,
  userChestOpenings,
  userCosmetics,
  users,
  type ChestPoolRow,
  type Db,
  type UserChestOpeningRow,
} from '@hash-play/database';
import { commitment, deriveChestRoll, pickChestLoot } from '@hash-play/game-engine';
import { getDayStartUtc } from '@hash-play/point-engine';
import {
  CHEST_LOOT_KINDS,
  CHEST_NONCE,
  ERROR_CODES,
  type AdminChestPoolItem,
  type AdminChestPoolResponse,
  type AdminChestsResponse,
  type ChestCommitmentResponse,
  type ChestLootEntry,
  type ChestLootEntryInput,
  type ChestLootKind,
  type ChestOpenResponse,
  type ChestOpeningItem,
  type ChestPoolItem,
  type ChestReward,
  type ChestsResponse,
  type UpdateAdminChestPoolRequest,
} from '@hash-play/shared-types';
import { AppError, mapDbError, validationError } from '../errors';
import { writeAudit } from '../lib/audit';
import { isFlagOn } from './features';
import { getPointsMe, recordLedgerEntryTx, type AdminActor } from './points';

/** 探索宝箱统一受 v10.explore_chest 控制（默认关闭，关闭时 403 FEATURE_DISABLED）。 */
export const CHEST_FLAG = 'v10.explore_chest';
export const CHEST_REWARD_REASON = 'chest_open';

const LOOT_CODE_RE = /^[a-z0-9_]{1,64}$/;
const MAX_LOOT_ENTRIES = 20;

async function assertChestOn(db: Db): Promise<void> {
  if (!(await isFlagOn(db, CHEST_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
}

function isLootKind(value: unknown): value is ChestLootKind {
  return typeof value === 'string' && (CHEST_LOOT_KINDS as readonly string[]).includes(value);
}

/** 读取库内概率表为公开 DTO（库层触发器已保证合计严格 100）。 */
export function parseLootTable(raw: unknown): ChestLootEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: ChestLootEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const code = typeof obj.code === 'string' ? obj.code : '';
    const kind = isLootKind(obj.kind) ? obj.kind : null;
    const probability = typeof obj.probability === 'number' ? obj.probability : 0;
    if (!LOOT_CODE_RE.test(code) || !kind) continue;
    entries.push({
      code,
      nameKey: typeof obj.nameKey === 'string' && obj.nameKey.length > 0 ? obj.nameKey : `chests.loot.${code}`,
      kind,
      amount: typeof obj.amount === 'number' && Number.isInteger(obj.amount) && obj.amount >= 0 ? obj.amount : 0,
      cosmeticCode: typeof obj.cosmeticCode === 'string' && obj.cosmeticCode.length > 0 ? obj.cosmeticCode : null,
      probability,
    });
  }
  return entries;
}

/**
 * 校验并归一化管理端提交的概率表：
 * - 每档 probability 为 1–100 整数，且合计必须严格等于 100（否则 400 VALIDATION_ERROR）
 * - hp / xp 档必须提供正整数 amount；cosmetic 档必须引用已存在的内置装饰 code
 * - 不接受任何价格/付费/现金/可交易字段（strict schema 已先拒绝）
 */
async function validateLootTableInput(db: Db, input: ChestLootEntryInput[]): Promise<ChestLootEntry[]> {
  if (input.length < 1 || input.length > MAX_LOOT_ENTRIES) {
    throw validationError(`Loot table must contain 1-${MAX_LOOT_ENTRIES} entries`);
  }
  const seenCodes = new Set<string>();
  const cosmeticCodes = new Set<string>();
  const normalized: ChestLootEntry[] = [];
  let total = 0;
  for (const entry of input) {
    if (!LOOT_CODE_RE.test(entry.code)) throw validationError('Invalid loot code');
    if (seenCodes.has(entry.code)) throw validationError('Duplicate loot code');
    seenCodes.add(entry.code);
    if (!Number.isInteger(entry.probability) || entry.probability < 1 || entry.probability > 100) {
      throw validationError('Loot probability must be an integer between 1 and 100');
    }
    total += entry.probability;
    if (entry.kind === 'cosmetic') {
      if (typeof entry.cosmeticCode !== 'string' || !LOOT_CODE_RE.test(entry.cosmeticCode)) {
        throw validationError('Cosmetic loot requires a valid cosmeticCode');
      }
      if (entry.amount !== undefined && entry.amount !== 0) {
        throw validationError('Cosmetic loot amount must be 0');
      }
      cosmeticCodes.add(entry.cosmeticCode);
      normalized.push({
        code: entry.code,
        nameKey: entry.nameKey ?? `chests.loot.${entry.code}`,
        kind: 'cosmetic',
        amount: 0,
        cosmeticCode: entry.cosmeticCode,
        probability: entry.probability,
      });
    } else {
      if (entry.cosmeticCode !== undefined && entry.cosmeticCode !== null) {
        throw validationError('Only cosmetic loot may set cosmeticCode');
      }
      if (typeof entry.amount !== 'number' || !Number.isInteger(entry.amount) || entry.amount < 1 || entry.amount > 100000) {
        throw validationError('HP/XP loot requires a positive integer amount');
      }
      normalized.push({
        code: entry.code,
        nameKey: entry.nameKey ?? `chests.loot.${entry.code}`,
        kind: entry.kind,
        amount: entry.amount,
        cosmeticCode: null,
        probability: entry.probability,
      });
    }
  }
  if (total !== 100) throw validationError('Loot table probabilities must sum to exactly 100');
  if (cosmeticCodes.size > 0) {
    const rows = await db
      .select({ code: cosmeticItems.code })
      .from(cosmeticItems)
      .where(inArray(cosmeticItems.code, [...cosmeticCodes]));
    const found = new Set(rows.map((row) => row.code));
    for (const code of cosmeticCodes) {
      if (!found.has(code)) throw validationError(`Unknown cosmetic code: ${code}`);
    }
  }
  return normalized;
}

function randomSeed(): string {
  return randomBytes(32).toString('hex');
}

async function ensureCommitment(db: Db, userId: string, now: Date): Promise<ChestCommitmentResponse> {
  const seed = randomSeed();
  await db
    .insert(chestCommitments)
    .values({ userId, serverSeed: seed, serverSeedHash: commitment(seed), createdAt: now })
    .onConflictDoNothing();
  const [row] = await db.select().from(chestCommitments).where(eq(chestCommitments.userId, userId));
  return {
    serverSeedHash: row!.serverSeedHash,
    createdAt: row!.createdAt.toISOString(),
  };
}

async function buildUserChestView(db: Db, pool: ChestPoolRow, userId: string, now: Date): Promise<ChestPoolItem> {
  const dayStart = getDayStartUtc(now);
  const [todayRow] = await db
    .select({ n: count() })
    .from(userChestOpenings)
    .where(
      and(
        eq(userChestOpenings.userId, userId),
        eq(userChestOpenings.poolCode, pool.code),
        gte(userChestOpenings.createdAt, dayStart),
      ),
    );
  const [last] = await db
    .select()
    .from(userChestOpenings)
    .where(and(eq(userChestOpenings.userId, userId), eq(userChestOpenings.poolCode, pool.code)))
    .orderBy(desc(userChestOpenings.createdAt), desc(userChestOpenings.id))
    .limit(1);
  const openedToday = Number(todayRow?.n ?? 0);
  const nextAvailable = last ? new Date(last.createdAt.getTime() + pool.cooldownSeconds * 1000) : null;
  return {
    code: pool.code,
    nameKey: pool.nameKey,
    descriptionKey: pool.descriptionKey,
    enabled: pool.enabled,
    cooldownSeconds: pool.cooldownSeconds,
    dailyLimit: pool.dailyLimit,
    lootTable: parseLootTable(pool.lootTableJson),
    openedToday,
    remainingToday: Math.max(0, pool.dailyLimit - openedToday),
    lastOpenedAt: last ? last.createdAt.toISOString() : null,
    nextAvailableAt: nextAvailable ? nextAvailable.toISOString() : null,
  };
}

function toReward(row: UserChestOpeningRow): ChestReward {
  const raw = (row.rewardJson && typeof row.rewardJson === 'object' ? row.rewardJson : {}) as Record<string, unknown>;
  const kind = isLootKind(raw.kind) ? raw.kind : 'hp';
  return {
    lootCode: typeof raw.lootCode === 'string' ? raw.lootCode : row.lootCode,
    kind,
    amount: typeof raw.amount === 'number' ? raw.amount : 0,
    cosmeticCode: typeof raw.cosmeticCode === 'string' ? raw.cosmeticCode : null,
    granted: raw.granted === true,
  };
}

function toOpeningItem(row: UserChestOpeningRow): ChestOpeningItem {
  return {
    id: row.id,
    poolCode: row.poolCode,
    lootCode: row.lootCode,
    reward: toReward(row),
    serverSeed: row.serverSeed,
    serverSeedHash: row.serverSeedHash,
    clientSeed: row.clientSeed,
    nonce: row.nonce,
    roll: row.roll,
    idempotencyKey: row.idempotencyKey,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listChests(db: Db, userId: string, now: Date = new Date()): Promise<ChestsResponse> {
  await assertChestOn(db);
  const commitmentView = await ensureCommitment(db, userId, now);
  const pools = await db
    .select()
    .from(chestPools)
    .where(eq(chestPools.enabled, true))
    .orderBy(asc(chestPools.sortOrder), asc(chestPools.code));
  const items: ChestPoolItem[] = [];
  for (const pool of pools) {
    items.push(await buildUserChestView(db, pool, userId, now));
  }
  return { items, commitment: commitmentView };
}

export async function getChestCommitment(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<ChestCommitmentResponse> {
  await assertChestOn(db);
  return ensureCommitment(db, userId, now);
}

export async function openChest(
  db: Db,
  userId: string,
  rawCode: string,
  body: { commitmentHash?: string; idempotencyKey: string; clientSeed?: string },
  now: Date = new Date(),
): Promise<ChestOpenResponse> {
  await assertChestOn(db);
  const code = rawCode.trim();
  try {
    return await db.transaction(async (tx) => {
      const txDb = tx as unknown as Db;
      // 用户行锁强校验冷却/日限/幂等：同一用户并发的开箱请求串行化，仅 1 次成功
      await txDb.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
      const [pool] = await txDb.select().from(chestPools).where(eq(chestPools.code, code)).for('share');
      if (!pool) throw new AppError(404, ERROR_CODES.CHEST_NOT_FOUND, 'Chest not found');
      if (!pool.enabled) throw new AppError(403, ERROR_CODES.CHEST_DISABLED, 'Chest is disabled');

      const [existing] = await txDb
        .select()
        .from(userChestOpenings)
        .where(and(eq(userChestOpenings.userId, userId), eq(userChestOpenings.idempotencyKey, body.idempotencyKey)));
      if (existing) {
        if (existing.poolCode !== code) {
          throw new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Idempotency key used for another chest');
        }
        if (body.clientSeed !== undefined && body.clientSeed !== existing.clientSeed) {
          throw new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Idempotency key used with a different clientSeed');
        }
        const commitmentView = await ensureCommitment(txDb, userId, now);
        const chest = await buildUserChestView(txDb, pool, userId, now);
        const points = await getPointsMe(txDb, userId, now);
        return { opening: toOpeningItem(existing), chest, points, nextCommitment: commitmentView, replayed: true };
      }

      const [last] = await txDb
        .select()
        .from(userChestOpenings)
        .where(and(eq(userChestOpenings.userId, userId), eq(userChestOpenings.poolCode, code)))
        .orderBy(desc(userChestOpenings.createdAt), desc(userChestOpenings.id))
        .limit(1);
      if (last && last.createdAt.getTime() + pool.cooldownSeconds * 1000 > now.getTime()) {
        throw new AppError(409, ERROR_CODES.CHEST_COOLDOWN, 'Chest is cooling down');
      }

      const dayStart = getDayStartUtc(now);
      const [todayRow] = await txDb
        .select({ n: count() })
        .from(userChestOpenings)
        .where(
          and(
            eq(userChestOpenings.userId, userId),
            eq(userChestOpenings.poolCode, code),
            gte(userChestOpenings.createdAt, dayStart),
          ),
        );
      if (Number(todayRow?.n ?? 0) >= pool.dailyLimit) {
        throw new AppError(409, ERROR_CODES.CHEST_DAILY_LIMIT_REACHED, 'Daily chest limit reached');
      }

      // 冷却/日限通过后再校验承诺（并发失败者返回冷却/日限错误；过期承诺不消耗）
      const [pending] = await txDb.select().from(chestCommitments).where(eq(chestCommitments.userId, userId));
      if (!pending) throw new AppError(409, ERROR_CODES.COMMITMENT_REQUIRED, 'Load the chest commitment first');
      if (body.commitmentHash && body.commitmentHash !== pending.serverSeedHash) {
        throw new AppError(409, ERROR_CODES.COMMITMENT_MISMATCH, 'Commitment changed, reload and try again');
      }

      const lootTable = parseLootTable(pool.lootTableJson);
      const clientSeed = body.clientSeed ?? userId;
      const roll = deriveChestRoll(pending.serverSeed, clientSeed, CHEST_NONCE);
      const entry = pickChestLoot(lootTable, roll);
      const openingId = randomUUID();

      if (entry.kind === 'cosmetic' && entry.cosmeticCode) {
        const [item] = await txDb
          .select({ code: cosmeticItems.code })
          .from(cosmeticItems)
          .where(eq(cosmeticItems.code, entry.cosmeticCode));
        if (!item) throw new AppError(409, ERROR_CODES.CHEST_DISABLED, 'Chest reward target unavailable');
      }

      const rewardJson: Record<string, unknown> = {
        lootCode: entry.code,
        kind: entry.kind,
        amount: entry.amount,
        cosmeticCode: entry.cosmeticCode ?? null,
        granted: true,
      };
      const [inserted] = await txDb
        .insert(userChestOpenings)
        .values({
          id: openingId,
          userId,
          poolCode: code,
          serverSeed: pending.serverSeed,
          serverSeedHash: pending.serverSeedHash,
          clientSeed,
          nonce: CHEST_NONCE,
          roll,
          lootCode: entry.code,
          rewardJson,
          idempotencyKey: body.idempotencyKey,
          createdAt: now,
        })
        .returning();

      if (entry.kind === 'hp' && entry.amount > 0) {
        await recordLedgerEntryTx(txDb, {
          userId,
          currency: 'HP',
          delta: entry.amount,
          reason: CHEST_REWARD_REASON,
          refType: 'chest_opening',
          refId: openingId,
          idempotencyKey: `chest:${openingId}:HP`,
          createdAt: now,
        });
      } else if (entry.kind === 'xp' && entry.amount > 0) {
        await recordLedgerEntryTx(txDb, {
          userId,
          currency: 'XP',
          delta: entry.amount,
          reason: CHEST_REWARD_REASON,
          refType: 'chest_opening',
          refId: openingId,
          idempotencyKey: `chest:${openingId}:XP`,
          createdAt: now,
        });
      } else if (entry.kind === 'cosmetic' && entry.cosmeticCode) {
        await txDb
          .insert(userCosmetics)
          .values({ userId, cosmeticCode: entry.cosmeticCode, acquiredAt: now })
          .onConflictDoNothing();
      }

      // 消耗当前承诺并轮换下一轮承诺（揭示后公开 serverSeed）
      const nextSeed = randomSeed();
      const nextHash = commitment(nextSeed);
      await txDb
        .update(chestCommitments)
        .set({ serverSeed: nextSeed, serverSeedHash: nextHash, createdAt: now })
        .where(eq(chestCommitments.userId, userId));

      const chest = await buildUserChestView(txDb, pool, userId, now);
      const points = await getPointsMe(txDb, userId, now);
      return {
        opening: toOpeningItem(inserted!),
        chest,
        points,
        nextCommitment: { serverSeedHash: nextHash, createdAt: now.toISOString() },
        replayed: false,
      };
    });
  } catch (error) {
    const mapped = mapDbError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

function adminChestView(row: ChestPoolRow, openingCount: number): AdminChestPoolItem {
  return {
    code: row.code,
    nameKey: row.nameKey,
    descriptionKey: row.descriptionKey,
    lootTable: parseLootTable(row.lootTableJson),
    cooldownSeconds: row.cooldownSeconds,
    dailyLimit: row.dailyLimit,
    enabled: row.enabled,
    sortOrder: row.sortOrder,
    openingCount,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listAdminChests(db: Db): Promise<AdminChestsResponse> {
  await assertChestOn(db);
  const pools = await db.select().from(chestPools).orderBy(asc(chestPools.sortOrder), asc(chestPools.code));
  const counts = await db
    .select({ code: userChestOpenings.poolCode, n: count() })
    .from(userChestOpenings)
    .groupBy(userChestOpenings.poolCode);
  return {
    items: pools.map((pool) => adminChestView(pool, Number(counts.find((row) => row.code === pool.code)?.n ?? 0))),
  };
}

export async function updateAdminChestPool(
  db: Db,
  input: {
    admin: AdminActor;
    code: string;
    body: UpdateAdminChestPoolRequest;
    ip: string | null;
    now?: Date;
  },
): Promise<AdminChestPoolResponse> {
  await assertChestOn(db);
  const { admin, code, body, ip } = input;
  const now = input.now ?? new Date();
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [before] = await txDb.select().from(chestPools).where(eq(chestPools.code, code)).for('update');
    if (!before) throw new AppError(404, ERROR_CODES.CHEST_NOT_FOUND, 'Chest not found');

    const patch: Partial<typeof chestPools.$inferInsert> = { updatedAt: now };
    if (body.enabled !== undefined) patch.enabled = body.enabled;
    if (body.cooldownSeconds !== undefined) patch.cooldownSeconds = body.cooldownSeconds;
    if (body.dailyLimit !== undefined) patch.dailyLimit = body.dailyLimit;
    if (body.lootTable !== undefined) {
      const lootTable = await validateLootTableInput(txDb, body.lootTable);
      patch.lootTableJson = lootTable;
    }
    const [after] = await txDb.update(chestPools).set(patch).where(eq(chestPools.code, code)).returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: admin.id,
      actorLabel: admin.username,
      action: 'admin.chest.updated',
      targetType: 'chest_pool',
      targetId: code,
      meta: {
        before: {
          enabled: before.enabled,
          cooldownSeconds: before.cooldownSeconds,
          dailyLimit: before.dailyLimit,
          lootTable: parseLootTable(before.lootTableJson),
        },
        after: {
          enabled: after!.enabled,
          cooldownSeconds: after!.cooldownSeconds,
          dailyLimit: after!.dailyLimit,
          lootTable: parseLootTable(after!.lootTableJson),
        },
      },
      ip,
    });
    const [counts] = await txDb
      .select({ n: count() })
      .from(userChestOpenings)
      .where(eq(userChestOpenings.poolCode, code));
    return { chest: adminChestView(after!, Number(counts?.n ?? 0)) };
  });
}
