// M4-F11 缺陷 5：广告位声明中英双份与启用门禁
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { adPlacements, auditLogs } from '@hash-play/database';
import { authHeader, createTestApp, loginTelegram, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME, type TestContext } from './helpers';

let ctx: TestContext;
let admin: string;
let user: { token: string };

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: object) =>
  ctx.bundle.app.inject({ method, url, payload, headers: token ? authHeader(token) : {} });
const patch = (body: object) => call('PATCH', '/api/admin/ads/placements/home_banner', admin, body);
const current = async () => (await call('GET', '/api/admin/ads/placements/home_banner', admin)).json().placement;
const published = async () => (await call('GET', '/api/ads/placements', user.token)).json().items;
const seed = (values: Partial<typeof adPlacements.$inferInsert>) =>
  ctx.bundle.db.update(adPlacements).set(values).where(eq(adPlacements.code, 'home_banner'));

const zh = '本位置为站内推广。';
const en = 'This is an in-house promotion.';
const both = { disclaimer: zh, disclaimerEn: en };

const rejected = async (body: object, missing: string) => {
  const res = await patch(body);
  expect([res.statusCode, res.json().code], JSON.stringify(body)).toEqual([400, 'AD_DISCLAIMER_REQUIRED']);
  expect(res.json().message).toMatch(new RegExp(`for: ${missing}$`));
};

beforeEach(async () => {
  ctx = await createTestApp();
  admin = (await call('POST', '/api/admin/login', undefined, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD })).json().token;
  user = await loginTelegram(ctx, { id: 782001 });
  await call('POST', '/api/admin/features/v10.ads/approve', admin, {});
  await call('PATCH', '/api/admin/features/v10.ads', admin, { enabled: true });
});
afterEach(async () => { await ctx.close(); });

describe('启用门禁', () => {
  it.each([
    ['两份都缺', {}, 'zh, en'],
    ['只有中文', { disclaimer: zh }, 'en'],
    ['只有英文', { disclaimerEn: en }, 'zh'],
  ])('%s：拒绝启用，不改数据、不记修改审计', async (_name, config, missing) => {
    expect((await patch({ config })).statusCode).toBe(200); // 停用状态下允许存草稿
    const before = await current();
    await rejected({ enabled: true, dailyCap: 5 }, missing);
    await rejected({ enabled: true, dailyCap: 5, config }, missing);
    expect(await current()).toEqual(before);
    expect(await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.ads.placement_updated'))).toHaveLength(1);
    expect(await published()).toEqual([]);
  });

  it('两份齐全可启用：分两步或同一次请求都行', async () => {
    expect((await patch({ config: both })).statusCode).toBe(200);
    expect((await patch({ enabled: true, dailyCap: 2 })).statusCode).toBe(200);
    expect((await patch({ enabled: false })).statusCode).toBe(200);
    expect((await patch({ config: {} })).statusCode).toBe(200);
    expect((await patch({ enabled: true, config: both })).statusCode).toBe(200);
  });

  it('启用中不能用 config 整体替换把任一份声明去掉', async () => {
    await patch({ enabled: true, dailyCap: 2, config: both });
    await rejected({ config: { disclaimer: zh } }, 'en');
    await rejected({ config: { disclaimerEn: en } }, 'zh');
    await rejected({ config: {} }, 'zh, en');
    expect((await current()).config).toEqual(both);
    expect((await patch({ enabled: false, config: { disclaimer: zh } })).statusCode).toBe(200);
  });

  it('旧数据只有中文却已启用：补齐英文前不能改配置，但能停用', async () => {
    await seed({ enabled: true, dailyCap: 2, config: { disclaimer: zh } });
    await rejected({ dailyCap: 3 }, 'en');
    await rejected({ enabled: true }, 'en');
    expect((await patch({ enabled: false })).statusCode).toBe(200);
    await rejected({ enabled: true }, 'en');
  });

  it.each([
    ['链接', 'see https://ads.example'],
    ['超长', 'a'.repeat(201)],
    ['空白', '   '],
  ])('库里直接写入的不合规英文声明（%s）同样挡住启用', async (_name, disclaimerEn) => {
    await seed({ config: { disclaimer: zh, disclaimerEn } });
    await rejected({ enabled: true }, 'en');
  });
});

describe('英文声明校验', () => {
  it.each(['<b>x</b>', 'see https://ads.example', 'bet365.com', 't.me/some_channel', '[here](a.example)', 'a'.repeat(201), '  '])(
    '拒绝 %s',
    async (disclaimerEn) => {
      expect((await patch({ config: { disclaimer: zh, disclaimerEn } })).statusCode).toBe(400);
      expect((await current()).config).toEqual({});
    },
  );

  it('200 字符可存，首尾空白裁掉', async () => {
    expect((await patch({ config: { disclaimerEn: ` ${'a'.repeat(200)} ` } })).statusCode).toBe(200);
    expect((await current()).config).toEqual({ disclaimerEn: 'a'.repeat(200) });
  });
});

describe('公共接口', () => {
  it('两种语言分别下发', async () => {
    await patch({ enabled: true, dailyCap: 2, config: both });
    expect(await published()).toMatchObject([{ code: 'home_banner', disclaimer: zh, disclaimerEn: en }]);
  });

  it('旧配置的 disclaimer 读作中文，英文为 null', async () => {
    await seed({ enabled: true, dailyCap: 2, config: { disclaimer: zh } });
    expect(await published()).toMatchObject([{ disclaimer: zh, disclaimerEn: null }]);
    expect((await current()).config).toEqual({ disclaimer: zh });
  });
});
