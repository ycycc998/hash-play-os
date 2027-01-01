import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, sql, type SQL } from 'drizzle-orm';
import {
  cosmeticItems,
  notifications,
  rewardItems,
  rewardRedemptions,
  userCosmetics,
  users,
  type Db,
  type RewardItemRow,
  type RewardRedemptionRow,
} from '@hash-play/database';
import {
  ERROR_CODES,
  isCosmeticAssetKey,
  type AdminRewardItem,
  type AdminRewardRedemptionItem,
  type AdminRewardResponse,
  type CosmeticType,
  type CreateRewardRequest,
  type Paginated,
  type RedeemRewardResponse,
  type RewardGrantType,
  type RewardItem,
  type RewardRedemptionItem,
  type RewardsResponse,
} from '@hash-play/shared-types';
import { AppError, validationError } from '../errors';
import { writeAudit } from '../lib/audit';
import { displayNameForUser } from '../lib/user-view';
import { assertFeatureEnabled } from './features';
import { isNotificationAllowed } from './notification-prefs';
import { getPointsMe, recordLedgerEntryTx } from './points';

export const REWARDS_FLAG = 'v04.rewards';

function toRewardRedemptionItem(row: RewardRedemptionRow): RewardRedemptionItem {
  return {
    id: row.id,
    rewardCode: row.rewardCode,
    costHp: row.costHp,
    grantType: row.grantType as RewardGrantType,
    grantRef: row.grantRef,
    status: 'completed',
    idempotencyKey: row.idempotencyKey,
    createdAt: row.createdAt.toISOString(),
  };
}

function grantedFor(
  grantType: RewardGrantType,
  grantRef: string,
): RedeemRewardResponse['granted'] {
  return {
    grantType,
    grantRef,
    cosmeticCode: grantType === 'cosmetic' ? grantRef : null,
  };
}

/** 用户可领取的内部虚拟权益列表（仅 enabled；标注非现金/不可交易）。 */
export async function listRewards(db: Db, userId: string): Promise<RewardsResponse> {
  const rows = await db
    .select()
    .from(rewardItems)
    .where(eq(rewardItems.enabled, true))
    .orderBy(rewardItems.sortOrder, rewardItems.code);
  const counts = await db
    .select({ rewardCode: rewardRedemptions.rewardCode, n: count() })
    .from(rewardRedemptions)
    .where(eq(rewardRedemptions.userId, userId))
    .groupBy(rewardRedemptions.rewardCode);
  const countMap = new Map(counts.map((c) => [c.rewardCode, Number(c.n ?? 0)]));
  const items: RewardItem[] = rows.map((row) => ({
    code: row.code,
    name: row.name,
    nameKey: row.nameKey,
    descriptionKey: row.descriptionKey,
    costHp: row.costHp,
    grantType: row.grantType as RewardGrantType,
    grantRef: row.grantRef,
    stock: row.stock ?? null,
    perUserLimit: row.perUserLimit ?? null,
    enabled: row.enabled,
    sortOrder: row.sortOrder,
    redeemedByMe: countMap.get(row.code) ?? 0,
    nonCash: true,
    transferable: false,
  }));
  return { items };
}

/**
 * 内部权益领取：
 * 事务内持 feature flag 共享锁（确保未批准/关闭即刻拒绝）→ 锁 users 行 → 幂等预检
 * → 锁 reward_items 行 → 限购/库存校验与条件扣减 → 写负向 HP 账本（XP 不变，余额非负）
 * → 插入只追加 redemptions → 发放 cosmetic 或记录 title/event_pass → 写 reward_redeemed 通知。
 */
export async function redeemReward(
  db: Db,
  userId: string,
  code: string,
  idempotencyKey: string,
  now: Date = new Date(),
): Promise<RedeemRewardResponse> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    await assertFeatureEnabled(txDb, REWARDS_FLAG, true);

    const [user] = await txDb.select().from(users).where(eq(users.id, userId)).for('update');
    if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');

    const [existing] = await txDb
      .select()
      .from(rewardRedemptions)
      .where(
        and(
          eq(rewardRedemptions.userId, userId),
          eq(rewardRedemptions.idempotencyKey, idempotencyKey),
        ),
      )
      .limit(1);
    if (existing) {
      if (existing.rewardCode !== code) {
        throw new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Idempotency key already used');
      }
      const points = await getPointsMe(txDb, userId, now);
      return {
        redemption: toRewardRedemptionItem(existing),
        points,
        granted: grantedFor(existing.grantType as RewardGrantType, existing.grantRef),
        replayed: true,
      };
    }

    const [item] = await txDb
      .select()
      .from(rewardItems)
      .where(eq(rewardItems.code, code))
      .for('update');
    if (!item) throw new AppError(404, ERROR_CODES.REWARD_NOT_FOUND, 'Reward not found');
    if (!item.enabled) throw new AppError(403, ERROR_CODES.REWARD_DISABLED, 'Reward is disabled');

    if (item.perUserLimit != null) {
      const [used] = await txDb
        .select({ n: count() })
        .from(rewardRedemptions)
        .where(
          and(
            eq(rewardRedemptions.userId, userId),
            eq(rewardRedemptions.rewardCode, code),
          ),
        );
      if (Number(used?.n ?? 0) >= item.perUserLimit) {
        throw new AppError(409, ERROR_CODES.REWARD_LIMIT_REACHED, 'Per-user reward limit reached');
      }
    }

    if (item.stock != null) {
      if (item.stock <= 0) {
        throw new AppError(409, ERROR_CODES.REWARD_OUT_OF_STOCK, 'Reward out of stock');
      }
      const decremented = await txDb
        .update(rewardItems)
        .set({ stock: sql`${rewardItems.stock} - 1`, updatedAt: now })
        .where(and(eq(rewardItems.code, code), sql`${rewardItems.stock} > 0`))
        .returning({ code: rewardItems.code });
      if (decremented.length === 0) {
        throw new AppError(409, ERROR_CODES.REWARD_OUT_OF_STOCK, 'Reward out of stock');
      }
    }

    const redemptionId = randomUUID();
    // 扣 HP：applyLedgerDelta 在服务层保证扣后余额不为负（不足抛 400 INSUFFICIENT_POINTS）；XP 不变。
    const ledger = await recordLedgerEntryTx(txDb, {
      userId,
      currency: 'HP',
      delta: -item.costHp,
      reason: 'reward_redeem',
      refType: 'reward_redemption',
      refId: redemptionId,
      idempotencyKey: `reward_redeem:${idempotencyKey}:HP`,
      createdAt: now,
    });
    if (!ledger.inserted) {
      throw new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Idempotency key already used');
    }

    const [redemption] = await txDb
      .insert(rewardRedemptions)
      .values({
        id: redemptionId,
        userId,
        rewardCode: item.code,
        costHp: item.costHp,
        grantType: item.grantType,
        grantRef: item.grantRef,
        status: 'completed',
        idempotencyKey,
        createdAt: now,
      })
      .returning();

    const grantType = item.grantType as RewardGrantType;
    if (grantType === 'cosmetic') {
      const [cosmetic] = await txDb
        .select()
        .from(cosmeticItems)
        .where(eq(cosmeticItems.code, item.grantRef))
        .limit(1);
      if (!cosmetic || !isCosmeticAssetKey(cosmetic.type as CosmeticType, cosmetic.assetKey)) {
        throw new AppError(409, ERROR_CODES.REWARD_DISABLED, 'Reward grant target unavailable');
      }
      await txDb
        .insert(userCosmetics)
        .values({ userId, cosmeticCode: cosmetic.code, acquiredAt: now })
        .onConflictDoNothing({ target: [userCosmetics.userId, userCosmetics.cosmeticCode] });
    }
    // title / event_pass：记录在只追加 reward_redemptions（grant_type + grant_ref）作为用户权益凭据。

    if (user.notifyOptIn && (await isNotificationAllowed(txDb, userId, 'reward_redeemed'))) {
      await txDb.insert(notifications).values({
        userId,
        type: 'reward_redeemed',
        data: {
          redemptionId,
          rewardCode: item.code,
          nameKey: item.nameKey,
          costHp: item.costHp,
          grantType,
          grantRef: item.grantRef,
        },
        createdAt: now,
      });
    }

    const points = await getPointsMe(txDb, userId, now);
    return {
      redemption: toRewardRedemptionItem(redemption!),
      points,
      granted: grantedFor(grantType, item.grantRef),
      replayed: false,
    };
  });
}

export async function listRewardHistory(
  db: Db,
  userId: string,
  page: number,
  pageSize: number,
): Promise<Paginated<RewardRedemptionItem>> {
  const [{ total }] = await db
    .select({ total: count() })
    .from(rewardRedemptions)
    .where(eq(rewardRedemptions.userId, userId));
  const rows = await db
    .select()
    .from(rewardRedemptions)
    .where(eq(rewardRedemptions.userId, userId))
    .orderBy(desc(rewardRedemptions.createdAt), desc(rewardRedemptions.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return {
    items: rows.map(toRewardRedemptionItem),
    page,
    pageSize,
    total: Number(total ?? 0),
  };
}

// ---------- 管理后台 ----------

function toAdminRewardItem(row: RewardItemRow, redemptionCount: number): AdminRewardItem {
  return {
    code: row.code,
    name: row.name,
    nameKey: row.nameKey,
    descriptionKey: row.descriptionKey,
    costHp: row.costHp,
    grantType: row.grantType as RewardGrantType,
    grantRef: row.grantRef,
    stock: row.stock ?? null,
    perUserLimit: row.perUserLimit ?? null,
    enabled: row.enabled,
    sortOrder: row.sortOrder,
    nonCash: true,
    transferable: false,
    redemptionCount,
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function listAdminRewardRows(db: Db): Promise<AdminRewardItem[]> {
  const items = await db
    .select()
    .from(rewardItems)
    .orderBy(rewardItems.sortOrder, rewardItems.code);
  const counts = await db
    .select({ rewardCode: rewardRedemptions.rewardCode, n: count() })
    .from(rewardRedemptions)
    .groupBy(rewardRedemptions.rewardCode);
  const countMap = new Map(counts.map((c) => [c.rewardCode, Number(c.n ?? 0)]));
  return items.map((row) => toAdminRewardItem(row, countMap.get(row.code) ?? 0));
}

export async function listAdminRewards(db: Db): Promise<AdminRewardItem[]> {
  return listAdminRewardRows(db);
}

export async function createAdminReward(
  db: Db,
  input: CreateRewardRequest & {
    admin: { id: string; username: string };
    ip?: string | null;
  },
): Promise<AdminRewardResponse> {
  if (input.grantType === 'cosmetic') {
    const [item] = await db
      .select()
      .from(cosmeticItems)
      .where(eq(cosmeticItems.code, input.grantRef))
      .limit(1);
    if (!item) throw validationError('grantRef must reference an existing cosmetic code');
    if (!isCosmeticAssetKey(item.type as CosmeticType, item.assetKey)) {
      throw validationError('grantRef cosmetic asset key is not whitelisted');
    }
  } else if (!/^[a-z0-9_.:-]{1,64}$/.test(input.grantRef)) {
    throw validationError('grantRef format is invalid');
  }

  const created = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [existing] = await txDb
      .select({ code: rewardItems.code })
      .from(rewardItems)
      .where(eq(rewardItems.code, input.code))
      .limit(1);
    if (existing) {
      throw new AppError(409, ERROR_CODES.REWARD_ALREADY_EXISTS, 'Reward already exists');
    }
    const [row] = await txDb
      .insert(rewardItems)
      .values({
        code: input.code,
        name: input.name,
        nameKey: input.nameKey,
        descriptionKey: input.descriptionKey,
        costHp: input.costHp,
        grantType: input.grantType,
        grantRef: input.grantRef,
        stock: input.stock ?? null,
        perUserLimit: input.perUserLimit ?? null,
        enabled: input.enabled ?? true,
        sortOrder: input.sortOrder ?? 0,
        updatedAt: new Date(),
      })
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.reward.created',
      targetType: 'reward',
      targetId: input.code,
      meta: {
        costHp: input.costHp,
        grantType: input.grantType,
        grantRef: input.grantRef,
        stock: input.stock ?? null,
        perUserLimit: input.perUserLimit ?? null,
      },
      ip: input.ip ?? null,
    });
    return row!;
  });
  return { reward: toAdminRewardItem(created, 0) };
}

export async function updateAdminRewardEnabled(
  db: Db,
  input: { admin: { id: string; username: string }; code: string; enabled: boolean; ip?: string | null },
): Promise<AdminRewardResponse> {
  const updated = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [existing] = await txDb
      .select()
      .from(rewardItems)
      .where(eq(rewardItems.code, input.code))
      .limit(1);
    if (!existing) throw new AppError(404, ERROR_CODES.REWARD_NOT_FOUND, 'Reward not found');
    const [row] = await txDb
      .update(rewardItems)
      .set({ enabled: input.enabled, updatedAt: new Date() })
      .where(eq(rewardItems.code, input.code))
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.reward.updated',
      targetType: 'reward',
      targetId: input.code,
      meta: { from: existing.enabled, to: input.enabled },
      ip: input.ip ?? null,
    });
    return row!;
  });
  const [countRow] = await db
    .select({ n: count() })
    .from(rewardRedemptions)
    .where(eq(rewardRedemptions.rewardCode, input.code));
  return { reward: toAdminRewardItem(updated, Number(countRow?.n ?? 0)) };
}

export async function listAdminRewardRedemptions(
  db: Db,
  query: { page: number; pageSize: number; rewardCode?: string; userId?: string },
): Promise<Paginated<AdminRewardRedemptionItem>> {
  const conditions: SQL[] = [];
  if (query.rewardCode) conditions.push(eq(rewardRedemptions.rewardCode, query.rewardCode));
  if (query.userId) conditions.push(eq(rewardRedemptions.userId, query.userId));
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [totalRow] = await db.select({ total: count() }).from(rewardRedemptions).where(where);
  const rows = await db
    .select({
      redemption: rewardRedemptions,
      nickname: users.nickname,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
    })
    .from(rewardRedemptions)
    .leftJoin(users, eq(users.id, rewardRedemptions.userId))
    .where(where)
    .orderBy(desc(rewardRedemptions.createdAt), desc(rewardRedemptions.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);

  return {
    items: rows.map((r) => ({
      ...toRewardRedemptionItem(r.redemption),
      userId: r.redemption.userId,
      userDisplayName: displayNameForUser({
        id: r.redemption.userId,
        nickname: r.nickname,
        firstName: r.firstName ?? '',
        lastName: r.lastName,
        username: r.username,
      }),
    })),
    page: query.page,
    pageSize: query.pageSize,
    total: Number(totalRow?.total ?? 0),
  };
}
