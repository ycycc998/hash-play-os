import { randomBytes } from 'node:crypto';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import { gameCommitments, gameModules, gameRounds, gameRuleVersions, userGameState, users, type Db } from '@hash-play/database';
import { GAME_CODES, builtinGameDefinition, commitment, deriveRacingTrace, deriveRoll, evaluate, ruleDefinition, type GameCode } from '@hash-play/game-engine';
import type { GameModule, GameRound, PlayGameRequest } from '@hash-play/shared-types';
import { AppError } from '../errors';
import { assertFeatureEnabled, GAME_FEATURE_FLAGS } from './features';
import { listLobbyThirdPartyModules } from './third-party';
import { handleGameRoundCompletedTx } from './points';
import { applyFeaturedBonusTx } from './featured';
import { trackEvent } from './events';
import { encodeCursor, type Cursor } from '../lib/pagination';
import { grantInviteActivationRewardTx } from './growth';

export function roundView(row: typeof gameRounds.$inferSelect): GameRound {
  return { id: row.id, gameCode: row.gameCode as GameCode, rulesVersion: row.rulesVersion, option: row.option,
    ...evaluate(row.gameCode as GameCode, row.option, row.roll), roll: row.roll, hit: row.hit,
    clientSeed: row.clientSeed, serverSeed: row.serverSeed, serverSeedHash: row.serverSeedHash, nonce: row.nonce,
    status: 'revealed', createdAt: row.createdAt.toISOString(), revealedAt: row.revealedAt.toISOString() };
}
function freshSeed() {
  const serverSeed = randomBytes(32).toString('hex');
  return { serverSeed, serverSeedHash: commitment(serverSeed), createdAt: new Date() };
}
export function commitmentView(row: typeof gameCommitments.$inferSelect) {
  return { serverSeedHash: row.serverSeedHash, createdAt: row.createdAt.toISOString() };
}
export async function modules(db: Db): Promise<GameModule[]> {
  const rows = await db.select().from(gameModules).orderBy(gameModules.sortOrder);
  // 仅返回内置注册表（GAME_CODES / BUILTIN_GAMES）内的模块；游戏工厂发布的新模块在白名单扩展前不进入大厅/可玩列表
  return rows
    .filter((r) => (GAME_CODES as readonly string[]).includes(r.code))
    .map(r => {
      const def = builtinGameDefinition(r.code as GameCode)!;
      return {
        ...r,
        code: def.code,
        nameKey: def.nameKey,
        rules: ruleDefinition(def.code),
        provider: def.provider,
        entry: def.entry,
        category: def.category,
        badgeKey: def.badgeKey,
        iconKey: def.iconKey,
      };
    });
}
/** 大厅合并视图（M4-B21 插件接口）：内置模块 + 已启用且已审批的第三方应用，按 sortOrder ASC、code ASC 排序。 */
export async function lobbyModules(db: Db, allowlist?: string[]): Promise<GameModule[]> {
  const [builtin, external] = await Promise.all([modules(db), listLobbyThirdPartyModules(db, allowlist)]);
  return [...builtin, ...external].sort((a, b) => a.sortOrder - b.sortOrder || String(a.code).localeCompare(String(b.code)));
}
/** 用户行锁串行化跨游戏承诺、nonce 与幂等请求（不依赖进程内锁）。 */
async function lockUser(db: Db, userId: string) {
  await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
}
export async function getCommitment(db: Db, userId: string) {
  return db.transaction(async tx => {
    await lockUser(tx, userId);
    await tx.insert(gameCommitments).values({ userId, ...freshSeed() }).onConflictDoNothing();
    const [pending] = await tx.select().from(gameCommitments).where(eq(gameCommitments.userId, userId));
    const [previous] = await tx.select().from(gameRounds).where(eq(gameRounds.userId, userId)).orderBy(desc(gameRounds.createdAt), desc(gameRounds.id)).limit(1);
    return { ...commitmentView(pending), previousRound: previous ? roundView(previous) : null };
  });
}
export async function play(db: Db, userId: string, code: GameCode, body: PlayGameRequest) {
  if (!ruleDefinition(code).options.includes(body.option)) throw new AppError(400, 'VALIDATION_ERROR', 'Invalid option');
  return db.transaction(async tx => {
    await lockUser(tx, userId);
    const flag = GAME_FEATURE_FLAGS[code];
    if (flag) await assertFeatureEnabled(tx as unknown as Db, flag, true);
    if (body.idempotencyKey) {
      const [existing] = await tx.select().from(gameRounds).where(and(eq(gameRounds.userId, userId), eq(gameRounds.idempotencyKey, body.idempotencyKey)));
      if (existing) {
        if (existing.gameCode !== code || existing.option !== body.option || (body.clientSeed !== undefined && body.clientSeed !== existing.clientSeed)) {
          throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'Key already used for another request');
        }
        const [pending] = await tx.select().from(gameCommitments).where(eq(gameCommitments.userId, userId));
        return { round: roundView(existing), nextCommitment: commitmentView(pending) };
      }
    }
    // 与模块开关互斥，开关提交后新场次不会穿透。
    const [module] = await tx.select().from(gameModules).where(eq(gameModules.code, code)).for('share');
    if (!module?.enabled) throw new AppError(403, 'GAME_DISABLED', 'Game is disabled');
    const [pending] = await tx.select().from(gameCommitments).where(eq(gameCommitments.userId, userId));
    if (!pending) throw new AppError(409, 'COMMITMENT_REQUIRED', 'Fetch commitment before playing');
    if (body.commitmentHash && body.commitmentHash !== pending.serverSeedHash) throw new AppError(409, 'COMMITMENT_MISMATCH', 'Commitment has changed');
    await tx.insert(userGameState).values({ userId, gameCode: code, nonce: 0, clientSeed: userId }).onConflictDoNothing();
    const [state] = await tx.select().from(userGameState).where(and(eq(userGameState.userId, userId), eq(userGameState.gameCode, code)));
    const clientSeed = body.clientSeed ?? state.clientSeed;
    const roll = deriveRoll(pending.serverSeed, clientSeed, state.nonce);
    const result = evaluate(code, body.option, roll);
    const priorRounds = await tx.select({ n: count() }).from(gameRounds).where(eq(gameRounds.userId, userId));
    const [round] = await tx.insert(gameRounds).values({ userId, gameCode: code, rulesVersion: module.rulesVersion, option: body.option,
      roll, hit: result.hit, clientSeed, serverSeed: pending.serverSeed, serverSeedHash: pending.serverSeedHash, nonce: state.nonce,
      idempotencyKey: body.idempotencyKey ?? null }).returning();
    await tx.update(userGameState).set({ nonce: state.nonce + 1, clientSeed }).where(and(eq(userGameState.userId, userId), eq(userGameState.gameCode, code)));
    const [next] = await tx.update(gameCommitments).set(freshSeed()).where(eq(gameCommitments.userId, userId)).returning();
    await handleGameRoundCompletedTx(tx as unknown as Db, userId, round.id);
    // V1.1 M5-B07：今日精选首局后置固定 +1 HP / +2 XP（v11.featured 默认关闭；不改既有结算/日限/响应字段）
    await applyFeaturedBonusTx(tx as unknown as Db, userId, code);
    // 首局 = 激活动作（V0.5 增长漏斗的 activation_first）
    if (Number(priorRounds[0]?.n ?? 0) === 0) {
      await trackEvent(tx as unknown as Db, 'activation_first', userId, { gameId: code });
      // 激活后给邀请人发固定激励（开关关闭时直接跳过，不影响首局结果）
      await grantInviteActivationRewardTx(tx as unknown as Db, userId, round.id);
    }
    return { round: roundView(round), nextCommitment: commitmentView(next) };
  });
}
export async function history(
  db: Db,
  page: number,
  pageSize: number,
  game?: GameCode,
  userId?: string,
  cursor?: Cursor,
) {
  const baseFilter = and(
    userId ? eq(gameRounds.userId, userId) : undefined,
    game ? eq(gameRounds.gameCode, game) : undefined,
  );
  const [{ total }] = await db.select({ total: count() }).from(gameRounds).where(baseFilter);
  if (cursor) {
    // 游标模式：按 (created_at, id) 严格小于上一页末行，避免并发插入导致重复/漏行
    const cursorCond = sql`(${gameRounds.createdAt}, ${gameRounds.id}) < (${cursor.createdAt.toISOString()}::timestamptz, ${cursor.id}::uuid)`;
    const filter = baseFilter ? and(baseFilter, cursorCond) : cursorCond;
    const fetched = await db
      .select()
      .from(gameRounds)
      .where(filter)
      .orderBy(desc(gameRounds.createdAt), desc(gameRounds.id))
      .limit(pageSize + 1);
    const hasMore = fetched.length > pageSize;
    const rows = hasMore ? fetched.slice(0, pageSize) : fetched;
    const last = rows[rows.length - 1];
    const nextCursor = hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null;
    return { rows, total, page, pageSize, nextCursor };
  }
  const rows = await db
    .select()
    .from(gameRounds)
    .where(baseFilter)
    .orderBy(desc(gameRounds.createdAt), desc(gameRounds.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  // offset 模式也返回下一页游标（由本页末行编码），客户端可从任意一页切换到稳定游标模式
  const last = rows[rows.length - 1];
  const nextCursor = page * pageSize < total && rows.length === pageSize && last
    ? encodeCursor({ createdAt: last.createdAt, id: last.id })
    : null;
  return { rows, total, page, pageSize, nextCursor };
}
export async function verify(db: Db, userId: string, id: string) {
  const [row] = await db.select().from(gameRounds).where(and(eq(gameRounds.id, id), eq(gameRounds.userId, userId)));
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Round not found');
  const [version] = await db.select().from(gameRuleVersions).where(and(eq(gameRuleVersions.gameCode, row.gameCode), eq(gameRuleVersions.version, row.rulesVersion)));
  const computedRoll = deriveRoll(row.serverSeed, row.clientSeed, row.nonce);
  const hashMatches = commitment(row.serverSeed) === row.serverSeedHash;
  const rollMatches = computedRoll === row.roll;
  const evaluated = evaluate(row.gameCode as GameCode, row.option, computedRoll);
  // 哈希赛车额外复算轨迹冠军，确保 outcome/hit 与确定性排名一致。
  const outcomeMatches = row.gameCode === 'hash-racing'
    ? deriveRacingTrace(row.serverSeed, row.clientSeed, row.nonce).winner === evaluated.outcome
    : true;
  const resultMatches = evaluated.hit === row.hit && outcomeMatches;
  return { round: roundView(row), rules: version.rulesJson, computedRoll, hashMatches, rollMatches, resultMatches, valid: hashMatches && rollMatches && resultMatches };
}
/** 哈希赛车轨迹复算：仅本人 hash-racing 轮次；返回与离线算法完全一致的逐帧轨迹与校验位。 */
export async function racingTrace(db: Db, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(gameRounds)
    .where(and(eq(gameRounds.id, id), eq(gameRounds.userId, userId), eq(gameRounds.gameCode, 'hash-racing')));
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Round not found');
  const computedRoll = deriveRoll(row.serverSeed, row.clientSeed, row.nonce);
  const trace = deriveRacingTrace(row.serverSeed, row.clientSeed, row.nonce);
  const result = evaluate('hash-racing', row.option, computedRoll);
  const hashMatches = commitment(row.serverSeed) === row.serverSeedHash;
  const rollMatches = computedRoll === row.roll;
  const outcomeMatches = result.outcome === trace.winner && trace.ranking[0] === trace.winner && row.hit === result.hit;
  return {
    round: roundView(row),
    trace,
    valid: hashMatches && rollMatches && outcomeMatches,
  };
}

export async function adminModules(db: Db) {
  const stats = await db.select({ code: gameRounds.gameCode, rounds: count(), hits: sql<number>`count(*) filter (where ${gameRounds.hit})::int` }).from(gameRounds).groupBy(gameRounds.gameCode);
  return (await modules(db)).map(m => ({ ...m, rounds: stats.find(s => s.code === m.code)?.rounds ?? 0, hits: stats.find(s => s.code === m.code)?.hits ?? 0 }));
}
