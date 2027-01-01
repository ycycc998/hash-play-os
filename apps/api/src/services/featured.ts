import { createHash } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { featureFlags, gameModules, pointLedger, type Db } from '@hash-play/database';
import { GAME_CODES } from '@hash-play/game-engine';
import { getDailyPeriodKey } from '@hash-play/point-engine';
import { FEATURED_BONUS, type FeaturedTodayResponse, type PointCurrency } from '@hash-play/shared-types';
import { GAME_FEATURE_FLAGS, isFeatureEnabled, isFlagOn } from './features';
import { recordLedgerEntryTx } from './points';

/**
 * V1.1 M5.2：今日精选（M5-B07），受 v11.featured 门禁（默认关闭）。
 * 确定性轮换：sha256("featured:<date>") 首字节 % 可玩玩法数；
 * 当日首次结算精选玩法额外 +1 HP / +2 XP（幂等键 featured:<date>:<uid>:HP|XP，每日 1 次）。
 * 不改 game-engine、不改既有 game_complete 结算与日限；不改变 play 响应字段语义。
 */
export const FEATURED_FLAG = 'v11.featured';
export const FEATURED_BONUS_REASON = 'featured_bonus';

export function featuredBonusKey(date: string, userId: string, currency: PointCurrency): string {
  return `featured:${date}:${userId}:${currency}`;
}

/** 纯函数：给定可玩玩法列表（有序）与 Asia/Phnom_Penh 日期键，确定性返回今日精选玩法；空列表返回 null */
export function pickFeaturedGameCode(availableCodes: readonly string[], dateKey: string): string | null {
  if (availableCodes.length === 0) return null;
  const digest = createHash('sha256').update(`featured:${dateKey}`).digest();
  const index = digest[0]! % availableCodes.length;
  return availableCodes[index]!;
}

/**
 * 当前可玩玩法（有序：sort_order ASC, code ASC）：
 * 引擎白名单 GAME_CODES 内 + game_modules.enabled = true + 对应玩法 flag（如有）生效。
 * 与大厅 isGamePlayable 口径一致（旧三款只看模块配置；其余玩法需模块与 flag 同时开启）。
 */
export async function listPlayableGameCodes(db: Db): Promise<string[]> {
  const modules = await db
    .select()
    .from(gameModules)
    .orderBy(asc(gameModules.sortOrder), asc(gameModules.code));
  const engineCodes = new Set<string>(GAME_CODES);
  const candidates = modules.filter((m) => m.enabled && engineCodes.has(m.code));
  if (candidates.length === 0) return [];
  const flagKeys = candidates
    .map((m) => GAME_FEATURE_FLAGS[m.code])
    .filter((key): key is string => !!key);
  const flags = flagKeys.length
    ? await db.select().from(featureFlags).where(inArray(featureFlags.key, flagKeys))
    : [];
  const flagOn = new Map<string, boolean>();
  for (const flag of flags) flagOn.set(flag.key, isFeatureEnabled(flag));
  return candidates
    .filter((m) => {
      const key = GAME_FEATURE_FLAGS[m.code];
      return !key || flagOn.get(key) === true;
    })
    .map((m) => m.code);
}

export async function getFeaturedToday(
  db: Db,
  userId: string,
  now: Date = new Date(),
): Promise<FeaturedTodayResponse> {
  const date = getDailyPeriodKey(now);
  const gameCode = pickFeaturedGameCode(await listPlayableGameCodes(db), date);
  let completedToday = false;
  if (gameCode) {
    const [row] = await db
      .select({ id: pointLedger.id })
      .from(pointLedger)
      .where(
        and(
          eq(pointLedger.userId, userId),
          eq(pointLedger.idempotencyKey, featuredBonusKey(date, userId, 'HP')),
        ),
      )
      .limit(1);
    completedToday = !!row;
  }
  return {
    date,
    gameCode,
    bonusHp: FEATURED_BONUS.hp,
    bonusXp: FEATURED_BONUS.xp,
    completedToday,
  };
}

export interface FeaturedBonusResult {
  granted: boolean;
  date: string;
  gameCode: string;
  hp: number;
  xp: number;
}

/**
 * 在游戏已结算轮次事务内（handleGameRoundCompletedTx 之后）调用：
 * 仅当 v11.featured 开启、今日精选玩法 === 本次玩法时，写后置固定 +1 HP / +2 XP。
 * 幂等键 featured:<date>:<uid>:HP|XP + (userId, idempotency_key) 唯一索引保证每日仅 1 次（并发安全）；
 * 不触碰 game_complete 日限、roll/命中/复算逻辑与 play 响应字段。
 */
export async function applyFeaturedBonusTx(
  tx: Db,
  userId: string,
  gameCode: string,
  now: Date = new Date(),
): Promise<FeaturedBonusResult | null> {
  if (!(await isFlagOn(tx, FEATURED_FLAG))) return null;
  const date = getDailyPeriodKey(now);
  const playable = await listPlayableGameCodes(tx);
  const featured = pickFeaturedGameCode(playable, date);
  if (!featured || featured !== gameCode) return null;

  const hp = await recordLedgerEntryTx(tx, {
    userId,
    currency: 'HP',
    delta: FEATURED_BONUS.hp,
    reason: FEATURED_BONUS_REASON,
    refType: 'featured',
    refId: date,
    idempotencyKey: featuredBonusKey(date, userId, 'HP'),
    createdAt: now,
  });
  const xp = await recordLedgerEntryTx(tx, {
    userId,
    currency: 'XP',
    delta: FEATURED_BONUS.xp,
    reason: FEATURED_BONUS_REASON,
    refType: 'featured',
    refId: date,
    idempotencyKey: featuredBonusKey(date, userId, 'XP'),
    createdAt: now,
  });
  return {
    granted: hp.inserted || xp.inserted,
    date,
    gameCode: featured,
    hp: hp.inserted ? FEATURED_BONUS.hp : 0,
    xp: xp.inserted ? FEATURED_BONUS.xp : 0,
  };
}
