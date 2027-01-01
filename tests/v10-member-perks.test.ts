import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { featureFlags } from '@hash-play/database';
import { eq } from 'drizzle-orm';
import { authHeader, createTestApp, loginTelegram, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME, type TestContext } from './helpers';

let ctx: TestContext;
let admin: string;
let user: { token: string; userId: string };

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: object) =>
  ctx.bundle.app.inject({ method, url, payload, headers: token ? authHeader(token) : {} });

async function enable(key: string) {
  await call('POST', `/api/admin/features/${key}/approve`, admin, {});
  expect((await call('PATCH', `/api/admin/features/${key}`, admin, { enabled: true })).statusCode).toBe(200);
}
async function grantPlan(perks: object) {
  expect((await call('POST', '/api/admin/membership/plans', admin, { code: 'plus', name: 'Plus', tier: 1, perks })).statusCode).toBe(201);
  await call('PATCH', '/api/admin/membership/plans/plus', admin, { enabled: true });
  const res = await call('POST', '/api/admin/membership/grants', admin, { userId: user.userId, planCode: 'plus', days: 30 });
  expect(res.statusCode).toBe(201);
  return res.json().membership.id as string;
}
const memberOnly = (code: string, value = true) => call('PATCH', `/api/admin/cosmetics/${code}`, admin, { memberOnly: value });
const cosmetics = async () => (await call('GET', '/api/cosmetics', user.token)).json();
const inCatalog = async (code: string) => (await cosmetics()).catalog.some((item: { code: string }) => item.code === code);
const equip = (code: string) => call('PATCH', '/api/me/cosmetics', user.token, { frame: code });
const ticketPriority = async () => (await call('POST', '/api/support/tickets', user.token, { body: 'hello' })).json().ticket?.priority;

beforeEach(async () => {
  ctx = await createTestApp();
  admin = (await call('POST', '/api/admin/login', undefined, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD })).json().token;
  user = await loginTelegram(ctx, { id: 770101 });
  await enable('v04.cosmetics');
  await enable('v10.membership');
});
afterEach(async () => { await ctx.close(); });

describe('M4-B20 会员权益接线', () => {
  it('专属装饰：非会员看不到也戴不上；会员可戴；取消会员后回退、续期恢复', async () => {
    expect((await memberOnly('frame_gold')).statusCode).toBe(200);
    expect(await inCatalog('frame_gold')).toBe(false);
    expect((await equip('frame_gold')).json().code).toBe('COSMETIC_NOT_OWNED');

    const id = await grantPlan({ exclusiveCosmetics: true });
    expect(await inCatalog('frame_gold')).toBe(true);
    expect((await equip('frame_gold')).json().equipped.frame).toBe('frame_gold');
    expect((await call('GET', '/api/me', user.token)).json().cosmetics.frame).toBe('frame_gold');

    await call('POST', `/api/admin/membership/grants/${id}/cancel`, admin, {});
    expect((await cosmetics()).equipped.frame).toBeNull();
    expect((await call('GET', '/api/me', user.token)).json().cosmetics.frame).toBeNull();

    await call('POST', '/api/admin/membership/grants', admin, { userId: user.userId, planCode: 'plus', days: 1 });
    expect((await cosmetics()).equipped.frame).toBe('frame_gold');

    // 关闭会员总开关：权益立即失效
    await ctx.bundle.db.update(featureFlags).set({ enabled: false }).where(eq(featureFlags.key, 'v10.membership'));
    expect((await cosmetics()).equipped.frame).toBeNull();
  });

  it('单独发放过的专属装饰不依赖会员', async () => {
    await memberOnly('frame_gold');
    await call('POST', `/api/admin/users/${user.userId}/cosmetics`, admin, { cosmeticCode: 'frame_gold' });
    expect((await equip('frame_gold')).json().equipped.frame).toBe('frame_gold');
  });

  it('套餐未声明该权益时不生效', async () => {
    await memberOnly('frame_gold');
    await grantPlan({ adFree: true });
    expect((await equip('frame_gold')).statusCode).toBe(403);
    await enable('v10.support');
    expect(await ticketPriority()).toBe('normal');
  });

  it('客服优先：会员新工单为 high，非会员 normal', async () => {
    await enable('v10.support');
    expect(await ticketPriority()).toBe('normal');
    await grantPlan({ prioritySupport: true });
    expect(await ticketPriority()).toBe('high');
  });

  it('只改启停不影响会员专属标记；空请求体 400', async () => {
    await memberOnly('frame_gold');
    const res = await call('PATCH', '/api/admin/cosmetics/frame_gold', admin, { enabled: false });
    expect(res.json().item).toMatchObject({ enabled: false, memberOnly: true });
    expect((await call('PATCH', '/api/admin/cosmetics/frame_gold', admin, {})).statusCode).toBe(400);
  });
});
