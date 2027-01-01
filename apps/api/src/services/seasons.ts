import { randomBytes } from 'node:crypto';
import { and, asc, count, countDistinct, desc, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import {
  gameRounds,
  pointLedger,
  seasonTasks,
  seasons,
  teamChallengeClaims,
  userChestOpenings,
  userPuzzleAttempts,
  userSeasonClaims,
  userStagePlays,
  userTaskProgress,
  users,
  type Db,
  type SeasonRow,
  type SeasonTaskRow,
} from '@hash-play/database';
import {
  ERROR_CODES,
  POINT_PERIOD_TIMEZONE,
  SEASON_CODE_REGEX,
  SEASON_LIMITS,
  SEASON_METRICS,
  SEASON_TASK_CODE_REGEX,
  type AdminSeasonItem,
  type AdminSeasonStats,
  type AdminSeasonTaskInput,
  type AdminSeasonTaskItem,
  type AdminSeasonsResponse,
  type ClaimSeasonResponse,
  type CreateAdminSeasonRequest,
  type SeasonCurrentResponse,
  type SeasonEffectiveStatus,
  type SeasonItem,
  type SeasonMetric,
  type SeasonStatus,
  type SeasonTaskItem,
  type SeasonsMeResponse,
  type UpdateAdminSeasonRequest,
} from '@hash-play/shared-types';
import { AppError, mapDbError } from '../errors';
import { writeAudit } from '../lib/audit';
import { buildPointsMe, ensurePointAccountTx, getTodayEarned, recordLedgerEntryTx, type AdminActor } from './points';

/** V1.1 M5-B03：免费赛季（受 v11.seasons 门禁；仅固定平台内 HP/XP，无排名/装饰/付费奖励） */
export const SEASONS_FLAG = 'v11.seasons';
export const SEASON_REWARD_REASON = 'season_reward';

const DAY_MS = 24 * 60 * 60 * 1000;
const DUEL_REWARD_REASON = 'duel_participation';

function validationError(message: string): AppError {
  return new AppError(400, ERROR_CODES.VALIDATION_ERROR, message);
}

export function seasonEffectiveStatus(
  row: Pick<SeasonRow, 'status' | 'startsAt' | 'endsAt'>,
  now: Date,
): SeasonEffectiveStatus {
  if (row.status === 'ended') return 'ended';
  if (row.status === 'draft') return 'upcoming';
  if (now.getTime() < row.startsAt.getTime()) return 'upcoming';
  if (now.getTime() >= row.endsAt.getTime()) return 'ended';
  return 'active';
}

interface SeasonFacts {
  gameRounds: number;
  dailySigninDays: number;
  puzzleSolved: number;
  duelRevealed: number;
  exploreActivity: number;
}

/**
 * 只读派生进度：全部来自真实事实表（不落进度计数器，避免漂移）。
 * 窗口为 [starts_at, ends_at)（timestamptz 绝对时刻，等价于 Asia/Phnom_Penh 自然日 00:00 切日）。
 */
async function computeSeasonFacts(
  db: Db,
  userId: string,
  season: Pick<SeasonRow, 'startsAt' | 'endsAt'>,
): Promise<SeasonFacts> {
  const start = season.startsAt;
  const end = season.endsAt;

  const [rounds] = await db
    .select({ n: count() })
    .from(gameRounds)
    .where(and(eq(gameRounds.userId, userId), gte(gameRounds.createdAt, start), lt(gameRounds.createdAt, end)));

  const [signin] = await db
    .select({ n: countDistinct(userTaskProgress.periodKey) })
    .from(userTaskProgress)
    .where(
      and(
        eq(userTaskProgress.userId, userId),
        eq(userTaskProgress.taskCode, 'daily_signin'),
        isNotNull(userTaskProgress.claimedAt),
        gte(userTaskProgress.claimedAt, start),
        lt(userTaskProgress.claimedAt, end),
      ),
    );

  const [puzzle] = await db
    .select({ n: count() })
    .from(userPuzzleAttempts)
    .where(
      and(
        eq(userPuzzleAttempts.userId, userId),
        eq(userPuzzleAttempts.solved, true),
        gte(userPuzzleAttempts.createdAt, start),
        lt(userPuzzleAttempts.createdAt, end),
      ),
    );

  // 好友对战「已揭示且有参与奖励」：每位参与者每次揭示写入 1 条 HP 参与奖励（reason = duel_participation）
  const [duel] = await db
    .select({ n: count() })
    .from(pointLedger)
    .where(
      and(
        eq(pointLedger.userId, userId),
        eq(pointLedger.reason, DUEL_REWARD_REASON),
        eq(pointLedger.currency, 'HP'),
        gte(pointLedger.createdAt, start),
        lt(pointLedger.createdAt, end),
      ),
    );

  const [team] = await db
    .select({ n: count() })
    .from(teamChallengeClaims)
    .where(
      and(
        eq(teamChallengeClaims.userId, userId),
        gte(teamChallengeClaims.claimedAt, start),
        lt(teamChallengeClaims.claimedAt, end),
      ),
    );

  const [stage] = await db
    .select({ n: count() })
    .from(userStagePlays)
    .where(
      and(
        eq(userStagePlays.userId, userId),
        gte(userStagePlays.createdAt, start),
        lt(userStagePlays.createdAt, end),
      ),
    );

  const [chest] = await db
    .select({ n: count() })
    .from(userChestOpenings)
    .where(
      and(
        eq(userChestOpenings.userId, userId),
        gte(userChestOpenings.createdAt, start),
        lt(userChestOpenings.createdAt, end),
      ),
    );

  return {
    gameRounds: Number(rounds?.n ?? 0),
    dailySigninDays: Number(signin?.n ?? 0),
    puzzleSolved: Number(puzzle?.n ?? 0),
    duelRevealed: Number(duel?.n ?? 0),
    exploreActivity: Number(team?.n ?? 0) + Number(stage?.n ?? 0) + Number(chest?.n ?? 0),
  };
}

function metricRaw(facts: SeasonFacts, metric: SeasonMetric): number {
  switch (metric) {
    case 'game_rounds':
      return facts.gameRounds;
    case 'daily_signin':
      return facts.dailySigninDays;
    case 'puzzle_solved':
      return facts.puzzleSolved;
    case 'duel_revealed':
      return facts.duelRevealed;
    case 'explore_activity':
      return facts.exploreActivity;
    default:
      return 0;
  }
}

function seasonBase(row: SeasonRow, taskCount: number, now: Date) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    status: row.status as SeasonStatus,
    effectiveStatus: seasonEffectiveStatus(row, now),
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    timezone: POINT_PERIOD_TIMEZONE,
    taskCount,
  } as const;
}

function summarizeClaims(tasks: SeasonTaskRow[], claimMap: Map<string, Date>) {
  let claimedCount = 0;
  let claimedHp = 0;
  let claimedXp = 0;
  for (const task of tasks) {
    if (claimMap.has(task.id)) {
      claimedCount += 1;
      claimedHp += task.rewardHp;
      claimedXp += task.rewardXp;
    }
  }
  return { claimedCount, claimedHp, claimedXp };
}

function buildTaskItem(
  task: SeasonTaskRow,
  rawProgress: number,
  claimedAt: Date | undefined,
  effectiveStatus: SeasonEffectiveStatus,
): SeasonTaskItem {
  const progress = Math.min(task.target, Math.max(0, rawProgress));
  const completed = rawProgress >= task.target;
  const claimed = claimedAt !== undefined;
  return {
    code: task.code,
    metric: task.metric as SeasonMetric,
    target: task.target,
    rewardHp: task.rewardHp,
    rewardXp: task.rewardXp,
    sortOrder: task.sortOrder,
    progress,
    completed,
    claimable: effectiveStatus === 'active' && completed && !claimed,
    claimed,
    claimedAt: claimedAt ? claimedAt.toISOString() : null,
  };
}

async function loadSeasonTasks(db: Db, seasonId: string): Promise<SeasonTaskRow[]> {
  return db
    .select()
    .from(seasonTasks)
    .where(eq(seasonTasks.seasonId, seasonId))
    .orderBy(asc(seasonTasks.sortOrder), asc(seasonTasks.code));
}

async function loadUserClaims(db: Db, userId: string, seasonId: string): Promise<Map<string, Date>> {
  const rows = await db
    .select()
    .from(userSeasonClaims)
    .where(and(eq(userSeasonClaims.userId, userId), eq(userSeasonClaims.seasonId, seasonId)));
  return new Map(rows.map((row) => [row.taskId, row.claimedAt]));
}

/** GET /api/seasons/current：当前 active 赛季优先，否则最近 ended 赛季；无可见赛季返回 { season: null, tasks: [] } */
export async function getCurrentSeason(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<SeasonCurrentResponse> {
  const [season] = await db
    .select()
    .from(seasons)
    .where(inArray(seasons.status, ['active', 'ended']))
    .orderBy(sql`case when ${seasons.status} = 'active' then 0 else 1 end`, desc(seasons.startsAt), asc(seasons.code))
    .limit(1);
  if (!season) return { season: null, tasks: [], serverTime: now.toISOString() };

  const tasks = await loadSeasonTasks(db, season.id);
  const claimMap = await loadUserClaims(db, userId, season.id);
  const facts = await computeSeasonFacts(db, userId, season);
  const effective = seasonEffectiveStatus(season, now);
  const items = tasks.map((task) =>
    buildTaskItem(task, metricRaw(facts, task.metric as SeasonMetric), claimMap.get(task.id), effective),
  );
  const summary = summarizeClaims(tasks, claimMap);
  return {
    season: { ...seasonBase(season, tasks.length, now), ...summary },
    tasks: items,
    serverTime: now.toISOString(),
  };
}

/** GET /api/seasons/me：我参与过（有领取记录或窗口内有真实事实进度）的已发布赛季摘要与已领奖励合计 */
export async function getSeasonsMe(db: Db, userId: string, now: Date = new Date()): Promise<SeasonsMeResponse> {
  const rows = await db
    .select()
    .from(seasons)
    .where(inArray(seasons.status, ['active', 'ended']))
    .orderBy(desc(seasons.startsAt), asc(seasons.code));

  const items: SeasonItem[] = [];
  const totals = { claimedCount: 0, claimedHp: 0, claimedXp: 0 };
  for (const season of rows) {
    const tasks = await loadSeasonTasks(db, season.id);
    const claimMap = await loadUserClaims(db, userId, season.id);
    const facts = await computeSeasonFacts(db, userId, season);
    const participated =
      claimMap.size > 0 || tasks.some((task) => metricRaw(facts, task.metric as SeasonMetric) > 0);
    if (!participated) continue;
    const summary = summarizeClaims(tasks, claimMap);
    items.push({ ...seasonBase(season, tasks.length, now), ...summary });
    totals.claimedCount += summary.claimedCount;
    totals.claimedHp += summary.claimedHp;
    totals.claimedXp += summary.claimedXp;
  }
  return { items, totals };
}

/**
 * POST /api/seasons/:code/claim：幂等领取（事务 + users 行锁 + 只追加 user_season_claims + 幂等账本）。
 * 幂等键：season:<season_code>:<task_code>:<uid>:HP|XP
 */
export async function claimSeasonTask(
  db: Db,
  userId: string,
  seasonCode: string,
  taskCode: string,
  now: Date = new Date(),
): Promise<ClaimSeasonResponse> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [user] = await txDb.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
    if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');

    const [season] = await txDb.select().from(seasons).where(eq(seasons.code, seasonCode)).limit(1);
    if (!season) throw new AppError(404, ERROR_CODES.SEASON_NOT_FOUND, 'Season not found');
    if (seasonEffectiveStatus(season, now) !== 'active') {
      throw new AppError(403, ERROR_CODES.SEASON_ENDED, 'Season is not active');
    }

    const [task] = await txDb
      .select()
      .from(seasonTasks)
      .where(and(eq(seasonTasks.seasonId, season.id), eq(seasonTasks.code, taskCode)))
      .limit(1);
    if (!task) throw new AppError(404, ERROR_CODES.SEASON_TASK_NOT_FOUND, 'Season task not found');

    const [existing] = await txDb
      .select({ taskId: userSeasonClaims.taskId })
      .from(userSeasonClaims)
      .where(and(eq(userSeasonClaims.userId, userId), eq(userSeasonClaims.taskId, task.id)))
      .limit(1);
    if (existing) throw new AppError(409, ERROR_CODES.SEASON_ALREADY_CLAIMED, 'Season task already claimed');

    const facts = await computeSeasonFacts(txDb, userId, season);
    const raw = metricRaw(facts, task.metric as SeasonMetric);
    if (raw < task.target) {
      throw new AppError(409, ERROR_CODES.SEASON_TASK_NOT_COMPLETED, 'Season task not completed');
    }

    const insertedClaims = await txDb
      .insert(userSeasonClaims)
      .values({ userId, seasonId: season.id, taskId: task.id, claimedAt: now })
      .onConflictDoNothing()
      .returning();
    if (insertedClaims.length === 0) {
      throw new AppError(409, ERROR_CODES.SEASON_ALREADY_CLAIMED, 'Season task already claimed');
    }

    let account = await ensurePointAccountTx(txDb, userId);
    const refId = `${season.code}:${task.code}`;
    const hpRes = await recordLedgerEntryTx(txDb, {
      userId,
      currency: 'HP',
      delta: task.rewardHp,
      reason: SEASON_REWARD_REASON,
      refType: 'season_task',
      refId,
      idempotencyKey: `season:${season.code}:${task.code}:${userId}:HP`,
      createdAt: now,
    });
    if (!hpRes.inserted) {
      throw new AppError(409, ERROR_CODES.SEASON_ALREADY_CLAIMED, 'Season task already claimed');
    }
    account = hpRes.account;
    const xpRes = await recordLedgerEntryTx(txDb, {
      userId,
      currency: 'XP',
      delta: task.rewardXp,
      reason: SEASON_REWARD_REASON,
      refType: 'season_task',
      refId,
      idempotencyKey: `season:${season.code}:${task.code}:${userId}:XP`,
      createdAt: now,
    });
    if (!xpRes.inserted) {
      throw new AppError(409, ERROR_CODES.SEASON_ALREADY_CLAIMED, 'Season task already claimed');
    }
    account = xpRes.account;

    const tasks = await loadSeasonTasks(txDb, season.id);
    const claimMap = await loadUserClaims(txDb, userId, season.id);
    const effective = seasonEffectiveStatus(season, now);
    const items = tasks.map((row) =>
      buildTaskItem(row, metricRaw(facts, row.metric as SeasonMetric), claimMap.get(row.id), effective),
    );
    const summary = summarizeClaims(tasks, claimMap);
    const todayEarned = await getTodayEarned(txDb, userId, now);
    return {
      season: { ...seasonBase(season, tasks.length, now), ...summary },
      task: items.find((item) => item.code === task.code)!,
      points: buildPointsMe(account.hpBalance, account.xp, todayEarned),
      granted: { hp: task.rewardHp, xp: task.rewardXp },
    };
  });
}

// ---------- 管理端（M5-B03/B10：RBAC + 审计 + 严格校验；不能改用户积分/单局结果/账本） ----------

interface NormalizedTaskInput {
  code: string;
  metric: SeasonMetric;
  target: number;
  rewardHp: number;
  rewardXp: number;
  sortOrder: number;
}

function validateTasks(tasks: AdminSeasonTaskInput[] | undefined): NormalizedTaskInput[] {
  if (!Array.isArray(tasks) || tasks.length < SEASON_LIMITS.minTasks || tasks.length > SEASON_LIMITS.maxTasks) {
    throw validationError('Season must have between 1 and 10 tasks');
  }
  const seen = new Set<string>();
  return tasks.map((task, index) => {
    if (!SEASON_TASK_CODE_REGEX.test(task.code)) throw validationError('Invalid season task code');
    if (seen.has(task.code)) throw validationError('Duplicate season task code');
    seen.add(task.code);
    if (!SEASON_METRICS.includes(task.metric)) throw validationError('Invalid season task metric');
    if (!Number.isInteger(task.target) || task.target < SEASON_LIMITS.minTarget || task.target > SEASON_LIMITS.maxTarget) {
      throw validationError('Season task target must be between 1 and 100');
    }
    if (
      !Number.isInteger(task.rewardHp) ||
      task.rewardHp < SEASON_LIMITS.minRewardHp ||
      task.rewardHp > SEASON_LIMITS.maxRewardHp
    ) {
      throw validationError('Season task rewardHp must be between 1 and 20');
    }
    if (
      !Number.isInteger(task.rewardXp) ||
      task.rewardXp < SEASON_LIMITS.minRewardXp ||
      task.rewardXp > SEASON_LIMITS.maxRewardXp
    ) {
      throw validationError('Season task rewardXp must be between 1 and 40');
    }
    if (task.sortOrder !== undefined && (!Number.isInteger(task.sortOrder) || task.sortOrder < 0)) {
      throw validationError('Invalid season task sortOrder');
    }
    return {
      code: task.code,
      metric: task.metric,
      target: task.target,
      rewardHp: task.rewardHp,
      rewardXp: task.rewardXp,
      sortOrder: task.sortOrder ?? (index + 1) * 10,
    };
  });
}

function validateName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > 64) throw validationError('Season name must be 1–64 characters');
  return trimmed;
}

function parseWindow(startsAtRaw: string, endsAtRaw: string): { startsAt: Date; endsAt: Date } {
  const startsAt = new Date(startsAtRaw);
  const endsAt = new Date(endsAtRaw);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw validationError('Invalid season start or end time');
  }
  const durationMs = endsAt.getTime() - startsAt.getTime();
  if (durationMs <= 0) throw validationError('Season endsAt must be after startsAt');
  const minMs = SEASON_LIMITS.minDurationDays * DAY_MS;
  const maxMs = SEASON_LIMITS.maxDurationDays * DAY_MS;
  if (durationMs < minMs || durationMs > maxMs) {
    throw validationError('Season duration must be between 3 and 60 days');
  }
  return { startsAt, endsAt };
}

async function loadSeasonStats(db: Db, seasonId: string): Promise<AdminSeasonStats> {
  const [row] = await db
    .select({
      participantCount: countDistinct(userSeasonClaims.userId),
      claimCount: count(),
      grantedHp: sql<number>`coalesce(sum(${seasonTasks.rewardHp}), 0)::int`,
      grantedXp: sql<number>`coalesce(sum(${seasonTasks.rewardXp}), 0)::int`,
    })
    .from(userSeasonClaims)
    .innerJoin(seasonTasks, eq(userSeasonClaims.taskId, seasonTasks.id))
    .where(eq(userSeasonClaims.seasonId, seasonId));
  return {
    participantCount: Number(row?.participantCount ?? 0),
    claimCount: Number(row?.claimCount ?? 0),
    grantedHp: Number(row?.grantedHp ?? 0),
    grantedXp: Number(row?.grantedXp ?? 0),
  };
}

function toAdminTask(task: SeasonTaskRow): AdminSeasonTaskItem {
  return {
    id: task.id,
    code: task.code,
    metric: task.metric as SeasonMetric,
    target: task.target,
    rewardHp: task.rewardHp,
    rewardXp: task.rewardXp,
    sortOrder: task.sortOrder,
  };
}

function adminSeasonView(
  row: SeasonRow,
  tasks: SeasonTaskRow[],
  stats: AdminSeasonStats,
  now: Date,
): AdminSeasonItem {
  return {
    ...seasonBase(row, tasks.length, now),
    createdBy: row.createdBy ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    tasks: tasks.map(toAdminTask),
    stats,
  };
}

async function loadAdminSeason(db: Db, seasonId: string, now: Date = new Date()): Promise<AdminSeasonItem> {
  const [season] = await db.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1);
  if (!season) throw new AppError(404, ERROR_CODES.SEASON_NOT_FOUND, 'Season not found');
  const tasks = await loadSeasonTasks(db, seasonId);
  const stats = await loadSeasonStats(db, seasonId);
  return adminSeasonView(season, tasks, stats, now);
}

export async function listAdminSeasons(
  db: Db,
  query: { status?: SeasonStatus; page: number; pageSize: number },
  now: Date = new Date(),
): Promise<AdminSeasonsResponse> {
  const filter = query.status ? eq(seasons.status, query.status) : undefined;
  const [{ total }] = await db.select({ total: count() }).from(seasons).where(filter);
  const rows = await db
    .select()
    .from(seasons)
    .where(filter)
    .orderBy(desc(seasons.startsAt), desc(seasons.createdAt), asc(seasons.code))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const items: AdminSeasonItem[] = [];
  for (const row of rows) {
    const tasks = await loadSeasonTasks(db, row.id);
    const stats = await loadSeasonStats(db, row.id);
    items.push(adminSeasonView(row, tasks, stats, now));
  }
  return { items, page: query.page, pageSize: query.pageSize, total: Number(total ?? 0) };
}

export async function createAdminSeason(
  db: Db,
  input: { admin: AdminActor; body: CreateAdminSeasonRequest; ip?: string | null },
): Promise<AdminSeasonItem> {
  const { body } = input;
  const name = validateName(body.name);
  const window = parseWindow(body.startsAt, body.endsAt);
  const tasks = validateTasks(body.tasks);
  const code = body.code ?? `v11_${randomBytes(4).toString('hex')}`;
  if (!SEASON_CODE_REGEX.test(code)) throw validationError('Invalid season code');

  try {
    return await db.transaction(async (tx) => {
      const txDb = tx as unknown as Db;
      const [existing] = await txDb.select({ id: seasons.id }).from(seasons).where(eq(seasons.code, code)).limit(1);
      if (existing) throw new AppError(409, ERROR_CODES.SEASON_ALREADY_EXISTS, 'Season code already exists');
      const [season] = await txDb
        .insert(seasons)
        .values({
          code,
          name,
          startsAt: window.startsAt,
          endsAt: window.endsAt,
          status: 'draft',
          createdBy: input.admin.id,
        })
        .returning();
      for (const task of tasks) {
        await txDb.insert(seasonTasks).values({ seasonId: season!.id, ...task });
      }
      await writeAudit(txDb, {
        actorType: 'admin',
        actorId: input.admin.id,
        actorLabel: input.admin.username,
        action: 'admin.season.created',
        targetType: 'season',
        targetId: season!.id,
        meta: {
          code,
          name,
          startsAt: window.startsAt.toISOString(),
          endsAt: window.endsAt.toISOString(),
          status: 'draft',
          tasks: tasks.map((t) => ({
            code: t.code,
            metric: t.metric,
            target: t.target,
            rewardHp: t.rewardHp,
            rewardXp: t.rewardXp,
          })),
        },
        ip: input.ip ?? null,
      });
      return await loadAdminSeason(txDb, season!.id);
    });
  } catch (error) {
    const mapped = mapDbError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

export async function updateAdminSeason(
  db: Db,
  input: { admin: AdminActor; id: string; body: UpdateAdminSeasonRequest; ip?: string | null },
): Promise<AdminSeasonItem> {
  const { body } = input;
  if (body.name === undefined && body.startsAt === undefined && body.endsAt === undefined && body.tasks === undefined) {
    throw validationError('At least one field is required');
  }
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [existing] = await txDb.select().from(seasons).where(eq(seasons.id, input.id)).for('update');
    if (!existing) throw new AppError(404, ERROR_CODES.SEASON_NOT_FOUND, 'Season not found');
    if (existing.status !== 'draft') {
      throw new AppError(409, ERROR_CODES.SEASON_INVALID_STATE, 'Only draft seasons can be edited');
    }
    const name = body.name !== undefined ? validateName(body.name) : existing.name;
    const window = parseWindow(
      body.startsAt ?? existing.startsAt.toISOString(),
      body.endsAt ?? existing.endsAt.toISOString(),
    );
    const previousTasks = await loadSeasonTasks(txDb, existing.id);
    const nextTasks = body.tasks !== undefined ? validateTasks(body.tasks) : null;
    const now = new Date();

    const [updated] = await txDb
      .update(seasons)
      .set({ name, startsAt: window.startsAt, endsAt: window.endsAt, updatedAt: now })
      .where(eq(seasons.id, existing.id))
      .returning();

    if (nextTasks) {
      await txDb.delete(seasonTasks).where(eq(seasonTasks.seasonId, existing.id));
      for (const task of nextTasks) {
        await txDb.insert(seasonTasks).values({ seasonId: existing.id, ...task });
      }
    }
    const tasks = await loadSeasonTasks(txDb, existing.id);
    const stats = await loadSeasonStats(txDb, existing.id);

    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.season.updated',
      targetType: 'season',
      targetId: existing.id,
      meta: {
        code: existing.code,
        before: {
          name: existing.name,
          startsAt: existing.startsAt.toISOString(),
          endsAt: existing.endsAt.toISOString(),
          taskCount: previousTasks.length,
        },
        after: {
          name: updated!.name,
          startsAt: updated!.startsAt.toISOString(),
          endsAt: updated!.endsAt.toISOString(),
          taskCount: tasks.length,
          tasks: tasks.map((t) => ({
            code: t.code,
            metric: t.metric,
            target: t.target,
            rewardHp: t.rewardHp,
            rewardXp: t.rewardXp,
          })),
        },
      },
      ip: input.ip ?? null,
    });
    return adminSeasonView(updated!, tasks, stats, now);
  });
}

export async function publishAdminSeason(
  db: Db,
  input: { admin: AdminActor; id: string; ip?: string | null },
): Promise<AdminSeasonItem> {
  try {
    return await db.transaction(async (tx) => {
      const txDb = tx as unknown as Db;
      const [season] = await txDb.select().from(seasons).where(eq(seasons.id, input.id)).for('update');
      if (!season) throw new AppError(404, ERROR_CODES.SEASON_NOT_FOUND, 'Season not found');
      if (season.status !== 'draft') {
        throw new AppError(409, ERROR_CODES.SEASON_INVALID_STATE, 'Only draft seasons can be published');
      }
      const tasks = await loadSeasonTasks(txDb, season.id);
      validateTasks(
        tasks.map((t) => ({
          code: t.code,
          metric: t.metric as SeasonMetric,
          target: t.target,
          rewardHp: t.rewardHp,
          rewardXp: t.rewardXp,
          sortOrder: t.sortOrder,
        })),
      );
      // 同一时间最多 1 个 active 赛季（唯一 active；冲突返回 409 SEASON_OVERLAP）
      const [active] = await txDb
        .select({ id: seasons.id, code: seasons.code })
        .from(seasons)
        .where(eq(seasons.status, 'active'))
        .limit(1);
      if (active) throw new AppError(409, ERROR_CODES.SEASON_OVERLAP, 'Season overlaps an active season');

      const now = new Date();
      const [updated] = await txDb
        .update(seasons)
        .set({ status: 'active', updatedAt: now })
        .where(eq(seasons.id, season.id))
        .returning();
      await writeAudit(txDb, {
        actorType: 'admin',
        actorId: input.admin.id,
        actorLabel: input.admin.username,
        action: 'admin.season.published',
        targetType: 'season',
        targetId: season.id,
        meta: {
          code: season.code,
          before: { status: 'draft' },
          after: { status: 'active' },
          startsAt: season.startsAt.toISOString(),
          endsAt: season.endsAt.toISOString(),
          taskCount: tasks.length,
        },
        ip: input.ip ?? null,
      });
      const stats = await loadSeasonStats(txDb, season.id);
      return adminSeasonView(updated!, tasks, stats, now);
    });
  } catch (error) {
    const mapped = mapDbError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

export async function endAdminSeason(
  db: Db,
  input: { admin: AdminActor; id: string; ip?: string | null },
): Promise<AdminSeasonItem> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [season] = await txDb.select().from(seasons).where(eq(seasons.id, input.id)).for('update');
    if (!season) throw new AppError(404, ERROR_CODES.SEASON_NOT_FOUND, 'Season not found');
    if (season.status !== 'active') {
      throw new AppError(409, ERROR_CODES.SEASON_INVALID_STATE, 'Only active seasons can be ended');
    }
    const now = new Date();
    const [updated] = await txDb
      .update(seasons)
      .set({ status: 'ended', updatedAt: now })
      .where(eq(seasons.id, season.id))
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.season.ended',
      targetType: 'season',
      targetId: season.id,
      meta: { code: season.code, before: { status: 'active' }, after: { status: 'ended' } },
      ip: input.ip ?? null,
    });
    const tasks = await loadSeasonTasks(txDb, season.id);
    const stats = await loadSeasonStats(txDb, season.id);
    return adminSeasonView(updated!, tasks, stats, now);
  });
}
