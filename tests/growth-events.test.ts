import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { events, featureFlags } from '@hash-play/database';
import { sanitizeEventPayload } from '../apps/api/src/services/events';
import { resetEventRateLimits } from '../apps/api/src/services/events';
import { authHeader, createTestApp, loginTelegram, type AuthedUser, type TestContext } from './helpers';

const FLAG = 'v05.growth_attribution';

describe('V0.5 增长埋点（G03）', () => {
  let ctx: TestContext;
  let inviter: AuthedUser;
  let nextTelegramId = 331000;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `e${id}`, first_name: 'Guest' };
  };

  async function setFlag(enabled: boolean): Promise<void> {
    await ctx.bundle.db.update(featureFlags).set({ enabled, updatedAt: new Date() }).where(eq(featureFlags.key, FLAG));
  }

  async function eventsFor(userId: string) {
    return ctx.bundle.db.select().from(events).where(eq(events.userId, userId));
  }

  const call = (method: string, url: string, token: string, payload?: unknown) =>
    ctx.bundle.app.inject({ method: method as 'GET', url, headers: authHeader(token), ...(payload === undefined ? {} : { payload }) });

  beforeAll(async () => {
    ctx = await createTestApp();
    inviter = await loginTelegram(ctx, { id: 330001, username: 'evinviter', first_name: 'EvInviter' });
    resetEventRateLimits();
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('开关关闭：登录不写任何埋点，POST /api/events 返回 403 FEATURE_DISABLED', async () => {
    await setFlag(false);
    const u = await loginTelegram(ctx, newUser());
    expect(await eventsFor(u.userId)).toHaveLength(0);
    const res = await call('POST', '/api/events', u.token, { name: 'share_open', payload: { shareType: 'invite' } });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('FEATURE_DISABLED');
  });

  it('开关打开：注册登录写 auth_success（isNew）', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser());
    const rows = await eventsFor(u.userId);
    const auth = rows.find((r) => r.name === 'auth_success');
    expect(auth).toBeTruthy();
    expect(auth?.payload).toEqual({ isNew: true });
    // 埋点不含任何身份字段
    expect(JSON.stringify(auth?.payload)).not.toContain(String(u.userId));
  });

  it('开关打开：绑定成功写 invite_bound，带 shareChannel', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser(), { ref: `${inviter.inviteCode}--group` });
    expect(u.body.inviteBinding.status).toBe('bound');
    const bound = (await eventsFor(u.userId)).find((r) => r.name === 'invite_bound');
    expect(bound?.payload).toEqual({ channel: 'telegram', shareChannel: 'group' });
  });

  it('开关打开：首局只写一次 activation_first，第二局不再写', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser());
    const commitment = await call('GET', '/api/games/commitment', u.token);
    expect(commitment.statusCode).toBe(200);

    const first = await call('POST', '/api/games/parity/play', u.token, { option: 'even', idempotencyKey: 'first' });
    expect(first.statusCode).toBe(200);
    const second = await call('POST', '/api/games/parity/play', u.token, { option: 'odd', idempotencyKey: 'second' });
    expect(second.statusCode).toBe(200);

    const activations = (await eventsFor(u.userId)).filter((r) => r.name === 'activation_first');
    expect(activations).toHaveLength(1);
    expect(activations[0]?.payload).toEqual({ gameId: 'parity' });
  });

  it('POST /api/events：接受白名单事件（202），落库到 events', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser());
    const res = await call('POST', '/api/events', u.token, {
      name: 'share_click',
      payload: { shareType: 'result', channel: 'dm' },
    });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ accepted: true });
    const row = (await eventsFor(u.userId)).find((r) => r.name === 'share_click');
    expect(row?.payload).toEqual({ shareType: 'result', channel: 'dm' });
  });

  it('POST /api/events：多余字段 / 未知事件名 / 带身份字段一律 400', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser());
    const extra = await call('POST', '/api/events', u.token, { name: 'share_open', payload: { shareType: 'invite', telegramId: 1 } });
    expect(extra.statusCode).toBe(400);
    const unknown = await call('POST', '/api/events', u.token, { name: 'reward_granted', payload: {} });
    expect(unknown.statusCode).toBe(400);
    const badChannel = await call('POST', '/api/events', u.token, { name: 'share_open', payload: { channel: 'wechat' } });
    expect(badChannel.statusCode).toBe(400);
    expect((await eventsFor(u.userId)).filter((r) => r.name === 'share_open')).toHaveLength(0);
  });

  it('POST /api/events：未登录 401', async () => {
    const res = await ctx.bundle.app.inject({ method: 'POST', url: '/api/events', payload: { name: 'share_open' } });
    expect(res.statusCode).toBe(401);
  });

  it('POST /api/events：每用户每分钟超过 60 条返回 429 RATE_LIMITED', async () => {
    await setFlag(true);
    resetEventRateLimits();
    const u = await loginTelegram(ctx, newUser());
    let last = 0;
    for (let i = 0; i < 61; i++) {
      const res = await call('POST', '/api/events', u.token, { name: 'landing_view', payload: { hasRef: false } });
      last = res.statusCode;
      if (i < 60) expect(res.statusCode).toBe(202);
    }
    expect(last).toBe(429);
    const limited = await call('POST', '/api/events', u.token, { name: 'landing_view', payload: { hasRef: false } });
    expect(limited.json().code).toBe('RATE_LIMITED');
    resetEventRateLimits();
  });

  it('sanitizeEventPayload：丢掉非白名单键与疑似身份字段，截断过长字符串', () => {
    const clean = sanitizeEventPayload({
      shareType: 'invite',
      telegramId: 123,
      username: 'someone',
      token: 'abc',
      channel: 'group',
      nested: { a: 1 },
      long: 'x'.repeat(200),
      gameId: 'g'.repeat(200),
    });
    expect(clean).toEqual({ shareType: 'invite', channel: 'group', gameId: 'g'.repeat(64) });
    expect(sanitizeEventPayload(null)).toEqual({});
    expect(sanitizeEventPayload('text')).toEqual({});
  });

  it('埋点表与 invite_bindings 的 share_channel 保持一致（同一次绑定）', async () => {
    await setFlag(true);
    const u = await loginTelegram(ctx, newUser(), { ref: `${inviter.inviteCode}--story` });
    const bound = await ctx.bundle.db
      .select()
      .from(events)
      .where(and(eq(events.userId, u.userId), eq(events.name, 'invite_bound')));
    expect(bound).toHaveLength(1);
    expect((bound[0]?.payload as Record<string, unknown>).shareChannel).toBe('story');
  });
});
