import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admins, events, featureFlags, inviteBindings } from '@hash-play/database';
import { resolveFunnelRange } from '../apps/api/src/services/growth-funnel';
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

const FLAGS = ['v05.growth_attribution', 'v05.growth_rewards', 'v05.growth_funnel'];

describe('V0.5 增长漏斗（G06）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let nextTelegramId = 350000;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `f${id}`, first_name: 'Guest' };
  };

  async function setFlags(enabled: boolean): Promise<void> {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(inArray(featureFlags.key, FLAGS));
  }

  const call = (method: 'GET' | 'POST', url: string, token: string, payload?: object) =>
    ctx.bundle.app.inject({ method, url, headers: authHeader(token), ...(payload === undefined ? {} : { payload }) });

  /** 被邀请人带渠道绑定并在激活后完成首局 */
  async function activateVia(inviter: AuthedUser, channel: string): Promise<AuthedUser> {
    const u = await loginTelegram(ctx, newUser(), { ref: `${inviter.inviteCode}--${channel}` });
    expect(u.body.inviteBinding.status).toBe('bound');
    await call('GET', '/api/games/commitment', u.token);
    const play = await call('POST', '/api/games/parity/play', u.token, { option: 'even' });
    expect(play.statusCode).toBe(200);
    return u;
  }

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

  it('开关关闭：接口 403 FEATURE_DISABLED（只读接口也受开关控制）', async () => {
    await setFlags(false);
    const res = await call('GET', '/api/admin/analytics/funnel', adminToken);
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('FEATURE_DISABLED');
  });

  it('未登录 / 普通用户访问 → 401', async () => {
    await setFlags(true);
    const anon = await ctx.bundle.app.inject({ method: 'GET', url: '/api/admin/analytics/funnel' });
    expect(anon.statusCode).toBe(401);
    const user = await loginTelegram(ctx, newUser());
    const res = await call('GET', '/api/admin/analytics/funnel', user.token);
    expect(res.statusCode).toBe(401);
  });

  it('空库返回 0 / 空渠道行，不造数据', async () => {
    await setFlags(true);
    const res = await call('GET', '/api/admin/analytics/funnel?from=2026-01-01&to=2026-01-02', adminToken);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.windows.every((w: { count: number }) => w.count === 0)).toBe(true);
    expect(body.byChannel.every((c: { signups: number; activations: number }) => c.signups === 0 && c.activations === 0)).toBe(true);
    expect(body.rewards).toEqual({ granted: 0, pendingReview: 0, reversed: 0, denied: 0 });
  });

  it('范围校验：超过 90 天 / 非法格式 / from > to → 400 VALIDATION_ERROR', async () => {
    await setFlags(true);
    const tooLong = await call('GET', '/api/admin/analytics/funnel?from=2026-01-01&to=2026-06-01', adminToken);
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.json().code).toBe('VALIDATION_ERROR');

    const badFormat = await call('GET', '/api/admin/analytics/funnel?from=2026/01/01', adminToken);
    expect(badFormat.statusCode).toBe(400);

    const reversed = await call('GET', '/api/admin/analytics/funnel?from=2026-01-05&to=2026-01-01', adminToken);
    expect(reversed.statusCode).toBe(400);
  });

  it('resolveFunnelRange：默认最近 7 天（含今天），两端包含按 UTC+7 自然日换算', () => {
    const now = new Date('2026-12-29T03:00:00.000Z'); // 本地 10:00
    const def = resolveFunnelRange(undefined, undefined, now);
    expect(def).toMatchObject({ from: '2026-12-23', to: '2026-12-29', days: 7 });
    expect(def.startUtc.toISOString()).toBe('2026-12-22T17:00:00.000Z');
    expect(def.endUtc.toISOString()).toBe('2026-12-29T17:00:00.000Z');

    const single = resolveFunnelRange('2026-12-29', '2026-12-29', now);
    expect(single.days).toBe(1);
    expect(single.endUtc.getTime() - single.startUtc.getTime()).toBe(24 * 60 * 60 * 1000);
  });

  it('真实计数：按渠道的绑定/激活 + 漏斗窗口 + 激励四态，与库内 SQL 对账一致', async () => {
    await setFlags(true);
    const inviter = await loginTelegram(ctx, newUser());

    // group 渠道 2 人（都激活），dm 渠道 1 人（登录但未玩）
    await activateVia(inviter, 'group');
    await activateVia(inviter, 'group');
    await loginTelegram(ctx, newUser(), { ref: `${inviter.inviteCode}--dm` });

    // 前端上报：landing_view（group 两次）+ share_click
    const inviter2 = await loginTelegram(ctx, newUser());
    for (let i = 0; i < 2; i++) {
      const r = await call('POST', '/api/events', inviter2.token, { name: 'landing_view', payload: { channel: 'group', hasRef: true } });
      expect(r.statusCode).toBe(202);
    }
    expect((await call('POST', '/api/events', inviter2.token, { name: 'share_click', payload: { shareType: 'invite', channel: 'dm' } })).statusCode).toBe(202);

    const res = await call('GET', '/api/admin/analytics/funnel', adminToken);
    expect(res.statusCode).toBe(200);
    const body = res.json();

    const group = body.byChannel.find((c: { shareChannel: string }) => c.shareChannel === 'group');
    const dm = body.byChannel.find((c: { shareChannel: string }) => c.shareChannel === 'dm');
    expect(group).toMatchObject({ signups: 2, activations: 2, opens: 2, activationRate: 100 });
    expect(dm).toMatchObject({ signups: 1, activations: 0, activationRate: 0 });

    // 漏斗窗口与 events 表直接聚合一致
    const windowRows = await ctx.bundle.db
      .select({ name: events.name, n: sql<number>`count(*)::int` })
      .from(events)
      .groupBy(events.name);
    const expected = new Map(windowRows.map((r) => [r.name, Number(r.n)]));
    for (const w of body.windows) {
      expect(w.count).toBe(expected.get(w.name) ?? 0);
    }
    expect(body.windows.find((w: { name: string }) => w.name === 'invite_bound').count).toBeGreaterThanOrEqual(3);
    expect(body.windows.find((w: { name: string }) => w.name === 'activation_first').count).toBe(2);

    // 按渠道绑定数对账事实表
    const bindingRows = await ctx.bundle.db
      .select({ shareChannel: inviteBindings.shareChannel, n: sql<number>`count(*)::int` })
      .from(inviteBindings)
      .where(eq(inviteBindings.inviterId, inviter.userId))
      .groupBy(inviteBindings.shareChannel);
    for (const row of bindingRows) {
      const match = body.byChannel.find((c: { shareChannel: string }) => c.shareChannel === (row.shareChannel ?? 'other'));
      expect(match?.signups ?? 0).toBeGreaterThanOrEqual(Number(row.n));
    }

    // 激励：3 次绑定在 1 小时内 → 只有前 5 次会 granted，此处 2 个激活都是 granted
    expect(body.rewards.granted).toBeGreaterThanOrEqual(2);
    expect(body.rewards.pendingReview).toBeGreaterThanOrEqual(0);
  });

  it('时间窗过滤：过去日期查不到今天的事件', async () => {
    await setFlags(true);
    const res = await call('GET', '/api/admin/analytics/funnel?from=2025-01-01&to=2025-01-07', adminToken);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.days).toBe(7);
    expect(body.windows.every((w: { count: number }) => w.count === 0)).toBe(true);
  });

  it('viewer 只读可访问；该资源没有写方法', async () => {
    await setFlags(true);
    const [root] = await ctx.bundle.db.select().from(admins);
    await ctx.bundle.db
      .insert(admins)
      .values({ username: 'growth_viewer', role: 'viewer', passwordHash: root!.passwordHash })
      .onConflictDoNothing();
    const login = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { username: 'growth_viewer', password: TEST_ADMIN_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    const viewerToken = login.json().token as string;

    const res = await call('GET', '/api/admin/analytics/funnel', viewerToken);
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json().windows)).toBe(true);

    const patch = await ctx.bundle.app.inject({
      method: 'PATCH',
      url: '/api/admin/analytics/funnel',
      headers: authHeader(viewerToken),
      payload: {},
    });
    expect([400, 404, 405]).toContain(patch.statusCode);
  });
});
