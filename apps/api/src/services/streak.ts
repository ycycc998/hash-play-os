import { eq } from 'drizzle-orm';
import { userStreaks, type Db, type PointAccountRow } from '@hash-play/database';
import { getDailyPeriodKey } from '@hash-play/point-engine';
import {
  STREAK_BONUS,
  STREAK_CYCLE_DAYS,
  type DailySigninStreakInfo,
  type StreakStatusResponse,
} from '@hash-play/shared-types';
import { ensurePointAccountTx, recordLedgerEntryTx } from './points';

/** V1.1 M5-B04：7 日连签（受 v11.streak 门禁；不新增独立领取入口，复用 daily_signin claim） */
export const STREAK_FLAG = 'v11.streak';
export const STREAK_BONUS_REASON = 'streak_bonus';

const DAY_MS = 24 * 60 * 60 * 1000;

/** 对 YYYY-MM-DD 自然日键做纯日历加减（Asia/Phnom_Penh 无夏令时，按 UTC 日历日计算安全） */
export function shiftDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number) as [number, number, number];
  const shifted = new Date(Date.UTC(year, month - 1, day) + days * DAY_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 当前 7 日循环内的位置（1–7）；0/未开始视为下一次签到为循环第 1 日 */
export function cycleDayForStreak(streak: number): number {
  if (streak <= 0) return 1;
  return ((streak - 1) % STREAK_CYCLE_DAYS) + 1;
}

/**
 * 只读连签状态。若上次签到日期既不是今天也不是昨天（Asia/Phnom_Penh 自然日），
 * 视为已断签：当前连签按 0 返回（不写库，下一次签到领取时再重置为 1），longestStreak 保留。
 */
export async function getStreakStatus(db: Db, userId: string, now: Date = new Date()): Promise<StreakStatusResponse> {
  const [row] = await db.select().from(userStreaks).where(eq(userStreaks.userId, userId)).limit(1);
  const todayKey = getDailyPeriodKey(now);
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const lastClaimDate = row?.lastClaimDate ?? null;
  const claimedToday = lastClaimDate === todayKey;
  const alive = lastClaimDate === todayKey || lastClaimDate === yesterdayKey;
  const currentStreak = row && alive ? row.currentStreak : 0;
  return {
    currentStreak,
    longestStreak: row?.longestStreak ?? 0,
    cycleDay: cycleDayForStreak(currentStreak),
    claimedToday,
    lastClaimDate,
    nextBonusDay: STREAK_BONUS.day,
  };
}

export interface StreakAdvanceResult {
  streak: DailySigninStreakInfo;
  account: PointAccountRow;
}

/**
 * 在 daily_signin 领取事务内推进连签（调用方必须已持有 users 行锁）。
 * - 上次为昨天：currentStreak + 1；否则重置为 1；longestStreak 只增不减
 * - 第 7/14/21… 日（newStreak % 7 === 0）额外发放固定 +3 HP / +6 XP
 * - 幂等键 streak7:<cycle_start_date>:<uid>:HP|XP（cycle_start_date 为本周期的第 1 日，UTC+7 自然日）
 */
export async function advanceStreakOnDailySigninTx(
  tx: Db,
  userId: string,
  now: Date = new Date(),
): Promise<StreakAdvanceResult> {
  const todayKey = getDailyPeriodKey(now);
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const [existing] = await tx.select().from(userStreaks).where(eq(userStreaks.userId, userId)).for('update');

  let newStreak: number;
  if (existing && existing.lastClaimDate === todayKey) {
    // 防御：同日重复领取已在任务层 409 拦截；若仍到达此处不重复推进，额外奖励仍由幂等键兜底
    newStreak = Math.max(1, existing.currentStreak);
  } else if (existing && existing.currentStreak > 0 && existing.lastClaimDate === yesterdayKey) {
    newStreak = existing.currentStreak + 1;
  } else {
    newStreak = 1;
  }
  const longestStreak = Math.max(existing?.longestStreak ?? 0, newStreak);

  await tx
    .insert(userStreaks)
    .values({ userId, currentStreak: newStreak, longestStreak, lastClaimDate: todayKey, updatedAt: now })
    .onConflictDoUpdate({
      target: userStreaks.userId,
      set: { currentStreak: newStreak, longestStreak, lastClaimDate: todayKey, updatedAt: now },
    });

  const cycleDay = cycleDayForStreak(newStreak);
  let account = await ensurePointAccountTx(tx, userId);

  if (newStreak % STREAK_CYCLE_DAYS === 0) {
    const cycleStart = shiftDateKey(todayKey, -(STREAK_CYCLE_DAYS - 1));
    const hpRes = await recordLedgerEntryTx(tx, {
      userId,
      currency: 'HP',
      delta: STREAK_BONUS.hp,
      reason: STREAK_BONUS_REASON,
      refType: 'streak',
      refId: cycleStart,
      idempotencyKey: `streak7:${cycleStart}:${userId}:HP`,
      createdAt: now,
    });
    account = hpRes.account;
    const xpRes = await recordLedgerEntryTx(tx, {
      userId,
      currency: 'XP',
      delta: STREAK_BONUS.xp,
      reason: STREAK_BONUS_REASON,
      refType: 'streak',
      refId: cycleStart,
      idempotencyKey: `streak7:${cycleStart}:${userId}:XP`,
      createdAt: now,
    });
    account = xpRes.account;
    return {
      streak: {
        currentStreak: newStreak,
        cycleDay,
        bonusGranted: hpRes.inserted || xpRes.inserted,
        bonusHp: hpRes.inserted ? STREAK_BONUS.hp : 0,
        bonusXp: xpRes.inserted ? STREAK_BONUS.xp : 0,
      },
      account,
    };
  }

  return {
    streak: { currentStreak: newStreak, cycleDay, bonusGranted: false, bonusHp: 0, bonusXp: 0 },
    account,
  };
}
