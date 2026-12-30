import { and, count, desc, eq, gte, sql } from 'drizzle-orm';
import { puzzleDefinitions, userPuzzleAttempts, users, type Db, type PuzzleDefinitionRow } from '@hash-play/database';
import {
  PUZZLE_ALGORITHM,
  PUZZLE_MAX_ATTEMPTS,
  PUZZLE_REWARD_HP,
  PUZZLE_REWARD_XP,
  buildDailyPuzzle,
  normalizePuzzleAnswer,
  puzzleAnswerHash,
} from '@hash-play/game-engine';
import { getDailyPeriodKey } from '@hash-play/point-engine';
import {
  ERROR_CODES,
  type AdminPuzzleItem,
  type AdminPuzzleResponse,
  type AdminPuzzlesResponse,
  type CreatePuzzleRequest,
  type PuzzleItem,
  type PuzzleParams,
  type PuzzleTodayResponse,
  type SubmitPuzzleResponse,
  type UpdatePuzzleRequest,
} from '@hash-play/shared-types';
import { AppError, mapDbError, validationError } from '../errors';
import { writeAudit } from '../lib/audit';
import type { AdminActor } from './points';
import { getPointsMe, recordLedgerEntryTx } from './points';
import { isFlagOn } from './features';

/** 每日哈希解谜统一受 v10.games.puzzle 控制（默认关闭，关闭时 403 FEATURE_DISABLED）。 */
export const PUZZLE_FLAG = 'v10.games.puzzle';
export const PUZZLE_TIMEZONE = 'Asia/Phnom_Penh' as const;
export const PUZZLE_SOLVE_REASON = 'puzzle_solve';
/** 跨题目提交限频：同一用户 60 秒内最多 20 次提交（另有每题 PUZZLE_MAX_ATTEMPTS 次上限）。 */
export const PUZZLE_SUBMIT_RATE_LIMIT = 20;
const PUZZLE_SUBMIT_RATE_WINDOW_MS = 60 * 1000;

async function assertPuzzleOn(db: Db): Promise<void> {
  if (!(await isFlagOn(db, PUZZLE_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
}

function toParamsJson(p: PuzzleParams): Record<string, unknown> {
  return { algorithm: p.algorithm, salt: p.salt, prefix: p.prefix, rangeMin: p.rangeMin, rangeMax: p.rangeMax };
}

function parseParams(raw: unknown): PuzzleParams {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<PuzzleParams>;
  return {
    algorithm: typeof p.algorithm === 'string' ? p.algorithm : PUZZLE_ALGORITHM,
    salt: typeof p.salt === 'string' ? p.salt : '',
    prefix: typeof p.prefix === 'string' ? p.prefix : '',
    rangeMin: typeof p.rangeMin === 'number' ? p.rangeMin : 0,
    rangeMax: typeof p.rangeMax === 'number' ? p.rangeMax : 9999,
  };
}

interface AttemptStats { attemptsUsed: number; solved: boolean; solvedAt: Date | null }

async function loadAttemptStats(db: Db, userId: string, puzzleId: string): Promise<AttemptStats> {
  const [row] = await db
    .select({
      attemptsUsed: count(),
      solved: sql<boolean>`coalesce(bool_or(${userPuzzleAttempts.solved}), false)`,
    })
    .from(userPuzzleAttempts)
    .where(and(eq(userPuzzleAttempts.userId, userId), eq(userPuzzleAttempts.puzzleId, puzzleId)));
  const [solvedRow] = await db
    .select({ createdAt: userPuzzleAttempts.createdAt })
    .from(userPuzzleAttempts)
    .where(and(eq(userPuzzleAttempts.userId, userId), eq(userPuzzleAttempts.puzzleId, puzzleId), eq(userPuzzleAttempts.solved, true)))
    .limit(1);
  return {
    attemptsUsed: Number(row?.attemptsUsed ?? 0),
    solved: Boolean(row?.solved),
    solvedAt: solvedRow?.createdAt ?? null,
  };
}

function toPuzzleItem(row: PuzzleDefinitionRow, stats: AttemptStats): PuzzleItem {
  const attemptsUsed = Math.max(0, stats.attemptsUsed);
  const attemptsRemaining = Math.max(0, PUZZLE_MAX_ATTEMPTS - attemptsUsed);
  return {
    id: row.id,
    periodKey: row.periodKey,
    difficulty: row.difficulty,
    promptKey: row.promptKey,
    params: parseParams(row.paramsJson),
    rewardHp: row.rewardHp,
    rewardXp: row.rewardXp,
    solved: stats.solved,
    solvedAt: stats.solvedAt ? stats.solvedAt.toISOString() : null,
    attemptsUsed,
    attemptsRemaining,
    attemptsExhausted: !stats.solved && attemptsRemaining === 0,
    timezone: PUZZLE_TIMEZONE,
  };
}

function toAdminPuzzleItem(row: PuzzleDefinitionRow, attemptCount: number, solvedCount: number): AdminPuzzleItem {
  return {
    id: row.id,
    periodKey: row.periodKey,
    difficulty: row.difficulty,
    promptKey: row.promptKey,
    params: parseParams(row.paramsJson),
    rewardHp: row.rewardHp,
    rewardXp: row.rewardXp,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    attemptCount,
    solvedCount,
  };
}

/**
 * 当天（Asia/Phnom_Penh）题目：若不存在则由纯函数 buildDailyPuzzle 确定性生成并入库。
 * 仅落 params / promptKey / answer_hash，任何返回值都不含答案明文或答案哈希。
 */
async function findOrCreateDailyPuzzle(db: Db, periodKey: string): Promise<PuzzleDefinitionRow | null> {
  const [existing] = await db.select().from(puzzleDefinitions).where(eq(puzzleDefinitions.periodKey, periodKey));
  if (existing) return existing;
  const spec = buildDailyPuzzle(periodKey);
  await db
    .insert(puzzleDefinitions)
    .values({
      periodKey,
      difficulty: spec.difficulty,
      promptKey: spec.promptKey,
      paramsJson: toParamsJson(spec.params),
      answerHash: spec.answerHash,
      rewardHp: spec.rewardHp,
      rewardXp: spec.rewardXp,
      enabled: true,
    })
    .onConflictDoNothing();
  const [row] = await db.select().from(puzzleDefinitions).where(eq(puzzleDefinitions.periodKey, periodKey));
  return row ?? null;
}

export async function getTodayPuzzle(db: Db, userId: string, now: Date = new Date()): Promise<PuzzleTodayResponse> {
  await assertPuzzleOn(db);
  const periodKey = getDailyPeriodKey(now);
  const row = await findOrCreateDailyPuzzle(db, periodKey);
  if (!row || !row.enabled) throw new AppError(404, ERROR_CODES.PUZZLE_NOT_FOUND, 'Puzzle not found');
  const stats = await loadAttemptStats(db, userId, row.id);
  return { puzzle: toPuzzleItem(row, stats), timezone: PUZZLE_TIMEZONE };
}

export async function submitPuzzle(
  db: Db,
  userId: string,
  puzzleId: string,
  rawAnswer: string,
  now: Date = new Date(),
): Promise<SubmitPuzzleResponse> {
  await assertPuzzleOn(db);
  const normalized = normalizePuzzleAnswer(rawAnswer);
  if (normalized === null) throw validationError('Answer must be an integer between 0 and 9999');

  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    // 用户行锁串行化同一用户的并发提交（与 play / 领奖一致的锁顺序）。
    await txDb.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');

    const [puzzle] = await txDb.select().from(puzzleDefinitions).where(eq(puzzleDefinitions.id, puzzleId));
    if (!puzzle || !puzzle.enabled) throw new AppError(404, ERROR_CODES.PUZZLE_NOT_FOUND, 'Puzzle not found');

    const windowStart = new Date(now.getTime() - PUZZLE_SUBMIT_RATE_WINDOW_MS);
    const [recent] = await txDb
      .select({ n: count() })
      .from(userPuzzleAttempts)
      .where(and(eq(userPuzzleAttempts.userId, userId), gte(userPuzzleAttempts.createdAt, windowStart)));
    if (Number(recent?.n ?? 0) >= PUZZLE_SUBMIT_RATE_LIMIT) {
      throw new AppError(429, ERROR_CODES.RATE_LIMITED, 'Too many puzzle submissions');
    }

    const attempts = await txDb
      .select({ solved: userPuzzleAttempts.solved })
      .from(userPuzzleAttempts)
      .where(and(eq(userPuzzleAttempts.userId, userId), eq(userPuzzleAttempts.puzzleId, puzzleId)));
    if (attempts.some((a) => a.solved)) {
      throw new AppError(409, ERROR_CODES.PUZZLE_ALREADY_SOLVED, 'Puzzle already solved');
    }
    const attemptsUsed = attempts.length;
    if (attemptsUsed >= PUZZLE_MAX_ATTEMPTS) {
      throw new AppError(409, ERROR_CODES.PUZZLE_ATTEMPTS_EXHAUSTED, 'No attempts remaining');
    }

    // 只比较答案哈希；attempts 表同样只存归一化答案的 SHA-256 哈希，不落答案明文。
    const answerHash = puzzleAnswerHash(puzzle.periodKey, normalized);
    const correct = answerHash === puzzle.answerHash;
    const attemptNo = attemptsUsed + 1;
    await txDb.insert(userPuzzleAttempts).values({
      userId,
      puzzleId,
      submittedAnswer: answerHash,
      solved: correct,
      attemptNo,
      createdAt: now,
    });

    let granted: { hp: number; xp: number } | undefined;
    if (correct) {
      if (puzzle.rewardHp > 0) {
        await recordLedgerEntryTx(txDb, {
          userId,
          currency: 'HP',
          delta: puzzle.rewardHp,
          reason: PUZZLE_SOLVE_REASON,
          refType: 'puzzle',
          refId: puzzle.id,
          idempotencyKey: `puzzle:${puzzle.id}:HP`,
          createdAt: now,
        });
      }
      if (puzzle.rewardXp > 0) {
        await recordLedgerEntryTx(txDb, {
          userId,
          currency: 'XP',
          delta: puzzle.rewardXp,
          reason: PUZZLE_SOLVE_REASON,
          refType: 'puzzle',
          refId: puzzle.id,
          idempotencyKey: `puzzle:${puzzle.id}:XP`,
          createdAt: now,
        });
      }
      granted = { hp: puzzle.rewardHp, xp: puzzle.rewardXp };
    }

    const newAttemptsUsed = attemptsUsed + 1;
    const attemptsRemaining = Math.max(0, PUZZLE_MAX_ATTEMPTS - newAttemptsUsed);
    const puzzleItem: PuzzleItem = toPuzzleItem(puzzle, {
      attemptsUsed: newAttemptsUsed,
      solved: correct,
      solvedAt: correct ? now : null,
    });
    const points = await getPointsMe(txDb, userId, now);
    return {
      correct,
      solved: correct,
      attemptsUsed: newAttemptsUsed,
      attemptsRemaining,
      puzzle: puzzleItem,
      points,
      ...(granted ? { granted } : {}),
    };
  }).catch((error: unknown) => {
    const mapped = mapDbError(error);
    if (mapped) throw mapped;
    throw error;
  });
}

export async function listAdminPuzzles(db: Db): Promise<AdminPuzzlesResponse> {
  await assertPuzzleOn(db);
  const rows = await db
    .select()
    .from(puzzleDefinitions)
    .orderBy(desc(puzzleDefinitions.periodKey), desc(puzzleDefinitions.createdAt));
  const stats = await db
    .select({
      puzzleId: userPuzzleAttempts.puzzleId,
      attempts: count(),
      solved: sql<number>`count(*) filter (where ${userPuzzleAttempts.solved})::int`,
    })
    .from(userPuzzleAttempts)
    .groupBy(userPuzzleAttempts.puzzleId);
  return {
    items: rows.map((row) => {
      const s = stats.find((item) => item.puzzleId === row.id);
      return toAdminPuzzleItem(row, Number(s?.attempts ?? 0), Number(s?.solved ?? 0));
    }),
  };
}

export async function createAdminPuzzle(
  db: Db,
  input: { admin: AdminActor; body: CreatePuzzleRequest; ip: string | null },
): Promise<AdminPuzzleResponse> {
  await assertPuzzleOn(db);
  const { admin, body, ip } = input;
  const normalized = normalizePuzzleAnswer(body.answer);
  if (normalized === null) throw validationError('Answer must be an integer between 0 and 9999');

  const answerHash = puzzleAnswerHash(body.periodKey, normalized);
  let params: PuzzleParams;
  if (body.params) {
    if (body.params.salt !== body.periodKey) throw validationError('params.salt must equal periodKey');
    const value = Number(normalized);
    if (value < body.params.rangeMin || value > body.params.rangeMax) {
      throw validationError('Answer is outside params range');
    }
    if (!answerHash.startsWith(body.params.prefix)) {
      throw validationError('Answer hash does not match params.prefix');
    }
    params = { ...body.params };
  } else {
    params = {
      algorithm: PUZZLE_ALGORITHM,
      salt: body.periodKey,
      prefix: answerHash.slice(0, 3),
      rangeMin: 0,
      rangeMax: 9999,
    };
  }

  const difficulty = body.difficulty ?? 'normal';
  const rewardHp = body.rewardHp ?? PUZZLE_REWARD_HP;
  const rewardXp = body.rewardXp ?? PUZZLE_REWARD_XP;
  const enabled = body.enabled ?? true;

  try {
    const row = await db.transaction(async (tx) => {
      const txDb = tx as unknown as Db;
      const [existing] = await txDb
        .select({ id: puzzleDefinitions.id })
        .from(puzzleDefinitions)
        .where(eq(puzzleDefinitions.periodKey, body.periodKey));
      if (existing) throw new AppError(409, ERROR_CODES.BAD_REQUEST, 'Puzzle already exists for this period');
      const [inserted] = await txDb
        .insert(puzzleDefinitions)
        .values({
          periodKey: body.periodKey,
          difficulty,
          promptKey: body.promptKey,
          paramsJson: toParamsJson(params),
          answerHash,
          rewardHp,
          rewardXp,
          enabled,
        })
        .returning();
      await writeAudit(txDb, {
        actorType: 'admin',
        actorId: admin.id,
        actorLabel: admin.username,
        action: 'admin.puzzle.created',
        targetType: 'puzzle',
        targetId: inserted!.id,
        meta: { periodKey: body.periodKey, difficulty, promptKey: body.promptKey, rewardHp, rewardXp, enabled },
        ip,
      });
      return inserted!;
    });
    return { puzzle: toAdminPuzzleItem(row, 0, 0) };
  } catch (error) {
    const mapped = mapDbError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

export async function updateAdminPuzzle(
  db: Db,
  input: { admin: AdminActor; id: string; body: UpdatePuzzleRequest; ip: string | null },
): Promise<AdminPuzzleResponse> {
  await assertPuzzleOn(db);
  const { admin, id, body, ip } = input;
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [before] = await txDb.select().from(puzzleDefinitions).where(eq(puzzleDefinitions.id, id)).for('update');
    if (!before) throw new AppError(404, ERROR_CODES.PUZZLE_NOT_FOUND, 'Puzzle not found');
    const [after] = await txDb
      .update(puzzleDefinitions)
      .set({ enabled: body.enabled })
      .where(eq(puzzleDefinitions.id, id))
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: admin.id,
      actorLabel: admin.username,
      action: 'admin.puzzle.enabled_changed',
      targetType: 'puzzle',
      targetId: id,
      meta: { periodKey: before.periodKey, before: { enabled: before.enabled }, after: { enabled: after!.enabled } },
      ip,
    });
    const [stats] = await txDb
      .select({
        attempts: count(),
        solved: sql<number>`count(*) filter (where ${userPuzzleAttempts.solved})::int`,
      })
      .from(userPuzzleAttempts)
      .where(eq(userPuzzleAttempts.puzzleId, id));
    return { puzzle: toAdminPuzzleItem(after!, Number(stats?.attempts ?? 0), Number(stats?.solved ?? 0)) };
  });
}
