import { randomUUID } from 'node:crypto';
import { and, count, desc, eq, gte, isNotNull, sql } from 'drizzle-orm';
import {
  gameRounds,
  pointAccounts,
  pointLedger,
  taskDefinitions,
  userTaskProgress,
  users,
  type Db,
  type PointLedgerRow,
  type TaskDefinitionRow,
} from '@hash-play/database';
import {
  GAME_COMPLETE_REWARD,
  POINT_PERIOD_TIMEZONE,
  PointEngineError,
  applyLedgerDelta,
  canClaimTask,
  computeLevel,
  getDailyPeriodKey,
  getDayStartUtc,
  getTaskPeriodKey,
} from '@hash-play/point-engine';
import {
  ERROR_CODES,
  type AdminAdjustPointsRequest,
  type AdminAdjustPointsResponse,
  type AdminPointLedgerItem,
  type AdminPointsOverviewResponse,
  type AdminTaskDefinition,
  type ClaimTaskResponse,
  type DailySigninStreakInfo,
  type Paginated,
  type PointCurrency,
  type PointLedgerItem,
  type PointsMeResponse,
  type TaskItem,
  type TaskKind,
  type TasksResponse,
} from '@hash-play/shared-types';
import { AppError, mapDbError } from '../errors';
import { writeAudit } from '../lib/audit';
import { isFlagOn } from './features';
import { STREAK_FLAG, advanceStreakOnDailySigninTx } from './streak';

export interface AdminActor {
  id: string;
  username: string;
  role: string;
}

async function lockUser(tx: Db, userId: string): Promise<{ id: string; invitedBy: string | null; nickname: string | null } | null> {
  const [row] = await tx
    .select({ id: users.id, invitedBy: users.invitedBy, nickname: users.nickname })
    .from(users)
    .where(eq(users.id, userId))
    .for('update');
  return row ?? null;
}

export async function ensurePointAccountTx(tx: Db, userId: string) {
  await tx.insert(pointAccounts).values({ userId, hpBalance: 0, xp: 0, level: 1 }).onConflictDoNothing();
  const [account] = await tx.select().from(pointAccounts).where(eq(pointAccounts.userId, userId));
  return account!;
}

function mapPointEngineError(error: unknown): never {
  if (error instanceof PointEngineError) {
    if (error.code === 'INSUFFICIENT_HP') {
      throw new AppError(400, ERROR_CODES.INSUFFICIENT_POINTS, error.message);
    }
    if (error.code === 'XP_DECREASE_NOT_ALLOWED') {
      throw new AppError(400, ERROR_CODES.XP_DECREASE_NOT_ALLOWED, error.message);
    }
    throw new AppError(400, ERROR_CODES.INVALID_POINT_DELTA, error.message);
  }
  const mapped = mapDbError(error);
  if (mapped) throw mapped;
  throw error;
}

function ledgerRowToItem(row: PointLedgerRow): PointLedgerItem {
  return {
    id: row.id,
    currency: row.currency as PointCurrency,
    delta: row.delta,
    reason: row.reason,
    refType: row.refType ?? null,
    refId: row.refId ?? null,
    idempotencyKey: row.idempotencyKey,
    createdAt: row.createdAt.toISOString(),
  };
}

function ledgerRowToAdminItem(row: PointLedgerRow): AdminPointLedgerItem {
  return { ...ledgerRowToItem(row), userId: row.userId };
}

interface RecordLedgerInput {
  userId: string;
  currency: PointCurrency;
  delta: number;
  reason: string;
  refType?: string | null;
  refId?: string | null;
  idempotencyKey: string;
  createdAt?: Date;
}

/**
 * 事务内写入账本并同步账户余额/等级。
 * 调用方必须已持有 users 行锁（lockUser）。
 */
export async function recordLedgerEntryTx(tx: Db, input: RecordLedgerInput) {
  const account = await ensurePointAccountTx(tx, input.userId);
  const currentBalance = input.currency === 'HP' ? account.hpBalance : account.xp;

  let nextBalance: number;
  try {
    nextBalance = applyLedgerDelta(currentBalance, input.currency, input.delta);
  } catch (error) {
    mapPointEngineError(error);
  }

  // 先做幂等插入，再更新账户余额，确保重复 key 不会重复变更余额
  const inserted = await tx
    .insert(pointLedger)
    .values({
      userId: input.userId,
      currency: input.currency,
      delta: input.delta,
      reason: input.reason,
      refType: input.refType ?? null,
      refId: input.refId ?? null,
      idempotencyKey: input.idempotencyKey,
      createdAt: input.createdAt ?? new Date(),
    })
    .onConflictDoNothing({ target: [pointLedger.userId, pointLedger.idempotencyKey] })
    .returning();

  if (inserted.length === 0) {
    return { inserted: false as const, entry: null, account };
  }

  const nextHp = input.currency === 'HP' ? nextBalance : account.hpBalance;
  const nextXp = input.currency === 'XP' ? nextBalance : account.xp;
  const nextLevel = computeLevel(nextXp).level;
  const now = input.createdAt ?? new Date();

  const [updated] = await tx
    .update(pointAccounts)
    .set({ hpBalance: nextHp, xp: nextXp, level: nextLevel, updatedAt: now })
    .where(eq(pointAccounts.userId, input.userId))
    .returning();

  return { inserted: true as const, entry: inserted[0]!, account: updated! };
}

export async function getTodayEarned(db: Db, userId: string, now: Date) {
  const dayStart = getDayStartUtc(now);
  const rows = await db
    .select({
      currency: pointLedger.currency,
      total: sql<number>`coalesce(sum(${pointLedger.delta}), 0)::int`,
    })
    .from(pointLedger)
    .where(and(eq(pointLedger.userId, userId), gte(pointLedger.createdAt, dayStart), sql`${pointLedger.delta} > 0`))
    .groupBy(pointLedger.currency);

  let hp = 0;
  let xp = 0;
  for (const row of rows) {
    if (row.currency === 'HP') hp = Number(row.total ?? 0);
    if (row.currency === 'XP') xp = Number(row.total ?? 0);
  }
  return { hp, xp };
}

export function buildPointsMe(hp: number, xp: number, todayEarned: { hp: number; xp: number }): PointsMeResponse {
  const levelInfo = computeLevel(xp);
  return {
    hp,
    xp,
    level: levelInfo.level,
    nextLevelXp: levelInfo.nextLevelXp,
    progressPercent: levelInfo.progressPercent,
    todayEarned,
  };
}

export async function getPointsMe(db: Db, userId: string, now: Date = new Date()): Promise<PointsMeResponse> {
  const [account] = await db.select().from(pointAccounts).where(eq(pointAccounts.userId, userId)).limit(1);
  const todayEarned = await getTodayEarned(db, userId, now);
  return buildPointsMe(account?.hpBalance ?? 0, account?.xp ?? 0, todayEarned);
}

export async function listPointHistory(
  db: Db,
  userId: string,
  page: number,
  pageSize: number,
): Promise<Paginated<PointLedgerItem>> {
  const [{ total }] = await db
    .select({ total: count() })
    .from(pointLedger)
    .where(eq(pointLedger.userId, userId));
  const rows = await db
    .select()
    .from(pointLedger)
    .where(eq(pointLedger.userId, userId))
    .orderBy(desc(pointLedger.createdAt), desc(pointLedger.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return { items: rows.map(ledgerRowToItem), page, pageSize, total: Number(total ?? 0) };
}

/**
 * 基于真实业务表计算的实时任务进度（只用于合并真实历史事实，不伪造任何数据）。
 */
async function computeFactProgress(
  db: Db,
  user: { id: string; invitedBy: string | null; nickname: string | null },
  now: Date,
): Promise<Map<string, number>> {
  const dayStart = getDayStartUtc(now);
  const [{ totalRounds }] = await db
    .select({ totalRounds: count() })
    .from(gameRounds)
    .where(eq(gameRounds.userId, user.id));
  const [{ todayRounds }] = await db
    .select({ todayRounds: count() })
    .from(gameRounds)
    .where(and(eq(gameRounds.userId, user.id), gte(gameRounds.createdAt, dayStart)));

  const map = new Map<string, number>();
  map.set('daily_signin', 1);
  map.set('newbie_bind_invite', user.invitedBy ? 1 : 0);
  map.set('newbie_set_nickname', user.nickname ? 1 : 0);
  map.set('newbie_first_game', Number(totalRounds ?? 0) >= 1 ? 1 : 0);
  map.set('daily_play_3', Number(todayRounds ?? 0));
  return map;
}

function toTaskItem(
  def: TaskDefinitionRow,
  periodKey: string,
  progress: number,
  claimedAt: Date | null,
  claimedCountToday: number,
): TaskItem {
  const boundedProgress = Math.min(def.target, Math.max(0, progress));
  const claimCheck = canClaimTask({
    enabled: def.enabled,
    progress: boundedProgress,
    target: def.target,
    claimedAt,
    claimedCountInPeriod: claimedCountToday,
    dailyLimit: def.dailyLimit,
  });

  return {
    code: def.code,
    name: def.name,
    nameKey: def.nameKey,
    descriptionKey: def.descriptionKey,
    kind: def.kind as TaskKind,
    rewardHp: def.rewardHp,
    rewardXp: def.rewardXp,
    dailyLimit: def.dailyLimit ?? null,
    enabled: def.enabled,
    sortOrder: def.sortOrder,
    version: def.version,
    periodKey,
    progress: boundedProgress,
    target: def.target,
    claimable: claimCheck.ok,
    claimed: claimedAt !== null,
    claimedAt: claimedAt ? claimedAt.toISOString() : null,
    claimedCountToday,
  };
}

export async function listUserTasks(db: Db, userId: string, now: Date = new Date()): Promise<TasksResponse> {
  const [user] = await db
    .select({ id: users.id, invitedBy: users.invitedBy, nickname: users.nickname })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');

  const todayKey = getDailyPeriodKey(now);
  const defs = await db.select().from(taskDefinitions).orderBy(taskDefinitions.sortOrder, taskDefinitions.code);
  const progressRows = await db.select().from(userTaskProgress).where(eq(userTaskProgress.userId, userId));
  const facts = await computeFactProgress(db, user, now);

  const progressMap = new Map<string, typeof progressRows[number]>();
  for (const row of progressRows) {
    progressMap.set(`${row.taskCode}:${row.periodKey}`, row);
  }

  const items = defs.map((def) => {
    const periodKey = getTaskPeriodKey(def.kind as TaskKind, now);
    const stored = progressMap.get(`${def.code}:${periodKey}`);
    const fact = facts.get(def.code) ?? 0;
    const progress = Math.max(stored?.progress ?? 0, fact);
    const claimedAt = stored?.claimedAt ?? null;
    const claimedCountToday = progressMap.get(`${def.code}:${todayKey}`)?.claimedAt ? 1 : 0;
    return toTaskItem(def, periodKey, progress, claimedAt, claimedCountToday);
  });

  return { items, periodKey: todayKey, timezone: POINT_PERIOD_TIMEZONE };
}

/**
 * 领取任务奖励（事务内同时写账本 + 更新账户余额/等级 + 标记 progress.claimed_at）。
 * 重复领取返回 409 TASK_ALREADY_CLAIMED，绝不重复入账。
 */
export async function claimTask(
  db: Db,
  userId: string,
  code: string,
  now: Date = new Date(),
): Promise<ClaimTaskResponse> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const user = await lockUser(txDb, userId);
    if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');

    const [def] = await txDb.select().from(taskDefinitions).where(eq(taskDefinitions.code, code)).limit(1);
    if (!def) throw new AppError(404, ERROR_CODES.TASK_NOT_FOUND, 'Task not found');

    const periodKey = getTaskPeriodKey(def.kind as TaskKind, now);
    const todayKey = getDailyPeriodKey(now);

    const [existing] = await txDb
      .select()
      .from(userTaskProgress)
      .where(
        and(
          eq(userTaskProgress.userId, userId),
          eq(userTaskProgress.taskCode, def.code),
          eq(userTaskProgress.periodKey, periodKey),
        ),
      )
      .limit(1);

    const facts = await computeFactProgress(txDb, user, now);
    const currentProgress = Math.min(def.target, Math.max(existing?.progress ?? 0, facts.get(def.code) ?? 0));

    const [{ todayClaimCount }] = await txDb
      .select({ todayClaimCount: count() })
      .from(userTaskProgress)
      .where(
        and(
          eq(userTaskProgress.userId, userId),
          eq(userTaskProgress.taskCode, def.code),
          eq(userTaskProgress.periodKey, todayKey),
          isNotNull(userTaskProgress.claimedAt),
        ),
      );

    const claimCheck = canClaimTask({
      enabled: def.enabled,
      progress: currentProgress,
      target: def.target,
      claimedAt: existing?.claimedAt ?? null,
      claimedCountInPeriod: Number(todayClaimCount ?? 0),
      dailyLimit: def.dailyLimit,
    });

    if (!claimCheck.ok) {
      if (claimCheck.reason === 'TASK_DISABLED') {
        throw new AppError(403, ERROR_CODES.TASK_DISABLED, 'Task is disabled');
      }
      if (claimCheck.reason === 'TASK_ALREADY_CLAIMED') {
        throw new AppError(409, ERROR_CODES.TASK_ALREADY_CLAIMED, 'Task already claimed for this period');
      }
      if (claimCheck.reason === 'TASK_DAILY_LIMIT_REACHED') {
        throw new AppError(409, ERROR_CODES.TASK_DAILY_LIMIT_REACHED, 'Daily claim limit reached');
      }
      throw new AppError(400, ERROR_CODES.TASK_NOT_COMPLETED, 'Task requirements not completed yet');
    }

    await txDb
      .insert(userTaskProgress)
      .values({
        userId,
        taskCode: def.code,
        periodKey,
        progress: currentProgress,
        target: def.target,
        claimedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [userTaskProgress.userId, userTaskProgress.taskCode, userTaskProgress.periodKey],
        set: { progress: currentProgress, target: def.target, claimedAt: now, updatedAt: now },
      });

    let account = await ensurePointAccountTx(txDb, userId);
    if (def.rewardHp > 0) {
      const res = await recordLedgerEntryTx(txDb, {
        userId,
        currency: 'HP',
        delta: def.rewardHp,
        reason: def.code,
        refType: 'task',
        refId: `${def.code}:${periodKey}`,
        idempotencyKey: `task:${def.code}:${periodKey}:HP`,
        createdAt: now,
      });
      if (!res.inserted) {
        throw new AppError(409, ERROR_CODES.TASK_ALREADY_CLAIMED, 'Task already claimed for this period');
      }
      account = res.account;
    }
    if (def.rewardXp > 0) {
      const res = await recordLedgerEntryTx(txDb, {
        userId,
        currency: 'XP',
        delta: def.rewardXp,
        reason: def.code,
        refType: 'task',
        refId: `${def.code}:${periodKey}`,
        idempotencyKey: `task:${def.code}:${periodKey}:XP`,
        createdAt: now,
      });
      if (!res.inserted) {
        throw new AppError(409, ERROR_CODES.TASK_ALREADY_CLAIMED, 'Task already claimed for this period');
      }
      account = res.account;
    }

    // V1.1 M5-B04：v11.streak 开启时，在同事务内推进 7 日连签并在第 7 日额外发放固定奖励。
    // 关闭时完全不写 user_streaks，响应与 V1.0 一致（不追加 streak 字段）。
    let streakInfo: DailySigninStreakInfo | undefined;
    if (def.code === 'daily_signin' && (await isFlagOn(txDb, STREAK_FLAG))) {
      const advanced = await advanceStreakOnDailySigninTx(txDb, userId, now);
      account = advanced.account;
      streakInfo = advanced.streak;
    }

    const todayEarned = await getTodayEarned(txDb, userId, now);
    const claimedCountToday = periodKey === todayKey ? 1 : Number(todayClaimCount ?? 0);

    return {
      task: toTaskItem(def, periodKey, currentProgress, now, claimedCountToday),
      points: buildPointsMe(account.hpBalance, account.xp, todayEarned),
      granted: { hp: def.rewardHp, xp: def.rewardXp },
      ...(streakInfo ? { streak: streakInfo } : {}),
    };
  });
}

async function advanceTaskProgressTx(
  tx: Db,
  userId: string,
  taskCode: string,
  mode: { kind: 'increment'; amount: number } | { kind: 'set_at_least'; value: number },
  now: Date,
): Promise<void> {
  const [def] = await tx.select().from(taskDefinitions).where(eq(taskDefinitions.code, taskCode)).limit(1);
  if (!def) return;

  const periodKey = getTaskPeriodKey(def.kind as TaskKind, now);
  const initialProgress = Math.min(def.target, mode.kind === 'increment' ? mode.amount : mode.value);

  await tx
    .insert(userTaskProgress)
    .values({
      userId,
      taskCode: def.code,
      periodKey,
      progress: initialProgress,
      target: def.target,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [userTaskProgress.userId, userTaskProgress.taskCode, userTaskProgress.periodKey],
      set: {
        progress:
          mode.kind === 'increment'
            ? sql`least(${def.target}, ${userTaskProgress.progress} + ${mode.amount})`
            : sql`least(${def.target}, greatest(${userTaskProgress.progress}, ${mode.value}))`,
        target: def.target,
        updatedAt: now,
      },
    });
}

/**
 * 挑战完成事件入口（在 games.play 事务内调用，已持有 user 行锁）：
 * 1) 推进新手首次挑战进度（用户手动领取）
 * 2) 推进每日 3 次免费挑战进度（用户手动领取）
 * 3) 自动发放固定、与输赢无关的挑战完成奖励（+1 HP, +2 XP，每日上限 5 次，按 roundId 幂等）
 */
export async function handleGameRoundCompletedTx(
  tx: Db,
  userId: string,
  roundId: string,
  now: Date = new Date(),
): Promise<void> {
  await advanceTaskProgressTx(tx, userId, 'newbie_first_game', { kind: 'set_at_least', value: 1 }, now);
  await advanceTaskProgressTx(tx, userId, 'daily_play_3', { kind: 'increment', amount: 1 }, now);

  const dayStart = getDayStartUtc(now);
  const [{ dailyCount }] = await tx
    .select({ dailyCount: count() })
    .from(pointLedger)
    .where(
      and(
        eq(pointLedger.userId, userId),
        eq(pointLedger.currency, 'HP'),
        eq(pointLedger.reason, GAME_COMPLETE_REWARD.source),
        gte(pointLedger.createdAt, dayStart),
      ),
    );

  if (Number(dailyCount ?? 0) >= GAME_COMPLETE_REWARD.dailyLimit) {
    return;
  }

  await recordLedgerEntryTx(tx, {
    userId,
    currency: 'HP',
    delta: GAME_COMPLETE_REWARD.hp,
    reason: GAME_COMPLETE_REWARD.source,
    refType: 'game_round',
    refId: roundId,
    idempotencyKey: `game_complete:${roundId}:HP`,
    createdAt: now,
  });

  await recordLedgerEntryTx(tx, {
    userId,
    currency: 'XP',
    delta: GAME_COMPLETE_REWARD.xp,
    reason: GAME_COMPLETE_REWARD.source,
    refType: 'game_round',
    refId: roundId,
    idempotencyKey: `game_complete:${roundId}:XP`,
    createdAt: now,
  });
}

/** 绑定邀请人事件入口（在 invite 绑定事务内调用） */
export async function handleInviteBoundTx(tx: Db, userId: string, now: Date = new Date()): Promise<void> {
  await advanceTaskProgressTx(tx, userId, 'newbie_bind_invite', { kind: 'set_at_least', value: 1 }, now);
}

/** 设置昵称事件入口（在 updateUserSettings 设置非空昵称时调用） */
export async function handleNicknameSetTx(tx: Db, userId: string, now: Date = new Date()): Promise<void> {
  await advanceTaskProgressTx(tx, userId, 'newbie_set_nickname', { kind: 'set_at_least', value: 1 }, now);
}

// ---------- 管理后台 ----------

export async function getAdminPointsOverview(db: Db, now: Date = new Date()): Promise<AdminPointsOverviewResponse> {
  const dayStart = getDayStartUtc(now);

  const [acctRow] = await db
    .select({
      accountCount: count(),
      totalHpBalance: sql<number>`coalesce(sum(${pointAccounts.hpBalance}), 0)::int`,
      totalXp: sql<number>`coalesce(sum(${pointAccounts.xp}), 0)::int`,
    })
    .from(pointAccounts);

  const [grantedRow] = await db
    .select({
      totalHpGranted: sql<number>`coalesce(sum(${pointLedger.delta}) filter (where ${pointLedger.currency} = 'HP' and ${pointLedger.delta} > 0), 0)::int`,
      totalXpGranted: sql<number>`coalesce(sum(${pointLedger.delta}) filter (where ${pointLedger.currency} = 'XP' and ${pointLedger.delta} > 0), 0)::int`,
      todayHpGranted: sql<number>`coalesce(sum(${pointLedger.delta}) filter (where ${pointLedger.currency} = 'HP' and ${pointLedger.delta} > 0 and ${pointLedger.createdAt} >= ${dayStart}), 0)::int`,
      todayXpGranted: sql<number>`coalesce(sum(${pointLedger.delta}) filter (where ${pointLedger.currency} = 'XP' and ${pointLedger.delta} > 0 and ${pointLedger.createdAt} >= ${dayStart}), 0)::int`,
    })
    .from(pointLedger);

  return {
    accountCount: Number(acctRow?.accountCount ?? 0),
    totalHpGranted: Number(grantedRow?.totalHpGranted ?? 0),
    totalXpGranted: Number(grantedRow?.totalXpGranted ?? 0),
    totalHpBalance: Number(acctRow?.totalHpBalance ?? 0),
    totalXp: Number(acctRow?.totalXp ?? 0),
    todayHpGranted: Number(grantedRow?.todayHpGranted ?? 0),
    todayXpGranted: Number(grantedRow?.todayXpGranted ?? 0),
    generatedAt: now.toISOString(),
  };
}

export async function listAdminPointLedger(
  db: Db,
  query: { page: number; pageSize: number; userId?: string; currency?: PointCurrency },
): Promise<Paginated<AdminPointLedgerItem>> {
  const filter = and(
    query.userId ? eq(pointLedger.userId, query.userId) : undefined,
    query.currency ? eq(pointLedger.currency, query.currency) : undefined,
  );
  const [{ total }] = await db.select({ total: count() }).from(pointLedger).where(filter);
  const rows = await db
    .select()
    .from(pointLedger)
    .where(filter)
    .orderBy(desc(pointLedger.createdAt), desc(pointLedger.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return { items: rows.map(ledgerRowToAdminItem), page: query.page, pageSize: query.pageSize, total: Number(total ?? 0) };
}

export async function adjustPointsByAdmin(
  db: Db,
  input: AdminAdjustPointsRequest & { admin: AdminActor; ip?: string | null },
): Promise<AdminAdjustPointsResponse> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const user = await lockUser(txDb, input.userId);
    if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');

    const idempotencyKey = input.idempotencyKey ?? `admin_adjust:${randomUUID()}`;
    const res = await recordLedgerEntryTx(txDb, {
      userId: input.userId,
      currency: input.currency,
      delta: input.delta,
      reason: input.reason,
      refType: 'admin_adjust',
      refId: input.admin.id,
      idempotencyKey,
    });

    if (!res.inserted || !res.entry) {
      throw new AppError(409, ERROR_CODES.IDEMPOTENCY_CONFLICT, 'Idempotency key already used');
    }

    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.points.adjusted',
      targetType: 'user',
      targetId: input.userId,
      meta: {
        currency: input.currency,
        delta: input.delta,
        reason: input.reason,
        ledgerId: res.entry.id,
        idempotencyKey,
        hpAfter: res.account.hpBalance,
        xpAfter: res.account.xp,
        levelAfter: res.account.level,
      },
      ip: input.ip ?? null,
    });

    return {
      entry: ledgerRowToAdminItem(res.entry),
      account: {
        userId: res.account.userId,
        hp: res.account.hpBalance,
        xp: res.account.xp,
        level: res.account.level,
      },
    };
  });
}

function toAdminTaskDefinition(
  def: TaskDefinitionRow,
  claimCount: number,
  todayClaimCount: number,
): AdminTaskDefinition {
  return {
    code: def.code,
    name: def.name,
    nameKey: def.nameKey,
    descriptionKey: def.descriptionKey,
    kind: def.kind as TaskKind,
    target: def.target,
    rewardHp: def.rewardHp,
    rewardXp: def.rewardXp,
    dailyLimit: def.dailyLimit ?? null,
    enabled: def.enabled,
    sortOrder: def.sortOrder,
    version: def.version,
    claimCount,
    todayClaimCount,
    updatedAt: def.updatedAt.toISOString(),
  };
}

export async function listAdminTasks(db: Db, now: Date = new Date()): Promise<AdminTaskDefinition[]> {
  const dayStart = getDayStartUtc(now);
  const defs = await db.select().from(taskDefinitions).orderBy(taskDefinitions.sortOrder, taskDefinitions.code);
  const stats = await db
    .select({
      taskCode: userTaskProgress.taskCode,
      claimCount: sql<number>`count(*) filter (where ${userTaskProgress.claimedAt} is not null)::int`,
      todayClaimCount: sql<number>`count(*) filter (where ${userTaskProgress.claimedAt} is not null and ${userTaskProgress.claimedAt} >= ${dayStart})::int`,
    })
    .from(userTaskProgress)
    .groupBy(userTaskProgress.taskCode);

  const statsMap = new Map(stats.map((s) => [s.taskCode, s]));
  return defs.map((def) => {
    const s = statsMap.get(def.code);
    return toAdminTaskDefinition(def, Number(s?.claimCount ?? 0), Number(s?.todayClaimCount ?? 0));
  });
}

export async function updateAdminTaskEnabled(
  db: Db,
  input: { admin: AdminActor; code: string; enabled: boolean; ip?: string | null },
): Promise<AdminTaskDefinition> {
  const updated = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [existing] = await txDb
      .select()
      .from(taskDefinitions)
      .where(eq(taskDefinitions.code, input.code))
      .limit(1);
    if (!existing) throw new AppError(404, ERROR_CODES.TASK_NOT_FOUND, 'Task not found');

    const [row] = await txDb
      .update(taskDefinitions)
      .set({ enabled: input.enabled, updatedAt: new Date() })
      .where(eq(taskDefinitions.code, input.code))
      .returning();

    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.task.enabled_changed',
      targetType: 'task',
      targetId: input.code,
      meta: { from: existing.enabled, to: input.enabled },
      ip: input.ip ?? null,
    });

    return row!;
  });

  const all = await listAdminTasks(db);
  return all.find((t) => t.code === updated.code)!;
}
