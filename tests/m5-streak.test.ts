import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { featureFlags, pointLedger, userStreaks } from '@hash-play/database';
import type { ClaimTaskResponse, StreakStatusResponse } from '@hash-play/shared-types';
import { claimTask } from '../apps/api/src/services/points';
import { getStreakStatus } from '../apps/api/src/services/streak';
import {
  assertErrorShape,
  authHeader,
  createTestApp,
  loginTelegram,
  type AuthedUser,
  type TestContext,
} from './helpers';

const DAY_MS = 24 * 60 * 60 * 1000;
const FORBIDDEN_TEXT = /提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/;

function collectKeys(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, out);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      out.push(key);
      collectKeys(child, out);
    }
  }
  return out;
}

function expectCleanPayload(body: unknown) {
  const keys = new Set(collectKeys(body).map((k) => k.toLowerCase()));
  for (const key of ['bet', 'odds', 'payout', 'stake', 'wager', 'jackpot', 'deposit', 'withdraw', 'transfer', 'telegramid']) {
    expect(keys.has(key), `unexpected key ${key}`).toBe(false);
  }
  expect(JSON.stringify(body)).not.toMatch(FORBIDDEN_TEXT);
}

describe('V1.1 M5-B04 7 日连签（v11.streak）', () => {
  let ctx: TestContext;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let carol: AuthedUser;
  let dave: AuthedUser;
  let erin: AuthedUser;
  let frank: AuthedUser;
  let nextTelegramId = 1520000;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `st${id}`, first_name: `St${id}` };
  };

  const call = (method: 'GET' | 'POST', url: string, token?: string, payload?: object) =>
    ctx.bundle.app.inject({
      method,
      url,
      headers: token ? authHeader(token) : {},
      ...(payload === undefined ? {} : { payload }),
    });

  async function setStreakFlag(enabled: boolean) {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v11.streak'));
  }

  async function streakRow(userId: string) {
    const [row] = await ctx.bundle.db.select().from(userStreaks).where(eq(userStreaks.userId, userId));
    return row;
  }

  async function bonusLedger(userId: string) {
    const rows = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, userId));
    return rows.filter((row) => row.reason === 'streak_bonus');
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await loginTelegram(ctx, newUser());
    bob = await loginTelegram(ctx, newUser());
    carol = await loginTelegram(ctx, newUser());
    dave = await loginTelegram(ctx, newUser());
    erin = await loginTelegram(ctx, newUser());
    frank = await loginTelegram(ctx, newUser());
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('默认关闭：GET /api/streak 403 FEATURE_DISABLED；未登录 401；daily_signin 响应与 V1.0 完全一致且不写 user_streaks', async () => {
    expect((await call('GET', '/api/streak')).statusCode).toBe(401);
    const disabled = await call('GET', '/api/streak', alice.token);
    expect(disabled.statusCode).toBe(403);
    assertErrorShape(disabled.json(), 'FEATURE_DISABLED');

    const claim = await call('POST', '/api/tasks/daily_signin/claim', alice.token);
    expect(claim.statusCode, claim.body).toBe(200);
    const body = claim.json() as ClaimTaskResponse;
    expect(Object.keys(body).sort()).toEqual(['granted', 'points', 'task']);
    expect(body.streak).toBeUndefined();
    expect(body.granted).toEqual({ hp: 2, xp: 10 });
    expect(body.points).toMatchObject({ hp: 2, xp: 10, todayEarned: { hp: 2, xp: 10 } });
    expect(await ctx.bundle.db.select().from(userStreaks)).toEqual([]);
    expect(await bonusLedger(alice.userId)).toEqual([]);

    // 同日重复仍为既有 409 TASK_ALREADY_CLAIMED
    const dup = await call('POST', '/api/tasks/daily_signin/claim', alice.token);
    expect(dup.statusCode).toBe(409);
    assertErrorShape(dup.json(), 'TASK_ALREADY_CLAIMED');
  });

  it('开启后：GET /api/streak 初始状态、API 领取追加 streak 字段（第 1 日无额外奖励）、同日重复 409', async () => {
    await setStreakFlag(true);
    expect((await call('GET', '/api/streak')).statusCode).toBe(401);

    const initial = await call('GET', '/api/streak', bob.token);
    expect(initial.statusCode, initial.body).toBe(200);
    expect(initial.headers['cache-control']).toBe('no-store');
    expect(initial.json()).toEqual({
      currentStreak: 0,
      longestStreak: 0,
      cycleDay: 1,
      claimedToday: false,
      lastClaimDate: null,
      nextBonusDay: 7,
    });
    expectCleanPayload(initial.json());

    // frank 经真实 HTTP 领取第 1 日
    const claim = await call('POST', '/api/tasks/daily_signin/claim', frank.token);
    expect(claim.statusCode, claim.body).toBe(200);
    const body = claim.json() as ClaimTaskResponse;
    expect(body.granted).toEqual({ hp: 2, xp: 10 });
    expect(body.streak).toEqual({
      currentStreak: 1,
      cycleDay: 1,
      bonusGranted: false,
      bonusHp: 0,
      bonusXp: 0,
    });
    expect(body.points).toMatchObject({ hp: 2, xp: 10, todayEarned: { hp: 2, xp: 10 } });
    expectCleanPayload(body);

    const after = await call('GET', '/api/streak', frank.token);
    expect(after.statusCode).toBe(200);
    const status = after.json() as StreakStatusResponse;
    expect(status).toMatchObject({
      currentStreak: 1,
      longestStreak: 1,
      cycleDay: 1,
      claimedToday: true,
      nextBonusDay: 7,
    });
    expect(status.lastClaimDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await bonusLedger(frank.userId)).toEqual([]);

    // 同日重复：409 且不推进连签、不重复发奖
    const dup = await call('POST', '/api/tasks/daily_signin/claim', frank.token);
    expect(dup.statusCode).toBe(409);
    assertErrorShape(dup.json(), 'TASK_ALREADY_CLAIMED');
    expect(await streakRow(frank.userId)).toMatchObject({ currentStreak: 1, longestStreak: 1 });
    expect(await bonusLedger(frank.userId)).toEqual([]);
  });

  it('连续 14 日：每日推进、第 7/14 日额外 +3 HP / +6 XP（幂等键 streak7:<cycle_start_date>:<uid>）、第 8 日进入新循环、奖励上限 ≤6 HP / 12 XP', async () => {
    const day1 = new Date('2026-12-31T20:00:00Z'); // 2027-01-01 03:00 +07
    let totalBonusHp = 0;
    let totalBonusXp = 0;
    for (let i = 0; i < 14; i++) {
      const now = new Date(day1.getTime() + i * DAY_MS);
      const res = await claimTask(ctx.bundle.db, bob.userId, 'daily_signin', now);
      const day = i + 1;
      expect(res.granted).toEqual({ hp: 2, xp: 10 });
      const isBonusDay = day === 7 || day === 14;
      const expectCycleDay = ((day - 1) % 7) + 1;
      expect(res.streak, `day ${day}`).toEqual({
        currentStreak: day,
        cycleDay: expectCycleDay,
        bonusGranted: isBonusDay,
        bonusHp: isBonusDay ? 3 : 0,
        bonusXp: isBonusDay ? 6 : 0,
      });
      if (isBonusDay) {
        totalBonusHp += 3;
        totalBonusXp += 6;
      }
      // points 为账户累计值：14 天基础 2/10 每日 + 第 7、14 日各 +3/+6
      const bonusCycles = (day >= 7 ? 1 : 0) + (day >= 14 ? 1 : 0);
      expect(res.points.hp, `day ${day} hp`).toBe(day * 2 + bonusCycles * 3);
      expect(res.points.xp, `day ${day} xp`).toBe(day * 10 + bonusCycles * 6);
    }

    // 第 7 日与第 14 日额外奖励幂等键（cycle_start_date = 本周期第 1 日，Asia/Phnom_Penh）
    const bonusRows = await bonusLedger(bob.userId);
    expect(bonusRows).toHaveLength(4);
    expect(bonusRows.map((r) => r.idempotencyKey).sort()).toEqual(
      [
        `streak7:2027-01-01:${bob.userId}:HP`,
        `streak7:2027-01-01:${bob.userId}:XP`,
        `streak7:2027-01-08:${bob.userId}:HP`,
        `streak7:2027-01-08:${bob.userId}:XP`,
      ].sort(),
    );
    expect(bonusRows.filter((r) => r.currency === 'HP').map((r) => r.delta)).toEqual([3, 3]);
    expect(bonusRows.filter((r) => r.currency === 'XP').map((r) => r.delta)).toEqual([6, 6]);
    for (const row of bonusRows) {
      expect(row.refType).toBe('streak');
      expect(row.reason).toBe('streak_bonus');
    }
    // 14 日连签额外奖励上限：≤ 6 HP / 12 XP（每 7 天最多 +3 HP / +6 XP）
    expect(totalBonusHp).toBe(6);
    expect(totalBonusXp).toBe(12);
    expect(bonusRows.filter((r) => r.currency === 'HP').reduce((s, r) => s + r.delta, 0)).toBe(6);
    expect(bonusRows.filter((r) => r.currency === 'XP').reduce((s, r) => s + r.delta, 0)).toBe(12);

    // 与 daily_signin 不重复发奖：基础奖励 14 天各 14 条，额外奖励仅 4 条独立键
    const allLedger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, bob.userId));
    const baseRows = allLedger.filter((r) => r.reason === 'daily_signin');
    expect(baseRows).toHaveLength(28);
    expect(baseRows.filter((r) => r.currency === 'HP')).toHaveLength(14);
    expect(baseRows.filter((r) => r.currency === 'XP')).toHaveLength(14);
    expect(allLedger.filter((r) => r.currency === 'HP').reduce((s, r) => s + r.delta, 0)).toBe(34);
    expect(allLedger.filter((r) => r.currency === 'XP').reduce((s, r) => s + r.delta, 0)).toBe(152);

    // 第 14 日状态
    expect(await streakRow(bob.userId)).toMatchObject({
      currentStreak: 14,
      longestStreak: 14,
      lastClaimDate: '2027-01-14',
    });

    // 第 7 日之后同一天重复领取 → 409 且第 7 日额外奖励仍只有 1 次
    const day7 = new Date(day1.getTime() + 6 * DAY_MS);
    await expect(claimTask(ctx.bundle.db, bob.userId, 'daily_signin', new Date(day7.getTime() + 3 * 3600_000))).rejects.toMatchObject({
      code: 'TASK_ALREADY_CLAIMED',
    });
    expect(await bonusLedger(bob.userId)).toHaveLength(4);
  });

  it('断签重置为 1 且 longestStreak 只增不减；GET 只读状态对过期连签显示 0 不写库', async () => {
    const start = new Date('2027-01-31T20:00:00Z'); // 2027-02-01 03:00 +07
    for (let i = 0; i < 3; i++) {
      const res = await claimTask(ctx.bundle.db, carol.userId, 'daily_signin', new Date(start.getTime() + i * DAY_MS));
      expect(res.streak?.currentStreak).toBe(i + 1);
    }
    expect(await streakRow(carol.userId)).toMatchObject({ currentStreak: 3, longestStreak: 3, lastClaimDate: '2027-02-03' });

    // 跳过 2 月 4 日，2 月 5 日领取 → 重置为 1，longest 保留 3
    const day5 = new Date(start.getTime() + 4 * DAY_MS);
    const reset = await claimTask(ctx.bundle.db, carol.userId, 'daily_signin', day5);
    expect(reset.streak).toEqual({ currentStreak: 1, cycleDay: 1, bonusGranted: false, bonusHp: 0, bonusXp: 0 });
    // 累计账户：4 次签到 × (+2 HP / +10 XP)，无额外奖励
    expect(reset.points).toMatchObject({ hp: 8, xp: 40 });
    expect(await streakRow(carol.userId)).toMatchObject({ currentStreak: 1, longestStreak: 3, lastClaimDate: '2027-02-05' });

    const statusAtDay5 = await getStreakStatus(ctx.bundle.db, carol.userId, day5);
    expect(statusAtDay5).toEqual({
      currentStreak: 1,
      longestStreak: 3,
      cycleDay: 1,
      claimedToday: true,
      lastClaimDate: '2027-02-05',
      nextBonusDay: 7,
    });

    // dave：2 月 1 日领取 1 天后，2 月 3 日查看状态（过期连签）→ 只读显示 currentStreak=0，不写库
    const daveDay1 = new Date('2027-01-31T20:00:00Z'); // 2027-02-01 +07
    await claimTask(ctx.bundle.db, dave.userId, 'daily_signin', daveDay1);
    const staleView = await getStreakStatus(ctx.bundle.db, dave.userId, new Date('2027-02-02T20:00:00Z')); // 2027-02-03 +07
    expect(staleView).toEqual({
      currentStreak: 0,
      longestStreak: 1,
      cycleDay: 1,
      claimedToday: false,
      lastClaimDate: '2027-02-01',
      nextBonusDay: 7,
    });
    expect(await streakRow(dave.userId)).toMatchObject({ currentStreak: 1, longestStreak: 1, lastClaimDate: '2027-02-01' });
    // 再次领取（2 月 3 日）→ 重置为 1
    const daveAgain = await claimTask(ctx.bundle.db, dave.userId, 'daily_signin', new Date('2027-02-02T20:00:00Z'));
    expect(daveAgain.streak).toEqual({ currentStreak: 1, cycleDay: 1, bonusGranted: false, bonusHp: 0, bonusXp: 0 });
    expect(await streakRow(dave.userId)).toMatchObject({ currentStreak: 1, longestStreak: 1, lastClaimDate: '2027-02-03' });
  });

  it('Asia/Phnom_Penh 自然日边界：UTC 同日 23:59:59 → 次日 00:00:00（+07）视为连续两日', async () => {
    const e1 = new Date('2027-01-01T16:59:59Z'); // 2027-01-01 23:59:59 +07
    const e2 = new Date('2027-01-01T17:00:00Z'); // 2027-01-02 00:00:00 +07
    const e3 = new Date('2027-01-02T16:59:59Z'); // 2027-01-02 23:59:59 +07（同一 +07 自然日）

    const r1 = await claimTask(ctx.bundle.db, erin.userId, 'daily_signin', e1);
    expect(r1.streak).toMatchObject({ currentStreak: 1, cycleDay: 1, bonusGranted: false });
    expect(await streakRow(erin.userId)).toMatchObject({ lastClaimDate: '2027-01-01' });

    const r2 = await claimTask(ctx.bundle.db, erin.userId, 'daily_signin', e2);
    expect(r2.streak).toMatchObject({ currentStreak: 2, cycleDay: 2, bonusGranted: false });
    expect(await streakRow(erin.userId)).toMatchObject({ currentStreak: 2, lastClaimDate: '2027-01-02' });

    await expect(claimTask(ctx.bundle.db, erin.userId, 'daily_signin', e3)).rejects.toMatchObject({
      code: 'TASK_ALREADY_CLAIMED',
    });
    expect(await streakRow(erin.userId)).toMatchObject({ currentStreak: 2, longestStreak: 2, lastClaimDate: '2027-01-02' });

    // 固定时间查看状态（2027-01-02 23:59:59 +07）：今日已领，第 2 日
    const status = await getStreakStatus(ctx.bundle.db, erin.userId, e3);
    expect(status).toEqual({
      currentStreak: 2,
      longestStreak: 2,
      cycleDay: 2,
      claimedToday: true,
      lastClaimDate: '2027-01-02',
      nextBonusDay: 7,
    });
  });

  it('再次关闭 flag：GET 恢复 403 FEATURE_DISABLED，新用户 daily_signin 响应无 streak 字段且不写 user_streaks', async () => {
    await setStreakFlag(false);
    const disabled = await call('GET', '/api/streak', bob.token);
    expect(disabled.statusCode).toBe(403);
    assertErrorShape(disabled.json(), 'FEATURE_DISABLED');

    const fresh = await loginTelegram(ctx, newUser());
    const freshClaim = await call('POST', '/api/tasks/daily_signin/claim', fresh.token);
    expect(freshClaim.statusCode, freshClaim.body).toBe(200);
    const body = freshClaim.json() as ClaimTaskResponse;
    expect(Object.keys(body).sort()).toEqual(['granted', 'points', 'task']);
    expect(body.streak).toBeUndefined();
    expect(await streakRow(fresh.userId)).toBeUndefined();
    // 既有连签数据保留（关闭 flag 不删数据）
    expect(await streakRow(bob.userId)).toMatchObject({ currentStreak: 14, longestStreak: 14 });
  });
});
