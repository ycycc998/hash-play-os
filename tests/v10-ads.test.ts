import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { adEvents, adPlacements, admins, auditLogs, featureFlags, userMemberships } from '@hash-play/database';
import { authHeader, createTestApp, loginTelegram, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME, type TestContext } from './helpers';

let ctx: TestContext;
let admin: string;
let user: { token: string; userId: string };

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: object) =>
  ctx.bundle.app.inject({ method, url, payload, headers: token ? authHeader(token) : {} });
const enableFlag = async () => {
  expect((await call('POST', '/api/admin/features/v10.ads/approve', admin, {})).statusCode).toBe(200);
  expect((await call('PATCH', '/api/admin/features/v10.ads', admin, { enabled: true })).statusCode).toBe(200);
};
const patch = (code: string, body: object, token = admin) => call('PATCH', `/api/admin/ads/placements/${code}`, token, body);
const send = (eventType: string, token = user.token, placementCode = 'home_banner') =>
  call('POST', '/api/ads/events', token, { placementCode, eventType });
const placements = async (token = user.token) => (await call('GET', '/api/ads/placements', token)).json().items;
const stats = async (query = '') => (await call('GET', `/api/admin/ads/stats${query}`, admin)).json().items.find((i: { code: string }) => i.code === 'home_banner');
const notes = { disclaimer: '站内推广', disclaimerEn: 'In-house promotion.' };
const audits = (action: string) => ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, action));

beforeEach(async () => {
  ctx = await createTestApp();
  admin = (await call('POST', '/api/admin/login', undefined, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD })).json().token;
  user = await loginTelegram(ctx, { id: 780001 });
});
afterEach(async () => { await ctx.close(); });

describe('M4-B20 广告管理骨架（v10.ads）', () => {
  it('默认关闭且需审批：用户端 403 AD_PLACEMENT_DISABLED，管理端 403 FEATURE_DISABLED', async () => {
    const [flag] = await ctx.bundle.db.select().from(featureFlags).where(eq(featureFlags.key, 'v10.ads'));
    expect(flag).toMatchObject({ enabled: false, requiresApproval: true, approvedAt: null });
    const seeded = await ctx.bundle.db.select().from(adPlacements);
    expect(seeded).toHaveLength(3);
    expect(seeded.every((p) => !p.enabled && p.dailyCap === 0 && p.provider === 'none')).toBe(true);

    expect((await call('GET', '/api/ads/placements', user.token)).json().code).toBe('AD_PLACEMENT_DISABLED');
    expect((await send('impression')).json().code).toBe('AD_PLACEMENT_DISABLED');
    expect((await call('GET', '/api/ads/placements')).statusCode).toBe(401);
    for (const url of ['/api/admin/ads/placements', '/api/admin/ads/placements/home_banner', '/api/admin/ads/stats']) {
      expect((await call('GET', url, admin)).json().code).toBe('FEATURE_DISABLED');
      expect((await call('GET', url, user.token)).statusCode).toBe(401);
    }
    expect((await patch('home_banner', { enabled: true })).json().code).toBe('FEATURE_DISABLED');
    expect((await call('PATCH', '/api/admin/features/v10.ads', admin, { enabled: true })).json().code).toBe('FEATURE_APPROVAL_REQUIRED');

    // enabled 被直接写库但无审批记录，仍视为关闭
    await ctx.bundle.db.update(featureFlags).set({ enabled: true }).where(eq(featureFlags.key, 'v10.ads'));
    expect((await call('GET', '/api/ads/placements', user.token)).json().code).toBe('AD_PLACEMENT_DISABLED');
    expect((await call('GET', '/api/admin/ads/placements', admin)).json().code).toBe('FEATURE_APPROVAL_REQUIRED');
    expect(await ctx.bundle.db.select().from(adEvents)).toHaveLength(0);
  });

  it('开启后只下发已启用广告位的必要字段；停用广告位拒收事件', async () => {
    await enableFlag();
    expect(await placements()).toEqual([]);
    expect((await patch('home_banner', { enabled: true, dailyCap: 2, provider: 'house', config: { languages: ['zh'], ...notes } })).statusCode).toBe(200);
    expect(await placements()).toEqual([
      { code: 'home_banner', slotType: 'banner', dailyCap: 2, remainingToday: 2, languages: ['zh'], ...notes },
    ]);
    for (const code of ['interstitial_slot', 'no_such_slot']) {
      expect((await send('impression', user.token, code)).json().code).toBe('AD_PLACEMENT_DISABLED');
    }
  });

  it('频次上限按用户、按日，且并发下成立；complete/skip 须有对应展示；统计等于真实记录', async () => {
    await enableFlag();
    await patch('home_banner', { enabled: true, dailyCap: 2, config: notes });
    expect((await send('complete')).json()).toEqual({ accepted: false, reason: 'no_impression' });

    const burst = await Promise.all(Array.from({ length: 5 }, () => send('impression')));
    expect(burst.filter((r) => r.json().accepted)).toHaveLength(2);
    const over = await send('impression');
    expect([over.statusCode, over.json().code]).toEqual([429, 'AD_DAILY_CAP_REACHED']);
    expect((await placements())[0].remainingToday).toBe(0);

    expect((await send('complete')).json().accepted).toBe(true);
    expect((await send('skip')).json().accepted).toBe(true);
    expect((await send('skip')).json()).toEqual({ accepted: false, reason: 'no_impression' });

    const other = await loginTelegram(ctx, { id: 780002 });
    expect((await send('impression', other.token)).json().accepted).toBe(true);
    expect(await stats()).toEqual({ code: 'home_banner', impressions: 3, completes: 1, skips: 1, uniqueUsers: 2 });
    expect(await ctx.bundle.db.select().from(adEvents)).toHaveLength(5);

    // 昨日记录：不占今日额度，只进入多日统计
    await ctx.bundle.db.insert(adEvents).values({ userId: other.userId, placementCode: 'home_banner', eventType: 'impression', createdAt: sql`now() - interval '1 day'` });
    expect((await placements(other.token))[0].remainingToday).toBe(1);
    expect((await stats('?days=1')).impressions).toBe(3);
    expect((await stats('?days=2')).impressions).toBe(4);
    await expect(ctx.bundle.db.delete(adEvents)).rejects.toThrow();
  });

  it('写操作仅 super_admin；拒绝先落审计；读对各角色开放', async () => {
    await enableFlag();
    for (const role of ['operator', 'viewer']) {
      await ctx.bundle.db.update(admins).set({ role }).where(eq(admins.username, TEST_ADMIN_USERNAME));
      expect((await call('GET', '/api/admin/ads/placements', admin)).statusCode).toBe(200);
      expect((await call('GET', '/api/admin/ads/stats', admin)).statusCode).toBe(200);
      expect((await patch('home_banner', { enabled: true })).json().code).toBe('ADMIN_FORBIDDEN');
      expect((await call('POST', '/api/admin/ads/kill-switch', admin)).json().code).toBe('ADMIN_FORBIDDEN');
    }
    expect(await audits('admin.ads.write_denied')).toHaveLength(4);
    expect(await audits('admin.ads.placement_updated')).toHaveLength(0);
  });

  it('一键关停全部广告位并留审计；开关关闭期间同样 403', async () => {
    await enableFlag();
    await patch('home_banner', { enabled: true, dailyCap: 5, config: notes });
    await patch('rewarded_slot', { enabled: true, dailyCap: 5, config: notes });
    expect(await audits('admin.ads.placement_updated')).toHaveLength(2);
    const off = await call('POST', '/api/admin/ads/kill-switch', admin);
    expect(off.json()).toEqual({ disabled: ['home_banner', 'rewarded_slot'] });
    expect(await placements()).toEqual([]);
    expect((await send('impression')).json().code).toBe('AD_PLACEMENT_DISABLED');
    const [log] = await audits('admin.ads.all_disabled');
    expect(log!.meta).toEqual({ disabled: ['home_banner', 'rewarded_slot'] });

    await patch('home_banner', { enabled: true });
    expect((await call('PATCH', '/api/admin/features/v10.ads', admin, { enabled: false })).statusCode).toBe(200);
    expect((await call('GET', '/api/ads/placements', user.token)).statusCode).toBe(403);
    expect((await call('POST', '/api/admin/ads/kill-switch', admin)).json().code).toBe('FEATURE_DISABLED');
  });

  it('参数校验：拒绝第三方 provider、链接/标签、越界值与多余字段', async () => {
    await enableFlag();
    for (const body of [
      {}, { dailyCap: -1 }, { dailyCap: 101 }, { dailyCap: 1.5 }, { provider: 'admob' }, { slotType: 'banner' },
      { config: { scriptUrl: 'x' } }, { config: { disclaimer: '<script>x</script>' } }, { config: { disclaimer: 'see https://ads.example' } },
    ]) {
      expect((await patch('home_banner', body)).statusCode, JSON.stringify(body)).toBe(400);
    }
    expect((await call('POST', '/api/admin/ads/kill-switch', admin, { enabled: true })).statusCode).toBe(400);
    expect((await patch('missing', { enabled: false })).statusCode).toBe(404);
    expect((await call('GET', '/api/admin/ads/placements/home_banner', admin)).json().placement).toMatchObject({ enabled: false, dailyCap: 0 });
    expect((await send('click')).statusCode).toBe(400);
    expect((await call('GET', '/api/admin/ads/stats?days=91', admin)).statusCode).toBe(400);
  });

  it('声明只接受不含链接的纯文本', async () => {
    await enableFlag();
    for (const disclaimer of [
      '<b>x</b>', 'http://a.example', 'HTTPS://A.EXAMPLE', 'www.a.example', 'tg://resolve?domain=a', 'tg:resolve?domain=a',
      't.me/some_channel', '详情见t.me/abc', 'bet365.com', 'ｂｅｔ３６５．ｃｏｍ', 'bet365。com', 'bet365\u200b.com', '例子.中国',
      '//a.example/x.js', '\\\\a\\share', 'javascript:alert(1)', 'JavaScript : alert(1)', 'java\u200bscript:alert(1)',
      'data:text/html,hi', 'mailto:a@b',
      // 不可见字符拆开域名或 //（N1）
      'bet365\uFE0F.com', 'bet365.\uFE0Fcom', 'bet365\u034F.com', 't\u034F.me/abc', 'bet365.\u3164com', '/\uFE0F/evil',
      // 「。」按点处理、非拉丁顶级域（N2、N3）
      '192。168。1。1', '例子。中国', '例子｡中国', '例子。在线', 'пример。рф', '例子.在线', 'пример.рф', '例子.コム', 'उदाहरण.भारत', 'a@example.com', '192.168.1.1', '[点此](a.example)', '[点此](/path)', '[点此][1]',
    ]) {
      expect((await patch('home_banner', { config: { disclaimer } })).statusCode, disclaimer).toBe(400);
    }
    for (const disclaimer of [
      '站内推广', '本内容为站内推广，仅供展示。不发放积分！', '说明：APP：v1.0，每日 12:00 更新（UTC+7）', '[广告] 站内活动',
      'For display only. Note: no rewards, e.g. HP or XP.',
      '本内容仅供展示。游戏内不发放积分。健康娱乐。公司保留解释权。', 'For display only. No rewards are given.', '站内推广❤\uFE0F',
    ]) {
      expect((await patch('home_banner', { config: { disclaimer } })).statusCode, disclaimer).toBe(200);
    }
  });

  it('限流开启时事件上报按用户计 60/min，未登录请求仍受全局 IP 限流', async () => {
    await ctx.close();
    ctx = await createTestApp({ RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_MAX: '100', RATE_LIMIT_WINDOW_SECONDS: '60' });
    admin = (await call('POST', '/api/admin/login', undefined, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD })).json().token;
    await enableFlag();
    await patch('home_banner', { enabled: true, dailyCap: 100, config: notes });
    // 换不同来源 IP，避免上面的准备请求占用全局额度
    const from = (remoteAddress: string, token?: string) => ctx.bundle.app.inject({
      method: 'POST', url: '/api/ads/events', remoteAddress, headers: token ? authHeader(token) : {},
      payload: { placementCode: 'home_banner', eventType: 'skip' },
    });
    const a = await loginTelegram(ctx, { id: 780011 });
    const b = await loginTelegram(ctx, { id: 780012 });
    for (let i = 0; i < 60; i++) expect((await from('10.0.0.1', a.token)).statusCode, `A ${i + 1}`).toBe(200);
    expect((await from('10.0.0.1', a.token)).json().code).toBe('RATE_LIMITED');
    // 换 IP 仍是同一用户额度；同 IP 的另一用户不受影响
    expect((await from('10.0.0.2', a.token)).statusCode).toBe(429);
    expect((await from('10.0.0.1', b.token)).statusCode).toBe(200);

    for (let i = 0; i < 100; i++) expect((await from('10.0.0.3')).statusCode, `anon ${i + 1}`).toBe(401);
    const over = await from('10.0.0.3', 'bogus');
    expect([over.statusCode, over.json().code]).toEqual([429, 'RATE_LIMITED']);
    expect(over.headers['retry-after']).toBeDefined();
  });

  it('adFree 会员不下发广告位；过期、取消、停用会员总开关后恢复；后台与统计不受影响', async () => {
    await enableFlag();
    await patch('home_banner', { enabled: true, dailyCap: 5, config: notes });
    const plain = await loginTelegram(ctx, { id: 780021 });
    const grant = async (code: string, perks: object, userId: string) => {
      expect((await call('POST', '/api/admin/membership/plans', admin, { code, name: code, tier: 1, perks })).statusCode).toBe(201);
      await call('PATCH', `/api/admin/membership/plans/${code}`, admin, { enabled: true });
      const res = await call('POST', '/api/admin/membership/grants', admin, { userId, planCode: code, days: 30 });
      expect(res.statusCode).toBe(201);
      return res.json().membership.id as string;
    };
    const codes = async (token = user.token) => (await placements(token)).map((p: { code: string }) => p.code);
    await call('POST', '/api/admin/features/v10.membership/approve', admin, {});
    expect((await call('PATCH', '/api/admin/features/v10.membership', admin, { enabled: true })).statusCode).toBe(200);

    const id = await grant('noads', { adFree: true }, user.userId);
    await grant('other', { adFree: false, prioritySupport: true }, plain.userId);
    expect(await codes()).toEqual([]);
    expect(await codes(plain.token)).toEqual(['home_banner']);
    // 直接上报同样拒收且不落库；普通用户照常记录
    for (const eventType of ['impression', 'complete', 'skip']) {
      const res = await send(eventType);
      expect([res.statusCode, res.json().code], eventType).toEqual([403, 'AD_PLACEMENT_DISABLED']);
    }
    expect(await ctx.bundle.db.select().from(adEvents)).toHaveLength(0);

    // 套餐停用只阻止新授予，已授予的会员仍生效
    await call('PATCH', '/api/admin/membership/plans/noads', admin, { enabled: false });
    expect(await codes()).toEqual([]);
    // 持有多个套餐时任一声明 adFree 即生效
    await call('POST', '/api/admin/membership/grants', admin, { userId: user.userId, planCode: 'other', days: 30 });
    expect(await codes()).toEqual([]);

    expect((await call('GET', '/api/admin/ads/placements', admin)).json().items).toHaveLength(3);
    expect((await patch('home_banner', { dailyCap: 6 })).statusCode).toBe(200);
    expect((await stats()).impressions).toBe(0);
    expect((await send('impression', plain.token)).json().accepted).toBe(true);

    await ctx.bundle.db.update(userMemberships).set({ startsAt: sql`now() - interval '2 days'`, endsAt: sql`now() - interval '1 day'` }).where(eq(userMemberships.id, id));
    expect(await codes()).toEqual(['home_banner']);
    await ctx.bundle.db.update(userMemberships).set({ endsAt: sql`now() + interval '1 day'` }).where(eq(userMemberships.id, id));
    expect(await codes()).toEqual([]);

    await call('PATCH', '/api/admin/features/v10.membership', admin, { enabled: false });
    expect(await codes()).toEqual(['home_banner']);
    await call('PATCH', '/api/admin/features/v10.membership', admin, { enabled: true });
    await call('POST', `/api/admin/membership/grants/${id}/cancel`, admin, {});
    expect(await codes()).toEqual(['home_banner']);
    expect((await send('impression')).json().accepted).toBe(true);

    // v10.ads 关闭时会员与非会员一律 403
    await grant('noads2', { adFree: true }, user.userId);
    await call('PATCH', '/api/admin/features/v10.ads', admin, { enabled: false });
    for (const token of [user.token, plain.token]) {
      expect((await call('GET', '/api/ads/placements', token)).json().code).toBe('AD_PLACEMENT_DISABLED');
    }
  });
});
