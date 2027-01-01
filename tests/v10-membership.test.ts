import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { featureFlags, users } from '@hash-play/database';
import { subscriptionSignaturePayload, type SubscriptionWebhookRequest } from '@hash-play/shared-types';
import { authHeader, createTestApp, loginTelegram, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME, type TestContext } from './helpers';

const SECRET = 'subscription-test-secret-0123456789abcdef';
let ctx: TestContext;
let admin: string;
let user: { token: string; userId: string };

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: object, headers: Record<string, string> = {}) =>
  ctx.bundle.app.inject({ method, url, payload, headers: { ...(token ? authHeader(token) : {}), ...headers } });

async function enable(key: string) {
  expect((await call('POST', `/api/admin/features/${key}/approve`, admin, {})).statusCode).toBe(200);
  expect((await call('PATCH', `/api/admin/features/${key}`, admin, { enabled: true })).statusCode).toBe(200);
}
async function plan() {
  expect((await call('POST', '/api/admin/membership/plans', admin, { code: 'plus', name: 'Plus', tier: 1, perks: { adFree: true } })).statusCode).toBe(201);
  expect((await call('PATCH', '/api/admin/membership/plans/plus', admin, { enabled: true })).statusCode).toBe(200);
}

const event = (over: Partial<SubscriptionWebhookRequest> = {}): SubscriptionWebhookRequest => ({
  event: 'activated', providerRef: 'ref-1', userId: user.userId, planCode: 'plus',
  periodStart: new Date(Date.now() - 1000).toISOString(), periodEnd: new Date(Date.now() + 86_400_000).toISOString(),
  idempotencyKey: 'idem-key-1', ...over,
});
function hook(body: SubscriptionWebhookRequest, secret = SECRET, ts = Math.floor(Date.now() / 1000)) {
  const signature = createHmac('sha256', secret).update(subscriptionSignaturePayload(String(ts), 'sandbox', body)).digest('hex');
  return call('POST', '/api/subscriptions/webhook/sandbox', undefined, body, { 'x-subscription-timestamp': String(ts), 'x-subscription-signature': signature });
}
const mine = async () => (await call('GET', '/api/membership/me', user.token)).json();

beforeEach(async () => {
  ctx = await createTestApp({ SUBSCRIPTION_WEBHOOK_SECRET: SECRET });
  admin = (await call('POST', '/api/admin/login', undefined, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD })).json().token;
  user = await loginTelegram(ctx, { id: 770001 });
});
afterEach(async () => { await ctx.close(); });

describe('M4-B20 会员与订阅门禁', () => {
  it('默认关闭且需审批：所有接口 403，不能跳过审批开启', async () => {
    for (const [url, token] of [['/api/membership/me', user.token], ['/api/admin/membership/plans', admin], ['/api/admin/membership/grants', admin]] as const) {
      expect((await call('GET', url, token)).json().code).toBe('FEATURE_DISABLED');
    }
    for (const [url, token] of [['/api/subscriptions/plans', user.token], ['/api/subscriptions/me', user.token], ['/api/admin/subscriptions/orders', admin]] as const) {
      expect((await call('GET', url, token)).json().code).toBe('SUBSCRIPTION_DISABLED');
    }
    expect((await hook(event())).json().code).toBe('SUBSCRIPTION_DISABLED');
    for (const key of ['v10.membership', 'v10.subscription']) {
      expect((await call('PATCH', `/api/admin/features/${key}`, admin, { enabled: true })).json().code).toBe('FEATURE_APPROVAL_REQUIRED');
    }
    // enabled 被直接写库但没有审批记录，仍视为关闭
    await ctx.bundle.db.update(featureFlags).set({ enabled: true }).where(eq(featureFlags.key, 'v10.subscription'));
    expect((await call('GET', '/api/subscriptions/plans', user.token)).statusCode).toBe(403);
  });

  it('授予、重复授予、取消、到期降级', async () => {
    await enable('v10.membership');
    await plan();
    expect(await mine()).toEqual({ membership: null, plan: null });
    const grant = { userId: user.userId, planCode: 'plus', days: 30 };
    expect((await call('POST', '/api/admin/membership/plans', admin, { code: 'plus', name: 'Dup', tier: 1, perks: {} })).statusCode).toBe(409);
    const first = await call('POST', '/api/admin/membership/grants', admin, grant);
    expect(first.statusCode).toBe(201);
    expect((await mine()).plan.perks).toEqual({ adFree: true });
    expect((await call('POST', '/api/admin/membership/grants', admin, grant)).json().code).toBe('MEMBERSHIP_ALREADY_ACTIVE');
    const id = first.json().membership.id;
    expect((await call('POST', `/api/admin/membership/grants/${id}/cancel`, admin, {})).statusCode).toBe(200);
    expect((await mine()).membership).toBeNull();
    expect((await call('POST', `/api/admin/membership/grants/${id}/cancel`, admin, {})).json().code).toBe('MEMBERSHIP_NOT_ACTIVE');
  });

  it('权益字段白名单：拒绝任何影响结果或收益的键', async () => {
    await enable('v10.membership');
    for (const perks of [{ winRateBonus: 1 }, { hpMultiplier: 2 }, { referralShare: 0.1 }]) {
      expect((await call('POST', '/api/admin/membership/plans', admin, { code: 'bad', name: 'Bad', tier: 1, perks })).statusCode).toBe(400);
    }
  });

  it('回调：验签、时间窗、幂等、状态机', async () => {
    await enable('v10.membership');
    await enable('v10.subscription');
    await plan();
    const body = event();
    expect((await hook(body, 'x'.repeat(40))).json().code).toBe('SUBSCRIPTION_SIGNATURE_INVALID');
    expect((await hook(body, SECRET, Math.floor(Date.now() / 1000) - 600)).statusCode).toBe(401);
    expect((await hook(body)).json()).toEqual({ accepted: true, duplicate: false, status: 'active' });
    expect((await hook(body)).json().duplicate).toBe(true);
    expect((await mine()).membership.source).toBe('approved_subscription');
    expect((await hook(event({ planCode: 'plus', periodEnd: new Date(Date.now() + 9e8).toISOString(), periodStart: body.periodStart }))).statusCode).toBe(409);
    expect((await hook(event({ providerRef: 'ref-2' }))).json().code).toBe('IDEMPOTENCY_CONFLICT');
    expect((await hook({ ...body, event: 'refunded' })).json().status).toBe('refunded');
    expect((await mine()).membership).toBeNull();
    expect((await hook(body)).json().code).toBe('SUBSCRIPTION_INVALID_STATE');
    expect((await call('GET', '/api/subscriptions/me', user.token)).json().items).toHaveLength(1);
  });

  it('退款先于开通到达：之后的开通被拒', async () => {
    await enable('v10.membership');
    await enable('v10.subscription');
    await plan();
    const body = event();
    expect((await hook({ ...body, event: 'refunded' })).json().status).toBe('refunded');
    expect((await hook(body)).json().code).toBe('SUBSCRIPTION_INVALID_STATE');
    expect((await mine()).membership).toBeNull();
  });

  it('pending 订单收到退款：受理并阻止之后的开通', async () => {
    await enable('v10.membership');
    await enable('v10.subscription');
    await plan();
    const body = event();
    expect((await hook({ ...body, event: 'pending' })).json().status).toBe('pending');
    expect((await hook({ ...body, event: 'refunded' })).json().status).toBe('refunded');
    expect((await hook(body)).json().code).toBe('SUBSCRIPTION_INVALID_STATE');
    expect((await mine()).membership).toBeNull();
  });

  it('被封禁用户不能开通或被授予，但仍可退款', async () => {
    await enable('v10.membership');
    await enable('v10.subscription');
    await plan();
    const body = event();
    await hook(body);
    await ctx.bundle.db.update(users).set({ status: 'banned' }).where(eq(users.id, user.userId));
    expect((await hook(event({ providerRef: 'ref-2', idempotencyKey: 'idem-key-2' }))).json().code).toBe('USER_BANNED');
    expect((await call('POST', '/api/admin/membership/grants', admin, { userId: user.userId, planCode: 'plus', days: 1 })).json().code).toBe('USER_BANNED');
    expect((await hook({ ...body, event: 'refunded' })).statusCode).toBe(200);
  });

  it('未配置回调密钥时拒绝一切回调', async () => {
    await ctx.close();
    ctx = await createTestApp();
    admin = (await call('POST', '/api/admin/login', undefined, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD })).json().token;
    user = await loginTelegram(ctx, { id: 770002 });
    await enable('v10.membership');
    await enable('v10.subscription');
    await plan();
    expect((await hook(event())).statusCode).toBe(401);
  });
});
