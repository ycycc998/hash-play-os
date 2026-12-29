import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { events, featureFlags, growthRewards, inviteBindings, users } from '@hash-play/database';
import { getDayStartUtc } from '@hash-play/point-engine';
import {
  INVITE_ACTIVATION_REWARD,
  getMonthStartUtc,
  grantInviteActivationRewardTx,
} from '../apps/api/src/services/growth';
import { resetEventRateLimits } from '../apps/api/src/services/events';
import {
  TEST_ADMIN_PASSWORD,
  TEST_ADMIN_USERNAME,
  authHeader,
  createTestApp,
  loginTelegram,
  type AuthedUser,
  type TestContext,
} from './helpers';

const FLAG = 'v05.growth_rewards';

describe('V0.5 邀请激活激励（G04）', () => {
  let ctx: TestContext;
  let nextTelegramId = 340000;
  let adminToken: string;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `r${id}`, first_name: 'Guest' };
  };

  /** rewards 依赖 attribution（埋点开关）；测试里一起开/关 */
  async function setFlag(enabled: boolean): Promise<void> {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(inArray(featureFlags.key, [FLAG, 'v05.growth_attribution']));
  }

  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, token: string, payload?: object) =>
    ctx.bundle.app.inject({ method, url, headers: authHeader(token), ...(payload === undefined ? {} : { payload }) });

  /** 新邀请人（独立 per 用例，避免互相影响上限与待审阈值） */
  async function newInviter(): Promise<AuthedUser> {
    return loginTelegram(ctx, newUser());
  }

  /** 被邀请人：带 ref 登录并完成首局（= 激活） */
  async function invitedActivates(inviter: AuthedUser): Promise<AuthedUser> {
    const u = await loginTelegram(ctx, newUser(), { ref: inviter.inviteCode });
    expect(u.body.inviteBinding.status).toBe('bound');
    const commitment = await call('GET', '/api/games/commitment', u.token);
    expect(commitment.statusCode).toBe(200);
    const play = await call('POST', '/api/games/parity/play', u.token, { option: 'even' });
    expect(play.statusCode).toBe(200);
    return u;
  }

  const rewardsOf = (inviterId: string) =>
    ctx.bundle.db.select().from(growthRewards).where(eq(growthRewards.inviterId, inviterId));

  const pointsOf = async (token: string) => {
    const res = await call('GET', '/api/points/me', token);
    expect(res.statusCode).toBe(200);
    return res.json() as { hp: number; xp: number };
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    resetEventRateLimits();
    const login = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    adminToken = login.json().token;
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('迁移种下开关且默认关闭', async () => {
    const [flag] = await ctx.bundle.db.select().from(featureFlags).where(eq(featureFlags.key, FLAG));
    expect(flag).toBeTruthy();
    expect(flag.enabled).toBe(false);
  });

  it('开关关闭：被邀请人完成首局，邀请人不获得任何激励、不写 growth_rewards', async () => {
    await setFlag(false);
    const inviter = await newInviter();
    const before = await pointsOf(inviter.token);
    await invitedActivates(inviter);
    expect(await rewardsOf(inviter.userId)).toHaveLength(0);
    const after = await pointsOf(inviter.token);
    expect(after).toEqual(before);
  });

  it('开关打开：被邀请人首局 → 邀请人得固定 HP/XP，写 growth_rewards 与两条账本', async () => {
    await setFlag(true);
    const inviter = await newInviter();
    const before = await pointsOf(inviter.token);
    const invitee = await invitedActivates(inviter);

    const rows = await rewardsOf(inviter.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      inviteeId: invitee.userId,
      kind: 'invite_activation',
      status: 'granted',
      amountHp: INVITE_ACTIVATION_REWARD.hp,
      amountXp: INVITE_ACTIVATION_REWARD.xp,
      reason: null,
    });
    expect(rows[0]?.roundId).toBeTruthy();

    const after = await pointsOf(inviter.token);
    // 邀请人自己只登过录，没有玩过；激励是唯一加分来源
    expect(after.hp).toBe(before.hp + INVITE_ACTIVATION_REWARD.hp);
    expect(after.xp).toBe(before.xp + INVITE_ACTIVATION_REWARD.xp);

    const ledger = await call('GET', '/api/points/history', inviter.token);
    expect(ledger.statusCode).toBe(200);
    const items = ledger.json().items as Array<{ reason: string; currency: string; delta: number }>;
    expect(items.filter((i) => i.reason === INVITE_ACTIVATION_REWARD.ledgerReason)).toHaveLength(2);

    // 埋点：奖励发放事件写给邀请人
    const granted = (await ctx.bundle.db
      .select()
      .from(events)
      .where(and(eq(events.userId, inviter.userId), eq(events.name, 'reward_granted'))));
    expect(granted).toHaveLength(1);
  });

  it('同一被邀请人再玩第二局不会重复发奖（幂等）', async () => {
    await setFlag(true);
    const inviter = await newInviter();
    const invitee = await invitedActivates(inviter);
    const after1 = await pointsOf(inviter.token);

    const again = await call('POST', '/api/games/parity/play', invitee.token, { option: 'odd' });
    expect(again.statusCode).toBe(200);

    expect(await rewardsOf(inviter.userId)).toHaveLength(1);
    expect(await pointsOf(inviter.token)).toEqual(after1);
  });

  it('没有邀请人的用户完成首局不产生任何激励', async () => {
    await setFlag(true);
    const solo = await loginTelegram(ctx, newUser());
    await call('GET', '/api/games/commitment', solo.token);
    const play = await call('POST', '/api/games/parity/play', solo.token, { option: 'even' });
    expect(play.statusCode).toBe(200);
    expect(await ctx.bundle.db.select().from(growthRewards).where(eq(growthRewards.inviteeId, solo.userId))).toHaveLength(0);
  });

  it('同一邀请人 1 小时内绑定满 6 个新号：第 6 个的激励进 pending_review，不发账本', async () => {
    await setFlag(true);
    const inviter = await newInviter();
    const statuses: string[] = [];
    for (let i = 0; i < INVITE_ACTIVATION_REWARD.hourlyBindingReviewThreshold; i++) {
      await invitedActivates(inviter);
      const rows = await rewardsOf(inviter.userId);
      statuses.push(rows[rows.length - 1]!.status);
    }
    expect(statuses).toEqual([...Array(5).fill('granted'), 'pending_review']);

    const rows = await rewardsOf(inviter.userId);
    expect(rows.filter((r) => r.status === 'granted')).toHaveLength(5);
    const pending = rows.filter((r) => r.status === 'pending_review');
    expect(pending).toHaveLength(1);
    expect(pending[0]?.reason).toBe('HOURLY_BINDING_REVIEW');

    // 只发了 5 份激励
    const points = await pointsOf(inviter.token);
    expect(points.hp).toBe(5 * INVITE_ACTIVATION_REWARD.hp);
    expect(points.xp).toBe(5 * INVITE_ACTIVATION_REWARD.xp);

    // 绑定关系不受影响（6 个好友都在）
    const bindings = await ctx.bundle.db.select().from(inviteBindings).where(eq(inviteBindings.inviterId, inviter.userId));
    expect(bindings).toHaveLength(6);
  });

  it('每日上限 10 人：今天已发满 10 份后，第 11 个不发奖，写 reward_denied(DAILY_LIMIT) 事件', async () => {
    await setFlag(true);
    const inviter = await newInviter();
    const now = new Date();

    // 今天已经发满 10 份（直接落库事实，避免依赖测试运行的钟点）
    const filler: Array<{ telegramId: number; firstName: string; inviteCode: string }> = [];
    for (let i = 0; i < INVITE_ACTIVATION_REWARD.dailyLimit; i++) {
      const id = nextTelegramId++;
      filler.push({ telegramId: id, firstName: 'Filler', inviteCode: `DF${String(i).padStart(6, '0')}` });
    }
    const insertedUsers = await ctx.bundle.db.insert(users).values(filler).returning({ id: users.id });
    await ctx.bundle.db.insert(growthRewards).values(
      insertedUsers.map((u) => ({
        inviterId: inviter.userId,
        inviteeId: u.id,
        kind: 'invite_activation',
        amountHp: INVITE_ACTIVATION_REWARD.hp,
        amountXp: INVITE_ACTIVATION_REWARD.xp,
        status: 'granted',
        reason: null,
        roundId: null,
        createdAt: now,
      })),
    );

    const invitee = await loginTelegram(ctx, newUser(), { ref: inviter.inviteCode });
    expect(invitee.body.inviteBinding.status).toBe('bound');
    const outcome = await ctx.bundle.db.transaction((tx) =>
      grantInviteActivationRewardTx(tx as never, invitee.userId, '00000000-0000-0000-0000-000000000000', now),
    );
    expect(outcome).toEqual({ status: 'denied', reason: 'DAILY_LIMIT' });

    // 没有为第 11 个写新行
    const rows = await rewardsOf(inviter.userId);
    expect(rows).toHaveLength(INVITE_ACTIVATION_REWARD.dailyLimit);
    expect(rows.some((r) => r.inviteeId === invitee.userId)).toBe(false);

    const denied = await ctx.bundle.db
      .select()
      .from(events)
      .where(and(eq(events.userId, inviter.userId), eq(events.name, 'reward_denied')));
    expect(denied).toHaveLength(1);
    expect(denied[0]?.payload).toEqual({ reason: 'DAILY_LIMIT' });
  });

  it('每月上限 50 人：月度已满时不发奖，写 reward_denied(MONTHLY_LIMIT) 事件', async () => {
    await setFlag(true);
    const now = new Date();
    const monthStart = getMonthStartUtc(now);
    const dayStart = getDayStartUtc(now);
    // 只有「本月已开始且本月起点早于今天」时才能构造「本月初已发满、今天还没发」的场景
    if (monthStart.getTime() >= dayStart.getTime()) return;

    const inviter = await newInviter();
    const filler: Array<{ telegramId: number; firstName: string; inviteCode: string }> = [];
    for (let i = 0; i < INVITE_ACTIVATION_REWARD.monthlyLimit; i++) {
      const id = nextTelegramId++;
      filler.push({ telegramId: id, firstName: 'Filler', inviteCode: `MF${String(i).padStart(6, '0')}` });
    }
    const insertedUsers = await ctx.bundle.db.insert(users).values(filler).returning({ id: users.id });
    await ctx.bundle.db.insert(growthRewards).values(
      insertedUsers.map((u) => ({
        inviterId: inviter.userId,
        inviteeId: u.id,
        kind: 'invite_activation',
        amountHp: INVITE_ACTIVATION_REWARD.hp,
        amountXp: INVITE_ACTIVATION_REWARD.xp,
        status: 'granted',
        reason: null,
        roundId: null,
        // 本月初：计入本月、不计入今天
        createdAt: monthStart,
      })),
    );

    const invitee = await loginTelegram(ctx, newUser(), { ref: inviter.inviteCode });
    const outcome = await ctx.bundle.db.transaction((tx) =>
      grantInviteActivationRewardTx(tx as never, invitee.userId, '00000000-0000-0000-0000-000000000000', now),
    );
    expect(outcome).toEqual({ status: 'denied', reason: 'MONTHLY_LIMIT' });

    const denied = await ctx.bundle.db
      .select()
      .from(events)
      .where(and(eq(events.userId, inviter.userId), eq(events.name, 'reward_denied')));
    expect(denied).toHaveLength(1);
    expect(denied[0]?.payload).toEqual({ reason: 'MONTHLY_LIMIT' });
  });

  it('被邀请人封禁：只追加 reversal 流水并扣回 HP，XP 不变；重复封禁不重复冲正', async () => {
    await setFlag(true);
    const inviter = await newInviter();
    const invitee = await invitedActivates(inviter);
    const rewarded = await pointsOf(inviter.token);
    expect(rewarded.hp).toBe(INVITE_ACTIVATION_REWARD.hp);

    const ban = await call('PATCH', `/api/admin/users/${invitee.userId}/status`, adminToken, {
      status: 'banned',
      reason: 'growth test',
    });
    expect(ban.statusCode).toBe(200);

    const rows = await rewardsOf(inviter.userId);
    const reversals = rows.filter((r) => r.kind === 'invite_activation_reversal');
    expect(reversals).toHaveLength(1);
    expect(reversals[0]).toMatchObject({ amountHp: INVITE_ACTIVATION_REWARD.hp, amountXp: 0, reason: 'INVITEE_BANNED' });

    const afterBan = await pointsOf(inviter.token);
    expect(afterBan.hp).toBe(rewarded.hp - INVITE_ACTIVATION_REWARD.hp);
    expect(afterBan.xp).toBe(rewarded.xp);

    const ledger = await call('GET', '/api/points/history', inviter.token);
    const clawback = (ledger.json().items as Array<{ delta: number; reason: string }>).filter(
      (i) => i.reason === INVITE_ACTIVATION_REWARD.ledgerReason && i.delta < 0,
    );
    expect(clawback).toHaveLength(1);
    expect(clawback[0]?.delta).toBe(-INVITE_ACTIVATION_REWARD.hp);

    // 解封再封禁：不会再冲正第二次
    await call('PATCH', `/api/admin/users/${invitee.userId}/status`, adminToken, { status: 'active' });
    await call('PATCH', `/api/admin/users/${invitee.userId}/status`, adminToken, { status: 'banned' });
    expect((await rewardsOf(inviter.userId)).filter((r) => r.kind === 'invite_activation_reversal')).toHaveLength(1);
  });

  it('growth_rewards 只追加：直接 UPDATE / DELETE 被数据库触发器拒绝', async () => {
    const inviter = await newInviter();
    await invitedActivates(inviter);
    const [row] = await rewardsOf(inviter.userId);
    expect(row).toBeTruthy();

    const dbErrorText = async (promise: Promise<unknown>): Promise<string> => {
      try {
        await promise;
      } catch (error) {
        const e = error as { message?: string; cause?: { message?: string; cause?: { message?: string } } };
        return [e?.message, e?.cause?.message, e?.cause?.cause?.message].filter(Boolean).join(' | ');
      }
      return '';
    };

    const updateText = await dbErrorText(
      ctx.bundle.db.execute(sql`update growth_rewards set status = 'pending_review' where id = ${row!.id}::uuid`),
    );
    expect(updateText).toMatch(/immutable/);
    const deleteText = await dbErrorText(
      ctx.bundle.db.execute(sql`delete from growth_rewards where id = ${row!.id}::uuid`),
    );
    expect(deleteText).toMatch(/immutable/);

    // 行还在，状态没变
    const [still] = await rewardsOf(inviter.userId);
    expect(still?.status).toBe('granted');
  });
});
