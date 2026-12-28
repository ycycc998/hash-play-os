import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { admins, auditLogs, users } from '@hash-play/database';
import { signDevAuth } from '../apps/api/src/lib/telegram-auth';
import { hashPassword } from '../apps/api/src/lib/crypto';
import { mapDbError } from '../apps/api/src/errors';
import {
  assertErrorShape,
  authHeader,
  createTestApp,
  loginTelegram,
  makeInitData,
  testEnv,
  TEST_ADMIN_PASSWORD,
  TEST_ADMIN_USERNAME,
  TEST_BOT_USERNAME,
  TEST_DEV_SECRET,
  type AuthedUser,
  type TestContext,
} from './helpers';


/** 直接写库被数据库约束/触发器拒绝时：Drizzle 会把原始 PG 错误放在 cause 里，这里合并检查 */
async function expectDbError(promise: Promise<unknown>, pattern: RegExp): Promise<unknown> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught, 'expected the database to reject this write').toBeDefined();
  const e = caught as { message?: string; cause?: { message?: string; cause?: { message?: string } } };
  const text = [e?.message, e?.cause?.message, e?.cause?.cause?.message].filter(Boolean).join(' | ');
  expect(text).toMatch(pattern);
  return caught;
}

describe('管理后台 API / 权限 / 审计', () => {
  let ctx: TestContext;
  let adminToken: string;
  let alice: AuthedUser;
  let bob: AuthedUser;

  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await loginTelegram(ctx, { id: 300001, username: 'alice_adm', first_name: 'Alice' });
    bob = await loginTelegram(ctx, { id: 300002, username: 'bob_adm', first_name: 'Bob' }, { ref: alice.inviteCode });

    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    adminToken = res.json().token;
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('200：管理员登录返回独立会话与角色', async () => {
    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(typeof body.token).toBe('string');
    expect(body.token).not.toBe(adminToken);
    expect(body.admin).toMatchObject({ username: TEST_ADMIN_USERNAME, role: 'super_admin' });
    expect(typeof body.expiresAt).toBe('string');
  });

  it('401：管理员登录密码错误 / 用户不存在；400：缺参', async () => {
    const wrongPassword = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { username: TEST_ADMIN_USERNAME, password: 'WrongPassword1!' },
    });
    expect(wrongPassword.statusCode).toBe(401);
    assertErrorShape(wrongPassword.json(), 'ADMIN_INVALID_CREDENTIALS');

    const noUser = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { username: 'ghost_admin', password: 'WrongPassword1!' },
    });
    expect(noUser.statusCode).toBe(401);
    assertErrorShape(noUser.json(), 'ADMIN_INVALID_CREDENTIALS');

    const badBody = await ctx.bundle.app.inject({ method: 'POST', url: '/api/admin/login', payload: { username: 'admin' } });
    expect(badBody.statusCode).toBe(400);
    assertErrorShape(badBody.json(), 'VALIDATION_ERROR');
  });

  it('401：未登录访问管理接口被拒绝；用户 token 不能冒充管理员', async () => {
    const endpoints: Array<[string, string, Record<string, unknown>?]> = [
      ['GET', '/api/admin/dashboard'],
      ['GET', '/api/admin/users'],
      ['GET', `/api/admin/users/${bob.userId}`],
      ['GET', '/api/admin/invite-channels'],
      ['GET', '/api/admin/audit-logs'],
      ['PATCH', `/api/admin/users/${bob.userId}/status`, { status: 'banned' }],
      ['POST', '/api/admin/logout'],
    ];
    for (const [method, url, payload] of endpoints) {
      const anon = await ctx.bundle.app.inject({
        method: method as 'GET',
        url,
        ...(payload ? { payload } : {}),
      });
      expect(anon.statusCode, `${method} ${url} anonymous`).toBe(401);
      assertErrorShape(anon.json(), 'UNAUTHORIZED');

      const asUser = await ctx.bundle.app.inject({
        method: method as 'GET',
        url,
        headers: authHeader(alice.token),
        ...(payload ? { payload } : {}),
      });
      expect(asUser.statusCode, `${method} ${url} with user token`).toBe(401);
      assertErrorShape(asUser.json(), 'UNAUTHORIZED');

      const fake = await ctx.bundle.app.inject({
        method: method as 'GET',
        url,
        headers: authHeader('forged-admin-token-that-does-not-exist-123'),
        ...(payload ? { payload } : {}),
      });
      expect(fake.statusCode, `${method} ${url} with forged admin token`).toBe(401);
    }
  });

  it('403：viewer 角色可读不可写（RBAC）', async () => {
    const username = 'viewer_admin';
    await ctx.bundle.db
      .insert(admins)
      .values({ username, passwordHash: hashPassword('ViewerPass123!'), role: 'viewer', status: 'active' })
      .onConflictDoNothing();

    const login = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { username, password: 'ViewerPass123!' },
    });
    expect(login.statusCode).toBe(200);
    const viewerToken: string = login.json().token;

    const read = await ctx.bundle.app.inject({ method: 'GET', url: '/api/admin/dashboard', headers: authHeader(viewerToken) });
    expect(read.statusCode).toBe(200);

    const write = await ctx.bundle.app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${bob.userId}/status`,
      headers: authHeader(viewerToken),
      payload: { status: 'banned' },
    });
    expect(write.statusCode).toBe(403);
    assertErrorShape(write.json(), 'ADMIN_FORBIDDEN');

    // 被拒后 bob 仍然是 active
    const detail = await ctx.bundle.app.inject({ method: 'GET', url: `/api/admin/users/${bob.userId}`, headers: authHeader(adminToken) });
    expect(detail.json().user.status).toBe('active');
  });

  it('200：GET /api/admin/dashboard 返回真实核心指标', async () => {
    const res = await ctx.bundle.app.inject({ method: 'GET', url: '/api/admin/dashboard', headers: authHeader(adminToken) });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.totalUsers).toBe(2);
    expect(body.activeUsers).toBe(2);
    expect(body.bannedUsers).toBe(0);
    expect(body.boundInvites).toBe(1);
    expect(body.todayNewUsers).toBe(2);
    expect(body.todayBindings).toBe(1);
    expect(body.inviteConversionRate).toBe(50);
    expect(body.channels).toEqual([{ channel: 'telegram', bindings: 1 }]);
    expect(typeof body.generatedAt).toBe('string');
  });

  it('200：GET /api/admin/users 分页、搜索并只返回掩码 telegram_id', async () => {
    const res = await ctx.bundle.app.inject({ method: 'GET', url: '/api/admin/users', headers: authHeader(adminToken) });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ page: 1, pageSize: 20, total: 2 });
    expect(body.items).toHaveLength(2);
    for (const item of body.items) {
      expect(item).not.toHaveProperty('telegramId');
      expect(item.telegramIdMasked).toMatch(/^\d{2}\*{4}\d{2}$/);
      expect(JSON.stringify(item)).not.toContain('300001');
      expect(JSON.stringify(item)).not.toContain('300002');
    }
    const bobItem = body.items.find((u: { id: string }) => u.id === bob.userId);
    expect(bobItem).toMatchObject({ username: 'bob_adm', status: 'active', invitedBy: alice.userId, invitedCount: 0 });
    const aliceItem = body.items.find((u: { id: string }) => u.id === alice.userId);
    expect(aliceItem.invitedCount).toBe(1);

    const page2 = await ctx.bundle.app.inject({
      method: 'GET',
      url: '/api/admin/users?page=2&pageSize=1',
      headers: authHeader(adminToken),
    });
    expect(page2.statusCode).toBe(200);
    expect(page2.json().items).toHaveLength(1);
    expect(page2.json().total).toBe(2);

    const search = await ctx.bundle.app.inject({
      method: 'GET',
      url: '/api/admin/users?search=bob_adm',
      headers: authHeader(adminToken),
    });
    expect(search.statusCode).toBe(200);
    expect(search.json().total).toBe(1);
    expect(search.json().items[0].id).toBe(bob.userId);

    const bannedFilter = await ctx.bundle.app.inject({
      method: 'GET',
      url: '/api/admin/users?status=banned',
      headers: authHeader(adminToken),
    });
    expect(bannedFilter.statusCode).toBe(200);
    expect(bannedFilter.json().total).toBe(0);
  });

  it('400：GET /api/admin/users 非法分页 / 状态筛选', async () => {
    for (const qs of ['page=0', 'pageSize=1000', 'pageSize=abc', 'status=deleted']) {
      const res = await ctx.bundle.app.inject({ method: 'GET', url: `/api/admin/users?${qs}`, headers: authHeader(adminToken) });
      expect(res.statusCode, qs).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
  });

  it('200 / 404 / 400：GET /api/admin/users/:id 详情', async () => {
    const res = await ctx.bundle.app.inject({
      method: 'GET',
      url: `/api/admin/users/${bob.userId}`,
      headers: authHeader(adminToken),
    });
    expect(res.statusCode).toBe(200);
    const user = res.json().user;
    expect(user).toMatchObject({ id: bob.userId, invitedBy: alice.userId, invitedByDisplayName: 'Alice', channel: 'telegram' });
    expect(user).not.toHaveProperty('telegramId');
    expect(typeof user.inviteBoundAt).toBe('string');

    const missing = await ctx.bundle.app.inject({
      method: 'GET',
      url: '/api/admin/users/00000000-0000-4000-8000-000000000000',
      headers: authHeader(adminToken),
    });
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'USER_NOT_FOUND');

    const badId = await ctx.bundle.app.inject({ method: 'GET', url: '/api/admin/users/not-a-uuid', headers: authHeader(adminToken) });
    expect(badId.statusCode).toBe(400);
    assertErrorShape(badId.json(), 'VALIDATION_ERROR');
  });

  it('200：GET /api/admin/invite-channels 与 audit-logs（含登录、绑定、状态变更）', async () => {
    const channels = await ctx.bundle.app.inject({
      method: 'GET',
      url: '/api/admin/invite-channels',
      headers: authHeader(adminToken),
    });
    expect(channels.statusCode).toBe(200);
    const chBody = channels.json();
    expect(chBody.total).toBe(1);
    expect(chBody.items[0]).toMatchObject({ channel: 'telegram', bindings: 1, last7Days: 1, share: 100 });

    const logs = await ctx.bundle.app.inject({ method: 'GET', url: '/api/admin/audit-logs', headers: authHeader(adminToken) });
    expect(logs.statusCode).toBe(200);
    const actions = logs.json().items.map((l: { action: string }) => l.action);
    expect(actions).toContain('admin.login');
    expect(actions).toContain('invite.bound');
    expect(actions).toContain('admin.seeded');

    const filtered = await ctx.bundle.app.inject({
      method: 'GET',
      url: '/api/admin/audit-logs?action=invite.bound',
      headers: authHeader(adminToken),
    });
    expect(filtered.statusCode).toBe(200);
    expect(filtered.json().total).toBe(1);
    expect(filtered.json().items[0]).toMatchObject({ action: 'invite.bound', targetId: bob.userId, actorType: 'user' });

    const bad = await ctx.bundle.app.inject({
      method: 'GET',
      url: '/api/admin/audit-logs?actorType=nobody',
      headers: authHeader(adminToken),
    });
    expect(bad.statusCode).toBe(400);
    assertErrorShape(bad.json(), 'VALIDATION_ERROR');
  });

  it('200：PATCH /api/admin/users/:id/status 封禁 → 会话立即失效、禁止登录；解封后恢复', async () => {
    const ban = await ctx.bundle.app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${bob.userId}/status`,
      headers: authHeader(adminToken),
      payload: { status: 'banned', reason: 'spam test' },
    });
    expect(ban.statusCode).toBe(200);
    expect(ban.json().user.status).toBe('banned');

    const me = await ctx.bundle.app.inject({ method: 'GET', url: '/api/me', headers: authHeader(bob.token) });
    expect(me.statusCode).toBe(401);
    assertErrorShape(me.json(), 'UNAUTHORIZED');

    const relogin = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/auth/telegram',
      payload: { initData: makeInitData({ id: 300002, username: 'bob_adm', first_name: 'Bob' }) },
    });
    expect(relogin.statusCode).toBe(403);
    assertErrorShape(relogin.json(), 'USER_BANNED');

    const dashboard = await ctx.bundle.app.inject({ method: 'GET', url: '/api/admin/dashboard', headers: authHeader(adminToken) });
    expect(dashboard.json().bannedUsers).toBe(1);
    expect(dashboard.json().activeUsers).toBe(1);
    // 被封禁用户仍计入邀请关系统计（banned 计数）
    const friends = await ctx.bundle.app.inject({ method: 'GET', url: '/api/invites', headers: authHeader(alice.token) });
    expect(friends.json().items[0]).toMatchObject({ userId: bob.userId, status: 'banned' });
    const aliceInvite = await ctx.bundle.app.inject({ method: 'GET', url: '/api/invite/me', headers: authHeader(alice.token) });
    expect(aliceInvite.json().stats).toEqual({ total: 1, active: 0, banned: 1, last7Days: 1 });

    const log = await ctx.bundle.app.inject({
      method: 'GET',
      url: '/api/admin/audit-logs?action=admin.user.status_changed',
      headers: authHeader(adminToken),
    });
    expect(log.json().total).toBe(1);
    expect(log.json().items[0].meta).toMatchObject({ from: 'active', to: 'banned', reason: 'spam test' });

    const unban = await ctx.bundle.app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${bob.userId}/status`,
      headers: authHeader(adminToken),
      payload: { status: 'active' },
    });
    expect(unban.statusCode).toBe(200);
    expect(unban.json().user.status).toBe('active');

    const relogin2 = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/auth/telegram',
      payload: { initData: makeInitData({ id: 300002, username: 'bob_adm', first_name: 'Bob' }) },
    });
    expect(relogin2.statusCode).toBe(200);
    expect(relogin2.json().user.invitedBy).toBe(alice.userId);
  });

  it('400 / 404：PATCH /api/admin/users/:id/status 非法状态、非法 id、不存在用户', async () => {
    const badStatus = await ctx.bundle.app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${bob.userId}/status`,
      headers: authHeader(adminToken),
      payload: { status: 'deleted' },
    });
    expect(badStatus.statusCode).toBe(400);
    assertErrorShape(badStatus.json(), 'VALIDATION_ERROR');

    const badId = await ctx.bundle.app.inject({
      method: 'PATCH',
      url: '/api/admin/users/abc/status',
      headers: authHeader(adminToken),
      payload: { status: 'banned' },
    });
    expect(badId.statusCode).toBe(400);
    assertErrorShape(badId.json(), 'VALIDATION_ERROR');

    const missing = await ctx.bundle.app.inject({
      method: 'PATCH',
      url: '/api/admin/users/00000000-0000-4000-8000-000000000000/status',
      headers: authHeader(adminToken),
      payload: { status: 'banned' },
    });
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'USER_NOT_FOUND');
  });

  it('204 / 401：管理员登出后会话失效', async () => {
    const login = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD },
    });
    const token = login.json().token;
    const logout = await ctx.bundle.app.inject({ method: 'POST', url: '/api/admin/logout', headers: authHeader(token) });
    expect(logout.statusCode).toBe(204);
    const after = await ctx.bundle.app.inject({ method: 'GET', url: '/api/admin/dashboard', headers: authHeader(token) });
    expect(after.statusCode).toBe(401);
    assertErrorShape(after.json(), 'UNAUTHORIZED');
  });
});

describe('数据库层双保险（绕过服务层直接写库）', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('触发器拒绝：首绑不可改、自邀、循环邀请、绑定表不可删改', async () => {
    const a = await loginTelegram(ctx, { id: 310001, first_name: 'A' });
    const b = await loginTelegram(ctx, { id: 310002, first_name: 'B' }, { ref: a.inviteCode });
    const c = await loginTelegram(ctx, { id: 310003, first_name: 'C' });

    // 1) b 已绑定 a，直接改库改成 c → invite_binding_immutable
    const immutableErr = await expectDbError(
      ctx.bundle.db.execute(sql`update users set invited_by = ${c.userId}::uuid where id = ${b.userId}::uuid`),
      /invite_binding_immutable/,
    );
    // 服务层兜底 mapDbError 能把被 Drizzle 包装过的触发器错误还原成业务错误码
    expect(mapDbError(immutableErr)?.code).toBe('INVITE_ALREADY_BOUND');

    // 2) 自邀（绕过服务层）→ users_no_self_invite_chk 或触发器
    const selfErr = await expectDbError(
      ctx.bundle.db.execute(sql`update users set invited_by = id where id = ${c.userId}::uuid`),
      /invite_self_not_allowed|users_no_self_invite_chk/,
    );
    expect(mapDbError(selfErr)?.code).toBe('INVITE_SELF_NOT_ALLOWED');

    // 3) 循环：a 尝试绑定到 b（a 是 b 的邀请人）→ invite_cycle_detected
    const cycleErr = await expectDbError(
      ctx.bundle.db.execute(sql`update users set invited_by = ${b.userId}::uuid where id = ${a.userId}::uuid`),
      /invite_cycle_detected/,
    );
    expect(mapDbError(cycleErr)?.code).toBe('INVITE_CYCLE_DETECTED');

    // 4) invite_bindings 只追加：删除 / 修改被拒
    await expectDbError(
      ctx.bundle.db.execute(sql`delete from invite_bindings where invitee_id = ${b.userId}::uuid`),
      /invite_binding_immutable/,
    );

    // 5) 邀请码唯一索引
    await expectDbError(
      ctx.bundle.db.execute(sql`update users set invite_code = ${a.inviteCode} where id = ${c.userId}::uuid`),
      /users_invite_code_uq|duplicate key/,
    );

    // 数据未被破坏
    const [bRow] = await ctx.bundle.db.select().from(users).where(eq(users.id, b.userId));
    expect(bRow.invitedBy).toBe(a.userId);
  });
});

describe('GET /api/status 与 /api/health（只读监控，DSH 接入）', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('200：/api/status 返回版本、阶段、任务计数、测试摘要、数据库与 telegram 状态，且不含敏感信息', async () => {
    const res = await ctx.bundle.app.inject({ method: 'GET', url: '/api/status' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      version: '0.1.0',
      telegram: { botUsername: TEST_BOT_USERNAME },
      database: { healthy: true, engine: 'pglite' },
    });
    expect(typeof body.stage).toBe('string');
    expect(typeof body.uptimeSeconds).toBe('number');
    expect(body.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(body.tasks).toMatchObject({
      total: expect.any(Number),
      done: expect.any(Number),
      inProgress: expect.any(Number),
      failed: expect.any(Number),
      blocked: expect.any(Number),
      todo: expect.any(Number),
    });
    expect(body.tests).toMatchObject({
      available: expect.any(Boolean),
      total: expect.any(Number),
      passed: expect.any(Number),
      failed: expect.any(Number),
    });
    // 未设置 RELEASE_TAG / RELEASE_PUBLISHED_AT 时如实返回 null（未发布就不伪造发布时间）
    expect(body.lastRelease).toEqual({ tag: null, publishedAt: null });
    expect(typeof body.generatedAt).toBe('string');

    // 不泄露任何密钥 / 内部信息
    const raw = res.body;
    expect(raw).not.toContain('BOT_TOKEN');
    expect(raw).not.toContain(TEST_ADMIN_PASSWORD);
    expect(raw).not.toContain(TEST_DEV_SECRET);
  });

  it('200：/api/health 返回数据库健康状态', async () => {
    const res = await ctx.bundle.app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', service: 'hash-play-api', database: 'ok' });
  });

  it('200：/api/status 能解析 docs/TASKS.md 的任务计数（文件存在时 total > 0）', async () => {
    const res = await ctx.bundle.app.inject({ method: 'GET', url: '/api/status' });
    const body = res.json();
    if (body.tasks.total > 0) {
      expect(body.tasks.done + body.tasks.inProgress + body.tasks.todo + body.tasks.blocked + body.tasks.failed).toBe(
        body.tasks.total,
      );
    }
  });
});

describe('HTTP 安全（限流 / 请求体上限 / CORS / 安全头 / 统一错误）', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp({
      RATE_LIMIT_ENABLED: 'true',
      RATE_LIMIT_MAX: '5',
      RATE_LIMIT_WINDOW_SECONDS: '60',
      BODY_LIMIT_BYTES: '1024',
    });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('429：超过限流阈值返回统一错误结构，且带 Retry-After 头', async () => {
    let limited: { statusCode: number; json: () => unknown; headers: Record<string, unknown> } | null = null;
    for (let i = 0; i < 10; i++) {
      const res = await ctx.bundle.app.inject({ method: 'GET', url: '/api/me' });
      if (res.statusCode === 429) {
        limited = res;
        break;
      }
      expect(res.statusCode).toBe(401);
    }
    expect(limited).not.toBeNull();
    assertErrorShape(limited!.json(), 'RATE_LIMITED');
    expect(limited!.headers['retry-after']).toBeDefined();
  });

  it('200：/api/status 与 /api/health 不计入限流（只读监控豁免）', async () => {
    for (let i = 0; i < 8; i++) {
      const res = await ctx.bundle.app.inject({ method: 'GET', url: '/api/status' });
      expect(res.statusCode).toBe(200);
    }
  });

  it('CORS：白名单内的 Origin 返回 ACAO，非白名单不返回', async () => {
    const ok = await ctx.bundle.app.inject({
      method: 'GET',
      url: '/api/status',
      headers: { origin: 'http://localhost:7878' },
    });
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:7878');

    const bad = await ctx.bundle.app.inject({
      method: 'GET',
      url: '/api/status',
      headers: { origin: 'https://evil.example' },
    });
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('安全响应头（helmet）存在，未知路由返回统一 404', async () => {
    const res = await ctx.bundle.app.inject({ method: 'GET', url: '/api/does-not-exist' });
    expect(res.statusCode).toBe(404);
    assertErrorShape(res.json(), 'NOT_FOUND');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
    expect(res.headers['x-frame-options']).not.toBe('');
  });

  it('未知路由 404 的 requestId 与传入的 X-Request-Id 一致', async () => {
    const res = await ctx.bundle.app.inject({
      method: 'GET',
      url: '/api/nope',
      headers: { 'x-request-id': 'req-test-12345678' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().requestId).toBe('req-test-12345678');
  });
});


describe('请求体大小限制（BODY_LIMIT_BYTES）', () => {
  it('413：请求体超过上限返回 PAYLOAD_TOO_LARGE，且不泄露堆栈', async () => {
    const ctx = await createTestApp({ BODY_LIMIT_BYTES: '1024', RATE_LIMIT_ENABLED: 'false' });
    try {
      const big = 'x'.repeat(4096);
      const res = await ctx.bundle.app.inject({
        method: 'POST',
        url: '/api/auth/telegram',
        headers: { 'content-type': 'application/json' },
        payload: JSON.stringify({ initData: big }),
      });
      expect(res.statusCode).toBe(413);
      assertErrorShape(res.json(), 'PAYLOAD_TOO_LARGE');
    } finally {
      await ctx.close();
    }
  });
});

describe('dev 登录开关（HASH_PLAY_DEV_AUTH）', () => {
  it('默认关闭：POST /api/auth/dev 不存在（404）', async () => {
    const ctx = await createTestApp({ HASH_PLAY_DEV_AUTH: '0' });
    try {
      const res = await ctx.bundle.app.inject({
        method: 'POST',
        url: '/api/auth/dev',
        payload: { telegramId: 400001, ...signDevAuth(TEST_DEV_SECRET, 400001) },
      });
      expect(res.statusCode).toBe(404);
      assertErrorShape(res.json(), 'NOT_FOUND');
    } finally {
      await ctx.close();
    }
  });

  it('显式开启：HMAC 签名正确可登录，签名错误或被篡改返回 401 INVALID_DEV_AUTH', async () => {
    const ctx = await createTestApp({ HASH_PLAY_DEV_AUTH: '1', DEV_AUTH_SECRET: TEST_DEV_SECRET });
    try {
      const sig = signDevAuth(TEST_DEV_SECRET, 400002);
      const ok = await ctx.bundle.app.inject({
        method: 'POST',
        url: '/api/auth/dev',
        payload: { telegramId: 400002, firstName: 'Dev', username: 'devuser', ...sig },
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.json().user.telegramId).toBe(400002);
      expect(ok.json().inviteBinding.status).toBe('ignored');

      const badSig = await ctx.bundle.app.inject({
        method: 'POST',
        url: '/api/auth/dev',
        payload: { telegramId: 400002, ...sig, signature: 'f'.repeat(64) },
      });
      expect(badSig.statusCode).toBe(401);
      assertErrorShape(badSig.json(), 'INVALID_DEV_AUTH');

      const otherId = await ctx.bundle.app.inject({
        method: 'POST',
        url: '/api/auth/dev',
        payload: { telegramId: 400003, ...sig },
      });
      expect(otherId.statusCode).toBe(401);
      assertErrorShape(otherId.json(), 'INVALID_DEV_AUTH');

      const expired = signDevAuth(TEST_DEV_SECRET, 400002, Date.now() - 30 * 60 * 1000);
      const old = await ctx.bundle.app.inject({
        method: 'POST',
        url: '/api/auth/dev',
        payload: { telegramId: 400002, ...expired },
      });
      expect(old.statusCode).toBe(401);
      assertErrorShape(old.json(), 'INVALID_DEV_AUTH');

      const missing = await ctx.bundle.app.inject({ method: 'POST', url: '/api/auth/dev', payload: { telegramId: 400002 } });
      expect(missing.statusCode).toBe(400);
      assertErrorShape(missing.json(), 'VALIDATION_ERROR');
    } finally {
      await ctx.close();
    }
  });

  it('生产模式（NODE_ENV=production）：即使 HASH_PLAY_DEV_AUTH=1 也不存在 dev 登录', async () => {
    const env = { ...testEnv({ HASH_PLAY_DEV_AUTH: '1', DEV_AUTH_SECRET: TEST_DEV_SECRET }), NODE_ENV: 'production' };
    const ctx = await createTestApp(env as Record<string, string>);
    try {
      expect(ctx.config.devAuthEnabled).toBe(false);
      const res = await ctx.bundle.app.inject({
        method: 'POST',
        url: '/api/auth/dev',
        payload: { telegramId: 400004, ...signDevAuth(TEST_DEV_SECRET, 400004) },
      });
      expect(res.statusCode).toBe(404);
    } finally {
      await ctx.close();
    }
  });
});

describe('审计日志直接校验', () => {
  it('管理员封禁与邀请绑定都会写入 audit_logs 表', async () => {
    const ctx = await createTestApp();
    try {
      const u1 = await loginTelegram(ctx, { id: 420001, first_name: 'Inviter' });
      const u2 = await loginTelegram(ctx, { id: 420002, first_name: 'Invitee' }, { ref: u1.inviteCode });
      const login = await ctx.bundle.app.inject({
        method: 'POST',
        url: '/api/admin/login',
        payload: { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD },
      });
      const adminToken = login.json().token;
      await ctx.bundle.app.inject({
        method: 'PATCH',
        url: `/api/admin/users/${u2.userId}/status`,
        headers: authHeader(adminToken),
        payload: { status: 'banned' },
      });
      const rows = await ctx.bundle.db.select().from(auditLogs);
      const actions = rows.map((r) => r.action);
      expect(actions).toEqual(expect.arrayContaining(['invite.bound', 'admin.login', 'admin.user.status_changed']));
      const boundLog = rows.find((r) => r.action === 'invite.bound');
      expect(boundLog?.targetId).toBe(u2.userId);
    } finally {
      await ctx.close();
    }
  });
});
