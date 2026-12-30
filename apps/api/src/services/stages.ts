import { randomBytes } from 'node:crypto';
import { and, asc, count, eq, gte, sql } from 'drizzle-orm';
import {
  stageDefinitions,
  userStagePlays,
  userStageProgress,
  users,
  type Db,
  type StageDefinitionRow,
  type UserStagePlayRow,
} from '@hash-play/database';
import { DERIVATION, commitment, deriveRoll, evaluate, ruleDefinition, type GameCode } from '@hash-play/game-engine';
import { getDayStartUtc } from '@hash-play/point-engine';
import {
  ERROR_CODES,
  STAGE_DEFAULT_DAILY_PLAY_LIMIT,
  STAGE_RULE_EVALUATIONS,
  type AdminStageItem,
  type AdminStageResponse,
  type AdminStagesResponse,
  type StageClaimResponse,
  type StageItem,
  type StagePlayItem,
  type StagePlayResponse,
  type StageRule,
  type StageRuleEvaluation,
  type StagesResponse,
  type StageVerificationResponse,
} from '@hash-play/shared-types';
import { AppError, mapDbError } from '../errors';
import { writeAudit } from '../lib/audit';
import { isFlagOn } from './features';
import { getPointsMe, recordLedgerEntryTx, type AdminActor } from './points';

/** 哈希闯关统一受 v10.hash_stages 控制（默认关闭，关闭时 403 FEATURE_DISABLED）。 */
export const STAGES_FLAG = 'v10.hash_stages';
export const STAGE_REWARD_REASON = 'stage_reward';

async function assertStagesOn(db: Db): Promise<void> {
  if (!(await isFlagOn(db, STAGES_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
}

export function parseStageRule(raw: unknown): StageRule {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const evaluation =
    typeof obj.evaluation === 'string' && (STAGE_RULE_EVALUATIONS as readonly string[]).includes(obj.evaluation)
      ? (obj.evaluation as StageRuleEvaluation)
      : 'parity';
  const canonicalOptions = ruleDefinition(evaluation as GameCode).options;
  const options =
    Array.isArray(obj.options) && obj.options.length > 0 && obj.options.every((o) => typeof o === 'string')
      ? (obj.options as string[])
      : canonicalOptions;
  const target = typeof obj.target === 'string' && options.includes(obj.target) ? obj.target : (options[0] ?? '');
  const dailyPlayLimit =
    typeof obj.dailyPlayLimit === 'number' && Number.isInteger(obj.dailyPlayLimit) && obj.dailyPlayLimit >= 1
      ? obj.dailyPlayLimit
      : STAGE_DEFAULT_DAILY_PLAY_LIMIT;
  const derivation = typeof obj.derivation === 'string' ? obj.derivation : DERIVATION;
  const summaryKey = typeof obj.summaryKey === 'string' ? obj.summaryKey : `stages.${evaluation}.rule`;
  return { derivation, evaluation, options, target, dailyPlayLimit, summaryKey };
}

function toPlayItem(row: UserStagePlayRow): StagePlayItem {
  return {
    id: row.id,
    stageNo: row.stageNo,
    rulesVersion: row.rulesVersion,
    evaluation: row.evaluation as StageRuleEvaluation,
    target: row.target,
    outcome: row.outcome,
    clientSeed: row.clientSeed,
    serverSeed: row.serverSeed,
    serverSeedHash: row.serverSeedHash,
    nonce: row.nonce,
    roll: row.roll,
    hit: row.hit,
    createdAt: row.createdAt.toISOString(),
  };
}

async function buildStageViews(db: Db, userId: string, now: Date): Promise<StageItem[]> {
  const stages = await db
    .select()
    .from(stageDefinitions)
    .where(eq(stageDefinitions.enabled, true))
    .orderBy(asc(stageDefinitions.stageNo));
  const progressRows = await db.select().from(userStageProgress).where(eq(userStageProgress.userId, userId));
  const dayStart = getDayStartUtc(now);
  const todayRows = await db
    .select({ stageNo: userStagePlays.stageNo, n: count() })
    .from(userStagePlays)
    .where(and(eq(userStagePlays.userId, userId), gte(userStagePlays.createdAt, dayStart)))
    .groupBy(userStagePlays.stageNo);
  let chainCleared = true;
  return stages.map((stage, index) => {
    const rule = parseStageRule(stage.ruleJson);
    const progress = progressRows.find((row) => row.stageNo === stage.stageNo);
    const cleared = !!progress?.clearedAt;
    const unlocked = index === 0 ? true : chainCleared;
    chainCleared = chainCleared && cleared;
    const playsToday = Number(todayRows.find((row) => row.stageNo === stage.stageNo)?.n ?? 0);
    return {
      stageNo: stage.stageNo,
      code: stage.code,
      nameKey: stage.nameKey,
      descriptionKey: stage.descriptionKey,
      rulesVersion: stage.rulesVersion,
      rule,
      rewardHp: stage.rewardHp,
      rewardXp: stage.rewardXp,
      enabled: stage.enabled,
      unlocked,
      cleared,
      clearedAt: progress?.clearedAt ? progress.clearedAt.toISOString() : null,
      claimed: !!progress?.claimedAt,
      claimedAt: progress?.claimedAt ? progress.claimedAt.toISOString() : null,
      playsToday,
      dailyPlayLimit: rule.dailyPlayLimit,
      playsRemainingToday: Math.max(0, rule.dailyPlayLimit - playsToday),
      bestRoll: progress?.bestRoll ?? null,
    };
  });
}

export async function listStages(db: Db, userId: string, now: Date = new Date()): Promise<StagesResponse> {
  await assertStagesOn(db);
  return { items: await buildStageViews(db, userId, now) };
}

export async function playStage(
  db: Db,
  userId: string,
  stageNo: number,
  body: { clientSeed?: string; idempotencyKey?: string },
  now: Date = new Date(),
): Promise<StagePlayResponse> {
  await assertStagesOn(db);
  try {
    return await db.transaction(async (tx) => {
      const txDb = tx as unknown as Db;
      // 用户行锁串行化同一用户的并发挑战（幂等、次数、nonce 均安全）
      await txDb.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');

      const [stage] = await txDb.select().from(stageDefinitions).where(eq(stageDefinitions.stageNo, stageNo));
      if (!stage || !stage.enabled) throw new AppError(404, ERROR_CODES.STAGE_NOT_FOUND, 'Stage not found');

      if (body.idempotencyKey) {
        const [existing] = await txDb
          .select()
          .from(userStagePlays)
          .where(and(eq(userStagePlays.userId, userId), eq(userStagePlays.idempotencyKey, body.idempotencyKey)));
        if (existing) {
          if (existing.stageNo !== stageNo) {
            throw new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Idempotency key used for another stage');
          }
          if (body.clientSeed !== undefined && body.clientSeed !== existing.clientSeed) {
            throw new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Idempotency key used with a different clientSeed');
          }
          const stageView = (await buildStageViews(txDb, userId, now)).find((item) => item.stageNo === stageNo)!;
          return { play: toPlayItem(existing), stage: stageView, replayed: true };
        }
      }

      // 顺序解锁：前一个启用关卡未通关时返回 403 STAGE_LOCKED
      const enabledStages = await txDb
        .select({ stageNo: stageDefinitions.stageNo })
        .from(stageDefinitions)
        .where(eq(stageDefinitions.enabled, true))
        .orderBy(asc(stageDefinitions.stageNo));
      const index = enabledStages.findIndex((row) => row.stageNo === stageNo);
      if (index > 0) {
        const prevNo = enabledStages[index - 1]!.stageNo;
        const [prevProgress] = await txDb
          .select()
          .from(userStageProgress)
          .where(and(eq(userStageProgress.userId, userId), eq(userStageProgress.stageNo, prevNo)));
        if (!prevProgress?.clearedAt) {
          throw new AppError(403, ERROR_CODES.STAGE_LOCKED, 'Previous stage is not cleared');
        }
      }

      const rule = parseStageRule(stage.ruleJson);
      const dayStart = getDayStartUtc(now);
      const [todayRow] = await txDb
        .select({ n: count() })
        .from(userStagePlays)
        .where(
          and(
            eq(userStagePlays.userId, userId),
            eq(userStagePlays.stageNo, stageNo),
            gte(userStagePlays.createdAt, dayStart),
          ),
        );
      if (Number(todayRow?.n ?? 0) >= rule.dailyPlayLimit) {
        throw new AppError(409, ERROR_CODES.STAGE_DAILY_LIMIT_REACHED, 'Daily play limit reached for this stage');
      }

      const [totalRow] = await txDb
        .select({ n: count() })
        .from(userStagePlays)
        .where(and(eq(userStagePlays.userId, userId), eq(userStagePlays.stageNo, stageNo)));
      const nonce = Number(totalRow?.n ?? 0);
      const serverSeed = randomBytes(32).toString('hex');
      const serverSeedHash = commitment(serverSeed);
      const clientSeed = body.clientSeed ?? userId;
      const roll = deriveRoll(serverSeed, clientSeed, nonce);
      const evaluated = evaluate(rule.evaluation as GameCode, rule.target, roll);
      const outcome = evaluated.outcome;
      const hit = outcome === rule.target;

      const [inserted] = await txDb
        .insert(userStagePlays)
        .values({
          userId,
          stageNo,
          rulesVersion: stage.rulesVersion,
          evaluation: rule.evaluation,
          target: rule.target,
          clientSeed,
          serverSeed,
          serverSeedHash,
          nonce,
          roll,
          outcome,
          hit,
          idempotencyKey: body.idempotencyKey ?? null,
          createdAt: now,
        })
        .returning();

      const [existingProgress] = await txDb
        .select()
        .from(userStageProgress)
        .where(and(eq(userStageProgress.userId, userId), eq(userStageProgress.stageNo, stageNo)));
      const bestRoll = existingProgress?.bestRoll == null ? roll : Math.min(existingProgress.bestRoll, roll);
      const clearedAt = existingProgress?.clearedAt ?? (hit ? now : null);
      if (existingProgress) {
        await txDb
          .update(userStageProgress)
          .set({ bestRoll, clearedAt, updatedAt: now })
          .where(and(eq(userStageProgress.userId, userId), eq(userStageProgress.stageNo, stageNo)));
      } else {
        await txDb
          .insert(userStageProgress)
          .values({ userId, stageNo, bestRoll, clearedAt, claimedAt: null, updatedAt: now });
      }

      const stageView = (await buildStageViews(txDb, userId, now)).find((item) => item.stageNo === stageNo)!;
      return { play: toPlayItem(inserted!), stage: stageView, replayed: false };
    });
  } catch (error) {
    const mapped = mapDbError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

export async function claimStage(
  db: Db,
  userId: string,
  stageNo: number,
  now: Date = new Date(),
): Promise<StageClaimResponse> {
  await assertStagesOn(db);
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    await txDb.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
    const [stage] = await txDb.select().from(stageDefinitions).where(eq(stageDefinitions.stageNo, stageNo));
    if (!stage || !stage.enabled) throw new AppError(404, ERROR_CODES.STAGE_NOT_FOUND, 'Stage not found');
    const [progress] = await txDb
      .select()
      .from(userStageProgress)
      .where(and(eq(userStageProgress.userId, userId), eq(userStageProgress.stageNo, stageNo)));
    if (!progress?.clearedAt) throw new AppError(400, ERROR_CODES.TASK_NOT_COMPLETED, 'Stage is not cleared yet');
    if (progress.claimedAt) throw new AppError(409, ERROR_CODES.TASK_ALREADY_CLAIMED, 'Stage reward already claimed');

    await txDb
      .update(userStageProgress)
      .set({ claimedAt: now, updatedAt: now })
      .where(and(eq(userStageProgress.userId, userId), eq(userStageProgress.stageNo, stageNo)));

    if (stage.rewardHp > 0) {
      await recordLedgerEntryTx(txDb, {
        userId,
        currency: 'HP',
        delta: stage.rewardHp,
        reason: STAGE_REWARD_REASON,
        refType: 'stage',
        refId: String(stageNo),
        idempotencyKey: `stage:${stageNo}:${userId}:HP`,
        createdAt: now,
      });
    }
    if (stage.rewardXp > 0) {
      await recordLedgerEntryTx(txDb, {
        userId,
        currency: 'XP',
        delta: stage.rewardXp,
        reason: STAGE_REWARD_REASON,
        refType: 'stage',
        refId: String(stageNo),
        idempotencyKey: `stage:${stageNo}:${userId}:XP`,
        createdAt: now,
      });
    }

    const points = await getPointsMe(txDb, userId, now);
    const stageView = (await buildStageViews(txDb, userId, now)).find((item) => item.stageNo === stageNo)!;
    return { stage: stageView, points, granted: { hp: stage.rewardHp, xp: stage.rewardXp } };
  });
}

export async function verifyStagePlay(
  db: Db,
  userId: string,
  playId: string,
): Promise<StageVerificationResponse> {
  await assertStagesOn(db);
  const [play] = await db
    .select()
    .from(userStagePlays)
    .where(and(eq(userStagePlays.id, playId), eq(userStagePlays.userId, userId)));
  if (!play) throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Stage play not found');
  const computedRoll = deriveRoll(play.serverSeed, play.clientSeed, play.nonce);
  const hashMatches = commitment(play.serverSeed) === play.serverSeedHash;
  const rollMatches = computedRoll === play.roll;
  let outcomeMatches = false;
  let hitMatches = false;
  try {
    const evaluated = evaluate(play.evaluation as GameCode, play.target, computedRoll);
    outcomeMatches = evaluated.outcome === play.outcome;
    hitMatches = (evaluated.outcome === play.target) === play.hit;
  } catch {
    // 存储的规则非法时视为校验失败
  }
  const valid = hashMatches && rollMatches && outcomeMatches && hitMatches;
  return { play: toPlayItem(play), computedRoll, hashMatches, rollMatches, outcomeMatches, hitMatches, valid };
}

function adminStageView(
  row: StageDefinitionRow,
  counts: { playCount: number; clearedCount: number; claimedCount: number },
): AdminStageItem {
  return {
    stageNo: row.stageNo,
    code: row.code,
    nameKey: row.nameKey,
    descriptionKey: row.descriptionKey,
    rulesVersion: row.rulesVersion,
    rule: parseStageRule(row.ruleJson),
    rewardHp: row.rewardHp,
    rewardXp: row.rewardXp,
    enabled: row.enabled,
    playCount: counts.playCount,
    clearedCount: counts.clearedCount,
    claimedCount: counts.claimedCount,
  };
}

async function loadStageCounts(
  db: Db,
  stageNo?: number,
): Promise<Map<number, { playCount: number; clearedCount: number; claimedCount: number }>> {
  const playRows = await db
    .select({ stageNo: userStagePlays.stageNo, n: count() })
    .from(userStagePlays)
    .groupBy(userStagePlays.stageNo);
  const progressRows = await db
    .select({
      stageNo: userStageProgress.stageNo,
      cleared: sql<number>`count(*) filter (where ${userStageProgress.clearedAt} is not null)::int`,
      claimed: sql<number>`count(*) filter (where ${userStageProgress.claimedAt} is not null)::int`,
    })
    .from(userStageProgress)
    .groupBy(userStageProgress.stageNo);
  const map = new Map<number, { playCount: number; clearedCount: number; claimedCount: number }>();
  for (const row of playRows) {
    if (stageNo === undefined || row.stageNo === stageNo) {
      const current = map.get(row.stageNo) ?? { playCount: 0, clearedCount: 0, claimedCount: 0 };
      current.playCount = Number(row.n ?? 0);
      map.set(row.stageNo, current);
    }
  }
  for (const row of progressRows) {
    if (stageNo === undefined || row.stageNo === stageNo) {
      const current = map.get(row.stageNo) ?? { playCount: 0, clearedCount: 0, claimedCount: 0 };
      current.clearedCount = Number(row.cleared ?? 0);
      current.claimedCount = Number(row.claimed ?? 0);
      map.set(row.stageNo, current);
    }
  }
  return map;
}

export async function listAdminStages(db: Db): Promise<AdminStagesResponse> {
  await assertStagesOn(db);
  const stages = await db.select().from(stageDefinitions).orderBy(asc(stageDefinitions.stageNo));
  const counts = await loadStageCounts(db);
  return {
    items: stages.map((row) =>
      adminStageView(row, counts.get(row.stageNo) ?? { playCount: 0, clearedCount: 0, claimedCount: 0 }),
    ),
  };
}

export async function updateAdminStage(
  db: Db,
  input: { admin: AdminActor; stageNo: number; enabled: boolean; ip: string | null },
): Promise<AdminStageResponse> {
  await assertStagesOn(db);
  const { admin, stageNo, enabled, ip } = input;
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [before] = await txDb
      .select()
      .from(stageDefinitions)
      .where(eq(stageDefinitions.stageNo, stageNo))
      .for('update');
    if (!before) throw new AppError(404, ERROR_CODES.STAGE_NOT_FOUND, 'Stage not found');
    const [after] = await txDb
      .update(stageDefinitions)
      .set({ enabled })
      .where(eq(stageDefinitions.stageNo, stageNo))
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: admin.id,
      actorLabel: admin.username,
      action: 'admin.stage.updated',
      targetType: 'stage',
      targetId: String(stageNo),
      meta: { code: before.code, before: { enabled: before.enabled }, after: { enabled: after!.enabled } },
      ip,
    });
    const counts = await loadStageCounts(txDb, stageNo);
    return {
      stage: adminStageView(after!, counts.get(stageNo) ?? { playCount: 0, clearedCount: 0, claimedCount: 0 }),
    };
  });
}
