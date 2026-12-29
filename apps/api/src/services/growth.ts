import { and, count, eq, gte } from 'drizzle-orm';
import {
  growthRewards,
  inviteBindings,
  pointAccounts,
  pointLedger,
  users,
  type Db,
  type GrowthRewardRow,
} from '@hash-play/database';
import { computeLevel, getDayStartUtc } from '@hash-play/point-engine';
import { trackEvent } from './events';
import { isFlagOn } from './features';

/** 开关：邀请激活激励。关闭时与验收版行为一致（不发奖、不写 growth_rewards）。 */
export const GROWTH_REWARDS_FLAG = 'v05.growth_rewards';

/**
 * 邀请激活激励常量（固定值，与输赢/命中率无关；只发平台内 HP / XP，不可交易、不可兑现）。
 * 每日/每月上限按 Asia/Phnom_Penh 自然日/自然月计。
 */
export const INVITE_ACTIVATION_REWARD = {
  hp: 5,
  xp: 10,
  dailyLimit: 10,
  monthlyLimit: 50,
  /** 同一邀请人 1 小时内绑定达到该数量 → 后续奖励进待审（不影响绑定与好友关系） */
  hourlyBindingReviewThreshold: 6,
  /** 账本 reason 与幂等键前缀 */
  ledgerReason: 'invite_activation',
} as const;

const PHNOM_PENH_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Asia/Phnom_Penh 自然月起点对应的 UTC 时间 */
export function getMonthStartUtc(date: Date = new Date()): Date {
  const shifted = new Date(date.getTime() + PHNOM_PENH_OFFSET_MS);
  const start = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1);
  return new Date(start - PHNOM_PENH_OFFSET_MS);
}

export type ActivationRewardOutcome =
  | { status: 'disabled' }
  | { status: 'not_applicable' }
  | { status: 'duplicate' }
  | { status: 'denied'; reason: 'DAILY_LIMIT' | 'MONTHLY_LIMIT' }
  | { status: 'pending_review'; rewardId: string }
  | { status: 'granted'; rewardId: string; hp: number; xp: number };

/** 待审的阈值统计（同一邀请人 1 小时内绑定数） */
async function countRecentBindings(tx: Db, inviterId: string, now: Date): Promise<number> {
  const since = new Date(now.getTime() - 60 * 60 * 1000);
  const [row] = await tx
    .select({ n: count() })
    .from(inviteBindings)
    .where(and(eq(inviteBindings.inviterId, inviterId), gte(inviteBindings.createdAt, since)));
  return Number(row?.n ?? 0);
}

async function countGrantedRewards(tx: Db, inviterId: string, since: Date): Promise<number> {
  const [row] = await tx
    .select({ n: count() })
    .from(growthRewards)
    .where(
      and(
        eq(growthRewards.inviterId, inviterId),
        eq(growthRewards.kind, 'invite_activation'),
        eq(growthRewards.status, 'granted'),
        gte(growthRewards.createdAt, since),
      ),
    );
  return Number(row?.n ?? 0);
}

async function writeLedgerTx(
  tx: Db,
  input: { userId: string; currency: 'HP' | 'XP'; delta: number; rewardId: string; inviteeId: string; now: Date },
): Promise<boolean> {
  const idempotencyKey = `gr:${input.inviteeId}:${input.currency}`;
  const inserted = await tx
    .insert(pointLedger)
    .values({
      userId: input.userId,
      currency: input.currency,
      delta: input.delta,
      reason: INVITE_ACTIVATION_REWARD.ledgerReason,
      refType: 'growth_reward',
      refId: input.rewardId,
      idempotencyKey,
      createdAt: input.now,
    })
    .onConflictDoNothing({ target: [pointLedger.userId, pointLedger.idempotencyKey] })
    .returning({ id: pointLedger.id });
  if (inserted.length === 0) return false;

  const [account] = await tx.select().from(pointAccounts).where(eq(pointAccounts.userId, input.userId)).limit(1);
  const hpBalance = account?.hpBalance ?? 0;
  const xp = account?.xp ?? 0;
  if (!account) {
    const initialXp = input.currency === 'XP' ? input.delta : 0;
    await tx.insert(pointAccounts).values({
      userId: input.userId,
      hpBalance: input.currency === 'HP' ? input.delta : 0,
      xp: initialXp,
      level: computeLevel(initialXp).level,
      updatedAt: input.now,
    });
    return true;
  }
  const nextHp = input.currency === 'HP' ? hpBalance + input.delta : hpBalance;
  const nextXp = input.currency === 'XP' ? xp + input.delta : xp;
  await tx
    .update(pointAccounts)
    .set({ hpBalance: Math.max(0, nextHp), xp: Math.max(0, nextXp), level: computeLevel(Math.max(0, nextXp)).level, updatedAt: input.now })
    .where(eq(pointAccounts.userId, input.userId));
  return true;
}

/**
 * 被邀请人完成首局（激活动作）后，在同一个事务内给邀请人发放固定激励。
 * 幂等：growth_rewards 唯一索引 + point_ledger 幂等键双重保证，同一被邀请人只会成功一次。
 * 前提：调用方已持有被邀请人的 users 行锁；本函数会再锁邀请人行后再记账。
 */
export async function grantInviteActivationRewardTx(
  tx: Db,
  inviteeId: string,
  roundId: string,
  now: Date = new Date(),
): Promise<ActivationRewardOutcome> {
  if (!(await isFlagOn(tx, GROWTH_REWARDS_FLAG))) return { status: 'disabled' };

  const [invitee] = await tx.select({ invitedBy: users.invitedBy }).from(users).where(eq(users.id, inviteeId)).limit(1);
  const inviterId = invitee?.invitedBy ?? null;
  if (!inviterId || inviterId === inviteeId) return { status: 'not_applicable' };

  const [existing] = await tx
    .select({ id: growthRewards.id })
    .from(growthRewards)
    .where(and(eq(growthRewards.inviteeId, inviteeId), eq(growthRewards.kind, 'invite_activation')))
    .limit(1);
  if (existing) return { status: 'duplicate' };

  // 账本要求先持有用户行锁：邀请人可能同时被多个新用户激活。
  await tx.select({ id: users.id }).from(users).where(eq(users.id, inviterId)).for('update');

  const dayStart = getDayStartUtc(now);
  const monthStart = getMonthStartUtc(now);
  const [daily, monthly] = await Promise.all([
    countGrantedRewards(tx, inviterId, dayStart),
    countGrantedRewards(tx, inviterId, monthStart),
  ]);

  if (daily >= INVITE_ACTIVATION_REWARD.dailyLimit) {
    await trackEvent(tx, 'reward_denied', inviterId, { reason: 'DAILY_LIMIT' });
    return { status: 'denied', reason: 'DAILY_LIMIT' };
  }
  if (monthly >= INVITE_ACTIVATION_REWARD.monthlyLimit) {
    await trackEvent(tx, 'reward_denied', inviterId, { reason: 'MONTHLY_LIMIT' });
    return { status: 'denied', reason: 'MONTHLY_LIMIT' };
  }

  const recentBindings = await countRecentBindings(tx, inviterId, now);
  const pending = recentBindings >= INVITE_ACTIVATION_REWARD.hourlyBindingReviewThreshold;

  const inserted = await tx
    .insert(growthRewards)
    .values({
      inviterId,
      inviteeId,
      kind: 'invite_activation',
      amountHp: INVITE_ACTIVATION_REWARD.hp,
      amountXp: INVITE_ACTIVATION_REWARD.xp,
      status: pending ? 'pending_review' : 'granted',
      reason: pending ? 'HOURLY_BINDING_REVIEW' : null,
      roundId,
      createdAt: now,
    })
    .onConflictDoNothing({ target: [growthRewards.inviterId, growthRewards.inviteeId, growthRewards.kind] })
    .returning({ id: growthRewards.id });

  if (inserted.length === 0) return { status: 'duplicate' };
  const reward = inserted[0]!;

  if (pending) {
    await trackEvent(tx, 'reward_denied', inviterId, { reason: 'PENDING_REVIEW' });
    return { status: 'pending_review', rewardId: reward.id };
  }

  await writeLedgerTx(tx, {
    userId: inviterId,
    currency: 'HP',
    delta: INVITE_ACTIVATION_REWARD.hp,
    rewardId: reward.id,
    inviteeId,
    now,
  });
  await writeLedgerTx(tx, {
    userId: inviterId,
    currency: 'XP',
    delta: INVITE_ACTIVATION_REWARD.xp,
    rewardId: reward.id,
    inviteeId,
    now,
  });

  await trackEvent(tx, 'reward_granted', inviterId, { amount: INVITE_ACTIVATION_REWARD.hp });
  return {
    status: 'granted',
    rewardId: reward.id,
    hp: INVITE_ACTIVATION_REWARD.hp,
    xp: INVITE_ACTIVATION_REWARD.xp,
  };
}

/**
 * 被邀请人封禁后的冲正：只追加一条 reversal 流水，并扣回邀请人账本里尚未花掉的那部分 HP。
 * XP 只增不减（红线），不做扣减。已冲正过则直接返回。
 */
export async function reverseInviteActivationRewardTx(
  tx: Db,
  inviteeId: string,
  now: Date = new Date(),
): Promise<{ status: 'disabled' | 'not_found' | 'duplicate' | 'reversed'; clawedBackHp?: number }> {
  if (!(await isFlagOn(tx, GROWTH_REWARDS_FLAG))) return { status: 'disabled' };

  const [grant] = await tx
    .select()
    .from(growthRewards)
    .where(and(eq(growthRewards.inviteeId, inviteeId), eq(growthRewards.kind, 'invite_activation')))
    .limit(1);
  if (!grant || grant.status !== 'granted') return { status: 'not_found' };

  const [already] = await tx
    .select({ id: growthRewards.id })
    .from(growthRewards)
    .where(and(eq(growthRewards.inviteeId, inviteeId), eq(growthRewards.kind, 'invite_activation_reversal')))
    .limit(1);
  if (already) return { status: 'duplicate' };

  await tx.select({ id: users.id }).from(users).where(eq(users.id, grant.inviterId)).for('update');
  const [account] = await tx.select().from(pointAccounts).where(eq(pointAccounts.userId, grant.inviterId)).limit(1);
  const balance = account?.hpBalance ?? 0;
  const clawback = Math.min(grant.amountHp, Math.max(0, balance));

  const inserted = await tx
    .insert(growthRewards)
    .values({
      inviterId: grant.inviterId,
      inviteeId,
      kind: 'invite_activation_reversal',
      amountHp: grant.amountHp,
      amountXp: 0,
      status: 'granted',
      reason: 'INVITEE_BANNED',
      roundId: grant.roundId,
      createdAt: now,
    })
    .onConflictDoNothing({ target: [growthRewards.inviterId, growthRewards.inviteeId, growthRewards.kind] })
    .returning({ id: growthRewards.id });
  if (inserted.length === 0) return { status: 'duplicate' };

  if (clawback > 0) {
    await tx.insert(pointLedger).values({
      userId: grant.inviterId,
      currency: 'HP',
      delta: -clawback,
      reason: INVITE_ACTIVATION_REWARD.ledgerReason,
      refType: 'growth_reward_reversal',
      refId: inserted[0]!.id,
      idempotencyKey: `gr:${inviteeId}:reversal:HP`,
      createdAt: now,
    });
    await tx
      .update(pointAccounts)
      .set({ hpBalance: balance - clawback, updatedAt: now })
      .where(eq(pointAccounts.userId, grant.inviterId));
  }
  return { status: 'reversed', clawedBackHp: clawback };
}

export interface GrowthRewardStats {
  granted: number;
  pendingReview: number;
  reversed: number;
  grantedHp: number;
  grantedXp: number;
}

/** 后台/验收用：按邀请人汇总激励真实值（空库返回 0） */
export async function getRewardStats(db: Db, inviterId?: string): Promise<GrowthRewardStats> {
  const query = db.select().from(growthRewards);
  const rows = inviterId ? await query.where(eq(growthRewards.inviterId, inviterId)) : await query;
  const stats: GrowthRewardStats = { granted: 0, pendingReview: 0, reversed: 0, grantedHp: 0, grantedXp: 0 };
  for (const row of rows as GrowthRewardRow[]) {
    if (row.kind === 'invite_activation_reversal') {
      stats.reversed += 1;
      continue;
    }
    if (row.status === 'pending_review') stats.pendingReview += 1;
    if (row.status === 'granted') {
      stats.granted += 1;
      stats.grantedHp += row.amountHp;
      stats.grantedXp += row.amountXp;
    }
  }
  return stats;
}
