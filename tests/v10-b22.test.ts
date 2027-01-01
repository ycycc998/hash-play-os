import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { admins, featureFlags, sessions } from '@hash-play/database';
import { NOTIFY_PREFS_FLAG } from '../apps/api/src/services/notification-prefs';
import { cleanupSessions } from '../apps/api/src/lib/sessions-cleanup';
import {
  TEST_ADMIN_PASSWORD,
  TEST_ADMIN_USERNAME,
  assertErrorShape,
  authHeader,
  createTestApp,
  loginTelegram,
  type AuthedUser,
  type TestContext,
} from './helpers';

describe('V1.0 M4-B22 安全与性能加固', () => {
  let ctx: TestContext;
  let alice: AuthedUser;
  let adminToken: string;

  const call = (
    method: 'GET' | 'POST' | 'PATCH',
    url: string,
    token?: string,
    payload?: object,
  ) =>
    ctx.bundle.app.inject({
      method,
      url,
      headers: token ? authHeader(token) : {},
      ...(payload === undefined ? {} : { payload }),
    });

  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await loginTelegram(ctx, { id: 620001, username: 'b22user', first_name: 'B22' });
    const login = await call('POST', '/api/admin/login', undefined, {
      username: TEST_ADMIN_USERNAME,
      password: TEST_ADMIN_PASSWORD,
    });
    expect(login.statusCode).toBe(200);
    adminToken = login.json().token;
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('CSP 收口：API 与 HTML 响应带严格 CSP 头（仅同源脚本、无 unsafe-eval、允许 Telegram frame-ancestor）', async () => {
    const res = await call('GET', '/api/status');
    expect(res.statusCode).toBe(200);
    const csp = String(res.headers['content-security-policy'] ?? '');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain('frame-ancestors');
    expect(csp).toContain('https://web.telegram.org');
    expect(csp).toContain('https://*.telegram.org');
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(res.headers['x-content-type-options']).toBe('nosniff');

    // 静态 HTML 同样带 CSP（若本地已构建 dist）
    const html = await ctx.bundle.app.inject({
      method: 'GET',
      url: '/',
      headers: { accept: 'text/html' },
    });
    if (html.statusCode === 200) {
      expect(String(html.headers['content-security-policy'] ?? '')).toContain("default-src 'self'");
    }
  });

  it('游标分页：/api/games/history 首屏返回 nextCursor，并发插入不重复/不漂移，非法游标 400', async () => {
    await call('GET', '/api/games/commitment', alice.token);
    for (let i = 0; i < 3; i++) {
      const res = await call('POST', '/api/games/parity/play', alice.token, { option: 'even' });
      expect(res.statusCode, res.body).toBe(200);
    }
    for (let i = 0; i < 2; i++) {
      const res = await call('POST', '/api/games/high-low/play', alice.token, { option: 'high' });
      expect(res.statusCode, res.body).toBe(200);
    }

    const bad = await call('GET', '/api/games/history?pageSize=2&cursor=not-a-cursor', alice.token);
    expect(bad.statusCode).toBe(400);
    assertErrorShape(bad.json(), 'VALIDATION_ERROR');

    // 第 1 页（offset 模式）返回 nextCursor；随后并发插入一局新游戏
    const page1 = await call('GET', '/api/games/history?pageSize=2', alice.token);
    expect(page1.statusCode).toBe(200);
    expect(page1.json().items).toHaveLength(2);
    expect(typeof page1.json().nextCursor).toBe('string');
    const seen = new Set<string>(page1.json().items.map((item: { id: string }) => item.id));
    await call('POST', '/api/games/parity/play', alice.token, { option: 'odd' });

    // 游标后续页：不受并发插入影响，无重复/无遗漏地翻完插入前的 5 条
    let cursor: string | null = page1.json().nextCursor;
    let pages = 0;
    while (cursor) {
      const res = await call(
        'GET',
        `/api/games/history?pageSize=2&cursor=${encodeURIComponent(cursor)}`,
        alice.token,
      );
      expect(res.statusCode, res.body).toBe(200);
      for (const item of res.json().items as Array<{ id: string }>) {
        expect(seen.has(item.id), `duplicate ${item.id}`).toBe(false);
        seen.add(item.id);
      }
      cursor = res.json().nextCursor;
      pages += 1;
      expect(pages).toBeLessThanOrEqual(5);
    }
    expect(pages).toBeGreaterThanOrEqual(1);
    expect(seen.size).toBe(5);

    // 新插入的一局出现在最新 offset 第一页
    const latest = await call('GET', '/api/games/history?pageSize=100', alice.token);
    expect(latest.json().total).toBe(6);
    expect(latest.json().nextCursor).toBeNull();

    // 后台管理端同样接受游标并校验非法游标
    expect((await call('GET', '/api/admin/games/rounds?cursor=bad', alice.token)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/games/rounds?cursor=bad', adminToken)).statusCode).toBe(400);
    const adminPage = await call('GET', '/api/admin/games/rounds?pageSize=2', adminToken);
    expect(adminPage.statusCode).toBe(200);
    expect(typeof adminPage.json().nextCursor).toBe('string');
    const adminNext = await call(
      'GET',
      `/api/admin/games/rounds?pageSize=2&cursor=${encodeURIComponent(adminPage.json().nextCursor)}`,
      adminToken,
    );
    expect(adminNext.statusCode).toBe(200);
    expect(adminNext.json().items.length).toBeGreaterThanOrEqual(1);
  });

  it('游标分页（续）：legacy offset 翻页与按 (createdAt,id) 严格递减一致', async () => {
    const all = await call('GET', '/api/games/history?pageSize=100', alice.token);
    const items = all.json().items as Array<{ id: string; createdAt: string }>;
    expect(items.length).toBeGreaterThanOrEqual(5);
    const cursor = Buffer.from(JSON.stringify({ t: items[2]!.createdAt, id: items[2]!.id }), 'utf8').toString('base64url');
    const next = await call(
      'GET',
      `/api/games/history?pageSize=100&cursor=${encodeURIComponent(cursor)}`,
      alice.token,
    );
    expect(next.statusCode).toBe(200);
    const nextIds = (next.json().items as Array<{ id: string }>).map((item) => item.id);
    expect(nextIds).toEqual(items.slice(3).map((item) => item.id));
    expect(next.json().nextCursor).toBeNull();
  });

  it('路由分级限流：管理员登录 10 次/分钟（独立于全局 300/min），第 11 次 429', async () => {
    const appCtx = await createTestApp({
      RATE_LIMIT_ENABLED: 'true',
      RATE_LIMIT_MAX: '1000',
      RATE_LIMIT_WINDOW_SECONDS: '60',
    });
    try {
      for (let i = 0; i < 10; i++) {
        const res = await appCtx.bundle.app.inject({
          method: 'POST',
          url: '/api/admin/login',
          payload: { username: 'wrong', password: 'wrong-password' },
        });
        expect(res.statusCode, `attempt ${i + 1}`).toBe(401);
      }
      const over = await appCtx.bundle.app.inject({
        method: 'POST',
        url: '/api/admin/login',
        payload: { username: 'wrong', password: 'wrong-password' },
      });
      expect(over.statusCode).toBe(429);
      assertErrorShape(over.json(), 'RATE_LIMITED');
      // 其他路径不受该路由级阈值影响
      const status = await appCtx.bundle.app.inject({ method: 'GET', url: '/api/status' });
      expect(status.statusCode).toBe(200);
    } finally {
      await appCtx.close();
    }
  });

  it('byUser 限流按用户取键（同 IP 互不占额度）；未登录请求仍计全局 IP 限流且只计一次', async () => {
    const appCtx = await createTestApp({ RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_MAX: '50', RATE_LIMIT_WINDOW_SECONDS: '60' });
    try {
      const a = await loginTelegram(appCtx, { id: 970001 });
      const b = await loginTelegram(appCtx, { id: 970002 });
      const get = (remoteAddress: string, token?: string) => appCtx.bundle.app.inject({
        method: 'GET', url: '/api/me/notification-prefs', remoteAddress, headers: token ? authHeader(token) : {},
      });
      const [root] = await appCtx.bundle.db.select().from(admins);
      await appCtx.bundle.db.update(featureFlags)
        .set({ enabled: true, approvedBy: root!.id, approvedAt: new Date() })
        .where(eq(featureFlags.key, NOTIFY_PREFS_FLAG));

      for (let i = 0; i < 30; i++) expect((await get('10.1.0.1', a.token)).statusCode, `A ${i + 1}`).toBe(200);
      expect((await get('10.1.0.1', a.token)).statusCode).toBe(429);
      expect((await get('10.1.0.1', b.token)).statusCode).toBe(200);

      for (let i = 0; i < 50; i++) expect((await get('10.1.0.2')).statusCode, `anon ${i + 1}`).toBe(401);
      assertErrorShape((await get('10.1.0.2')).json(), 'RATE_LIMITED');
    } finally {
      await appCtx.close();
    }
  });

  it('会话清理：删除过期与超过保留期的已吊销会话，保留活跃会话；幂等', async () => {
    const now = new Date('2026-12-31T00:00:00.000Z');
    const past = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const old = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const future = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const suffix = String(Math.random()).slice(2);
    await ctx.bundle.db.insert(sessions).values([
      { subjectType: 'user', subjectId: alice.userId, tokenHash: `exp-${suffix}-1`, expiresAt: past },
      {
        subjectType: 'user',
        subjectId: alice.userId,
        tokenHash: `rev-old-${suffix}-2`,
        expiresAt: future,
        revokedAt: old,
      },
      {
        subjectType: 'user',
        subjectId: alice.userId,
        tokenHash: `rev-recent-${suffix}-3`,
        expiresAt: future,
        revokedAt: past,
      },
      { subjectType: 'admin', subjectId: alice.userId, tokenHash: `active-${suffix}-4`, expiresAt: future },
    ]);
    const first = await cleanupSessions(ctx.bundle.db, { now, revokedRetentionDays: 7 });
    expect(first.deletedExpired).toBeGreaterThanOrEqual(1);
    expect(first.deletedRevoked).toBeGreaterThanOrEqual(1);
    expect(first.totalDeleted).toBe(first.deletedExpired + first.deletedRevoked);
    const remaining = await ctx.bundle.db.select().from(sessions);
    expect(remaining.some((row) => row.tokenHash === `exp-${suffix}-1`)).toBe(false);
    expect(remaining.some((row) => row.tokenHash === `rev-old-${suffix}-2`)).toBe(false);
    expect(remaining.some((row) => row.tokenHash === `rev-recent-${suffix}-3`)).toBe(true);
    expect(remaining.some((row) => row.tokenHash === `active-${suffix}-4`)).toBe(true);
    const second = await cleanupSessions(ctx.bundle.db, { now, revokedRetentionDays: 7 });
    expect(second.totalDeleted).toBe(0);
    // 管理员账号仍在（只清理会话）
    const [admin] = await ctx.bundle.db.select().from(admins).where(eq(admins.username, TEST_ADMIN_USERNAME));
    expect(admin).toBeTruthy();
  });
});
