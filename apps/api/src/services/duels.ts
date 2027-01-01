import { randomBytes } from 'node:crypto';
import { and, desc, eq, gte, inArray, or } from 'drizzle-orm';
import { duelMatches, notifications, pointLedger, users, type Db, type DuelMatchRow } from '@hash-play/database';
import { DUEL_NONCE, commitment, deriveDuelRolls } from '@hash-play/game-engine';
import { getDayStartUtc } from '@hash-play/point-engine';
import {
  DUEL_PAIR_DAILY_LIMIT,
  DUEL_REWARD_HP,
  DUEL_REWARD_XP,
  ERROR_CODES,
  INVITE_CODE_ALPHABET,
  type DuelItem,
  type DuelOutcome,
  type DuelRevealResponse,
  type DuelResponse,
  type DuelStatus,
  type DuelsMeResponse,
  type DuelVerification,
} from '@hash-play/shared-types';
import { AppError } from '../errors';
import { isNotificationAllowed } from './notification-prefs';
import { isFlagOn } from './features';
import { recordLedgerEntryTx } from './points';

/** 好友对战统一受 v10.games.duel 控制（默认关闭，关闭时 403 FEATURE_DISABLED）。 */
export const DUEL_FLAG = 'v10.games.duel';
export const DUEL_TTL_MS = 24 * 60 * 60 * 1000;
export const DUEL_REWARD_REASON = 'duel_participation';
const CODE_LENGTH = 8;
const LIST_LIMIT = 50;

class DuelExpiredError extends Error {
  constructor(readonly duelId: string) {
    super('Duel expired');
  }
}

async function assertDuelOn(db: Db): Promise<void> {
  if (!(await isFlagOn(db, DUEL_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
}

function randomDuelCode(): string {
  const bytes = randomBytes(CODE_LENGTH);
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += INVITE_CODE_ALPHABET[bytes[i]! % INVITE_CODE_ALPHABET.length];
  return code;
}

function newSeed(): string {
  return randomBytes(16).toString('hex');
}

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return (e?.code ?? e?.cause?.code) === '23505';
}

function effectiveStatus(row: DuelMatchRow, now: Date): DuelStatus {
  const status = row.status as DuelStatus;
  if ((status === 'waiting' || status === 'ready') && row.expiresAt.getTime() <= now.getTime()) return 'expired';
  return status;
}

function outcomeOf(creatorRoll: number | null, opponentRoll: number | null): DuelOutcome | null {
  if (creatorRoll === null || opponentRoll === null) return null;
  return creatorRoll > opponentRoll ? 'creator' : opponentRoll > creatorRoll ? 'opponent' : 'draw';
}

function duelView(row: DuelMatchRow, now: Date): DuelItem {
  const base: DuelItem = {
    id: row.id,
    code: row.code,
    gameCode: 'duel',
    status: effectiveStatus(row, now),
    creatorId: row.creatorId,
    opponentId: row.opponentId,
    serverSeedHash: row.serverSeedHash,
    creatorRoll: row.creatorRoll,
    opponentRoll: row.opponentRoll,
    winnerId: row.winnerId,
    outcome: outcomeOf(row.creatorRoll, row.opponentRoll),
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    revealedAt: row.revealedAt ? row.revealedAt.toISOString() : null,
  };
  // 揭示前绝不泄露 serverSeed 与双方 seed；揭示后双方可离线复算
  if (row.status === 'revealed') {
    return {
      ...base,
      serverSeed: row.serverSeed,
      creatorSeed: row.creatorSeed,
      ...(row.opponentSeed !== null ? { opponentSeed: row.opponentSeed } : {}),
    };
  }
  return base;
}

function buildVerification(row: DuelMatchRow): DuelVerification {
  const hasOpponent = row.opponentId !== null && row.opponentSeed !== null;
  const rolls = deriveDuelRolls(row.serverSeed, row.creatorSeed, row.opponentSeed ?? '', DUEL_NONCE);
  const hashMatches = commitment(row.serverSeed) === row.serverSeedHash;
  const rollsMatch = hasOpponent && row.creatorRoll === rolls.creatorRoll && row.opponentRoll === rolls.opponentRoll;
  const expectedWinner = rolls.outcome === 'creator' ? row.creatorId : rolls.outcome === 'opponent' ? row.opponentId : null;
  const winnerMatches = hasOpponent && row.winnerId === expectedWinner;
  return {
    computedCreatorRoll: rolls.creatorRoll,
    computedOpponentRoll: rolls.opponentRoll,
    hashMatches,
    rollsMatch,
    winnerMatches,
    valid: hashMatches && rollsMatch && winnerMatches,
  };
}

async function markExpired(db: Db, id: string): Promise<void> {
  await db
    .update(duelMatches)
    .set({ status: 'expired' })
    .where(and(eq(duelMatches.id, id), inArray(duelMatches.status, ['waiting', 'ready'])));
}

async function countPairRevealedToday(db: Db, userA: string, userB: string, now: Date): Promise<number> {
  const dayStart = getDayStartUtc(now);
  const pair = or(
    and(eq(duelMatches.creatorId, userA), eq(duelMatches.opponentId, userB)),
    and(eq(duelMatches.creatorId, userB), eq(duelMatches.opponentId, userA)),
  );
  const rows = await db
    .select({ id: duelMatches.id })
    .from(duelMatches)
    .where(and(pair, eq(duelMatches.status, 'revealed'), gte(duelMatches.revealedAt, dayStart)));
  return rows.length;
}

async function notifyTx(tx: Db, userId: string, data: Record<string, unknown>, now: Date): Promise<void> {
  const [user] = await tx.select({ notifyOptIn: users.notifyOptIn }).from(users).where(eq(users.id, userId));
  if (!user?.notifyOptIn) return;
  // V1.1 M5-B09：v11.notify_prefs 开启时按分类偏好过滤（duel_invite → social；关闭不写库）
  if (!(await isNotificationAllowed(tx, userId, 'duel_invite'))) return;
  await tx.insert(notifications).values({ userId, type: 'duel_invite', data, createdAt: now });
}

export async function createDuel(
  db: Db,
  userId: string,
  body: { seed?: string },
  now: Date = new Date(),
): Promise<DuelResponse> {
  await assertDuelOn(db);
  const serverSeed = randomBytes(32).toString('hex');
  const expiresAt = new Date(now.getTime() + DUEL_TTL_MS);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomDuelCode();
    try {
      const [row] = await db
        .insert(duelMatches)
        .values({
          code,
          gameCode: 'duel',
          creatorId: userId,
          status: 'waiting',
          serverSeed,
          serverSeedHash: commitment(serverSeed),
          creatorSeed: body.seed ?? newSeed(),
          expiresAt,
          createdAt: now,
        })
        .returning();
      return { duel: duelView(row!, now) };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'Unable to allocate duel code');
}

export async function joinDuel(
  db: Db,
  userId: string,
  rawCode: string,
  body: { seed?: string },
  now: Date = new Date(),
): Promise<DuelResponse> {
  await assertDuelOn(db);
  const code = rawCode.trim().toUpperCase();
  try {
    return await db.transaction(async (tx) => {
      const txDb = tx as unknown as Db;
      const [row] = await txDb.select().from(duelMatches).where(eq(duelMatches.code, code)).for('update');
      if (!row) throw new AppError(404, ERROR_CODES.DUEL_NOT_FOUND, 'Duel not found');
      if (effectiveStatus(row, now) === 'expired') throw new DuelExpiredError(row.id);
      if (row.creatorId === userId) {
        throw new AppError(400, ERROR_CODES.DUEL_SELF_NOT_ALLOWED, 'Cannot join your own duel');
      }
      if (row.status === 'waiting') {
        const pairToday = await countPairRevealedToday(txDb, row.creatorId, userId, now);
        if (pairToday >= DUEL_PAIR_DAILY_LIMIT) {
          throw new AppError(409, ERROR_CODES.DUEL_INVALID_STATE, 'Daily duel limit reached for this pair');
        }
        const [updated] = await txDb
          .update(duelMatches)
          .set({ opponentId: userId, opponentSeed: body.seed ?? newSeed(), status: 'ready' })
          .where(and(eq(duelMatches.id, row.id), eq(duelMatches.status, 'waiting')))
          .returning();
        if (!updated) throw new AppError(409, ERROR_CODES.DUEL_FULL, 'Duel is already full');
        await notifyTx(txDb, row.creatorId, { duelId: row.id, code: row.code, status: 'ready', joinedBy: userId }, now);
        return { duel: duelView(updated, now) };
      }
      if (row.status === 'ready' || row.status === 'revealed') {
        if (row.opponentId === userId) return { duel: duelView(row, now) };
        throw new AppError(409, ERROR_CODES.DUEL_FULL, 'Duel is already full');
      }
      throw new AppError(409, ERROR_CODES.DUEL_INVALID_STATE, 'Duel is not joinable');
    });
  } catch (error) {
    if (error instanceof DuelExpiredError) {
      await markExpired(db, error.duelId);
      throw new AppError(409, ERROR_CODES.DUEL_INVALID_STATE, 'Duel has expired');
    }
    throw error;
  }
}

export async function cancelDuel(
  db: Db,
  userId: string,
  rawCode: string,
  now: Date = new Date(),
): Promise<DuelResponse> {
  await assertDuelOn(db);
  const code = rawCode.trim().toUpperCase();
  try {
    return await db.transaction(async (tx) => {
      const txDb = tx as unknown as Db;
      const [row] = await txDb.select().from(duelMatches).where(eq(duelMatches.code, code)).for('update');
      if (!row) throw new AppError(404, ERROR_CODES.DUEL_NOT_FOUND, 'Duel not found');
      if (effectiveStatus(row, now) === 'expired') throw new DuelExpiredError(row.id);
      if (row.creatorId !== userId) throw new AppError(403, ERROR_CODES.FORBIDDEN, 'Only creator can cancel');
      if (row.status !== 'waiting' && row.status !== 'ready') {
        throw new AppError(409, ERROR_CODES.DUEL_INVALID_STATE, 'Duel cannot be cancelled');
      }
      const [updated] = await txDb
        .update(duelMatches)
        .set({ status: 'cancelled' })
        .where(eq(duelMatches.id, row.id))
        .returning();
      return { duel: duelView(updated!, now) };
    });
  } catch (error) {
    if (error instanceof DuelExpiredError) {
      await markExpired(db, error.duelId);
      throw new AppError(409, ERROR_CODES.DUEL_INVALID_STATE, 'Duel has expired');
    }
    throw error;
  }
}

export async function revealDuel(
  db: Db,
  userId: string,
  rawCode: string,
  now: Date = new Date(),
): Promise<DuelRevealResponse> {
  await assertDuelOn(db);
  const code = rawCode.trim().toUpperCase();
  try {
    return await db.transaction(async (tx) => {
      const txDb = tx as unknown as Db;
      const [row] = await txDb.select().from(duelMatches).where(eq(duelMatches.code, code)).for('update');
      if (!row) throw new AppError(404, ERROR_CODES.DUEL_NOT_FOUND, 'Duel not found');
      if (row.creatorId !== userId && row.opponentId !== userId) {
        throw new AppError(404, ERROR_CODES.DUEL_NOT_FOUND, 'Duel not found');
      }
      if (effectiveStatus(row, now) === 'expired') throw new DuelExpiredError(row.id);
      if (row.status === 'waiting' || row.status === 'cancelled' || row.status === 'expired') {
        throw new AppError(409, ERROR_CODES.DUEL_INVALID_STATE, 'Duel is not ready to reveal');
      }
      if (row.status === 'revealed') {
        const [rewardedRow] = await txDb
          .select({ id: pointLedger.id })
          .from(pointLedger)
          .where(
            and(
              eq(pointLedger.userId, row.creatorId),
              eq(pointLedger.idempotencyKey, `duel:${row.id}:${row.creatorId}:HP`),
            ),
          )
          .limit(1);
        const rewarded = !!rewardedRow;
        return {
          duel: duelView(row, now),
          verification: buildVerification(row),
          rewarded,
          granted: rewarded ? { hp: DUEL_REWARD_HP, xp: DUEL_REWARD_XP } : null,
        };
      }

      // status === 'ready'：双 seed 揭示并结算固定参与奖励（与输赢无关、双方相同、无 HP 扣除）
      const opponentId = row.opponentId!;
      const opponentSeed = row.opponentSeed!;
      const rolls = deriveDuelRolls(row.serverSeed, row.creatorSeed, opponentSeed, DUEL_NONCE);
      const winnerId = rolls.outcome === 'creator' ? row.creatorId : rolls.outcome === 'opponent' ? opponentId : null;
      const participantIds = [row.creatorId, opponentId].sort();
      // 按 id 排序锁双方 users 行，避免并发结算死锁
      await txDb.select({ id: users.id }).from(users).where(inArray(users.id, participantIds)).orderBy(users.id).for('update');

      const pairToday = await countPairRevealedToday(txDb, row.creatorId, opponentId, now);
      let rewarded = false;
      if (pairToday < DUEL_PAIR_DAILY_LIMIT) {
        rewarded = true;
        for (const uid of participantIds) {
          if (DUEL_REWARD_HP > 0) {
            await recordLedgerEntryTx(txDb, {
              userId: uid,
              currency: 'HP',
              delta: DUEL_REWARD_HP,
              reason: DUEL_REWARD_REASON,
              refType: 'duel',
              refId: row.id,
              idempotencyKey: `duel:${row.id}:${uid}:HP`,
              createdAt: now,
            });
          }
          if (DUEL_REWARD_XP > 0) {
            await recordLedgerEntryTx(txDb, {
              userId: uid,
              currency: 'XP',
              delta: DUEL_REWARD_XP,
              reason: DUEL_REWARD_REASON,
              refType: 'duel',
              refId: row.id,
              idempotencyKey: `duel:${row.id}:${uid}:XP`,
              createdAt: now,
            });
          }
        }
      }

      const [updated] = await txDb
        .update(duelMatches)
        .set({
          status: 'revealed',
          creatorRoll: rolls.creatorRoll,
          opponentRoll: rolls.opponentRoll,
          winnerId,
          revealedAt: now,
        })
        .where(eq(duelMatches.id, row.id))
        .returning();
      await notifyTx(txDb, row.creatorId, { duelId: row.id, code: row.code, status: 'revealed', outcome: rolls.outcome }, now);
      await notifyTx(txDb, opponentId, { duelId: row.id, code: row.code, status: 'revealed', outcome: rolls.outcome }, now);
      return {
        duel: duelView(updated!, now),
        verification: buildVerification(updated!),
        rewarded,
        granted: rewarded ? { hp: DUEL_REWARD_HP, xp: DUEL_REWARD_XP } : null,
      };
    });
  } catch (error) {
    if (error instanceof DuelExpiredError) {
      await markExpired(db, error.duelId);
      throw new AppError(409, ERROR_CODES.DUEL_INVALID_STATE, 'Duel has expired');
    }
    throw error;
  }
}

export async function getDuel(
  db: Db,
  userId: string,
  id: string,
  now: Date = new Date(),
): Promise<DuelResponse> {
  await assertDuelOn(db);
  const [row] = await db.select().from(duelMatches).where(eq(duelMatches.id, id));
  if (!row || (row.creatorId !== userId && row.opponentId !== userId)) {
    throw new AppError(404, ERROR_CODES.DUEL_NOT_FOUND, 'Duel not found');
  }
  return { duel: duelView(row, now) };
}

export async function listMyDuels(db: Db, userId: string, now: Date = new Date()): Promise<DuelsMeResponse> {
  await assertDuelOn(db);
  const rows = await db
    .select()
    .from(duelMatches)
    .where(or(eq(duelMatches.creatorId, userId), eq(duelMatches.opponentId, userId)))
    .orderBy(desc(duelMatches.createdAt), desc(duelMatches.id))
    .limit(LIST_LIMIT);
  return { items: rows.map((row) => duelView(row, now)) };
}
