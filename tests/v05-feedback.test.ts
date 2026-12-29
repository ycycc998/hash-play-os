import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admins,
  auditLogs,
  featureFlags,
  feedbackReplies,
  feedbackTickets,
  notifications,
  users,
} from '@hash-play/database';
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

describe('V0.5 M4-B12 用户反馈与后台回复（v05.feedback）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let quotaUser: AuthedUser;
  let nextTelegramId = 580000;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `fb${id}`, first_name: `Fb${id}` };
  };

  const call = (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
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

  async function setFlag(enabled: boolean): Promise<void> {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v05.feedback'));
  }

  async function auditActions(action: string) {
    return ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, action));
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    const login = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    adminToken = login.json().token;

    const [root] = await ctx.bundle.db.select().from(admins);
    expect(root).toBeTruthy();
    for (const role of ['operator', 'viewer'] as const) {
      const username = `fb_${role}`;
      await ctx.bundle.db
        .insert(admins)
        .values({ username, role, passwordHash: root!.passwordHash })
        .onConflictDoNothing();
      const res = await ctx.bundle.app.inject({
        method: 'POST',
        url: '/api/admin/login',
        payload: { username, password: TEST_ADMIN_PASSWORD },
      });
      expect(res.statusCode).toBe(200);
      if (role === 'operator') operatorToken = res.json().token;
      else viewerToken = res.json().token;
    }

    alice = await loginTelegram(ctx, newUser());
    bob = await loginTelegram(ctx, newUser());
    quotaUser = await loginTelegram(ctx, newUser());
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('flag 默认关闭：用户与后台反馈接口均 403 FEATURE_DISABLED', async () => {
    await setFlag(false);
    for (const [method, url, token, payload] of [
      ['POST', '/api/feedback', alice.token, { body: 'hi' }],
      ['GET', '/api/feedback/me', alice.token, undefined],
      ['GET', '/api/admin/feedback', adminToken, undefined],
      ['PATCH', '/api/admin/feedback/00000000-0000-0000-0000-000000000000', adminToken, { status: 'closed' }],
    ] as const) {
      const res = await call(method, url, token, payload as object | undefined);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(res.json(), 'FEATURE_DISABLED');
    }
  });

  it('未登录 401；跨身份 401；viewer 可读不可写并审计', async () => {
    await setFlag(true);
    expect((await call('POST', '/api/feedback', undefined, { body: 'hi' })).statusCode).toBe(401);
    expect((await call('GET', '/api/feedback/me', undefined)).statusCode).toBe(401);
    expect((await call('POST', '/api/feedback', adminToken, { body: 'hi' })).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/feedback', undefined)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/feedback', alice.token)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/feedback', viewerToken)).statusCode).toBe(200);
  });

  it('提交校验与限频：空/超长 400；同一用户 5 条/小时，第 6 条 429', async () => {
    const empty = await call('POST', '/api/feedback', quotaUser.token, { body: '   ' });
    expect(empty.statusCode).toBe(400);
    assertErrorShape(empty.json(), 'VALIDATION_ERROR');

    const tooLong = await call('POST', '/api/feedback', quotaUser.token, { body: 'x'.repeat(2001) });
    expect(tooLong.statusCode).toBe(400);

    const extra = await call('POST', '/api/feedback', quotaUser.token, { body: 'ok', adminNote: 'x' });
    expect(extra.statusCode).toBe(400);

    for (let i = 1; i <= 5; i++) {
      const res = await call('POST', '/api/feedback', quotaUser.token, { body: `issue ${i}` });
      expect(res.statusCode, `submission ${i}`).toBe(201);
      expect(res.json().ticket).toMatchObject({ body: `issue ${i}`, status: 'open', replies: [] });
    }
    const sixth = await call('POST', '/api/feedback', quotaUser.token, { body: 'issue 6' });
    expect(sixth.statusCode).toBe(429);
    assertErrorShape(sixth.json(), 'RATE_LIMITED');

    // 另一用户不受影响
    const other = await call('POST', '/api/feedback', alice.token, { body: 'alice issue' });
    expect(other.statusCode).toBe(201);
  });

  it('用户仅能查看本人反馈；纯文本原样保存，不含他人数据', async () => {
    const aliceCreate = await call('POST', '/api/feedback', alice.token, {
      body: '  <script>alert(1)</script> please add dark mode  ',
    });
    expect(aliceCreate.statusCode).toBe(201);
    expect(aliceCreate.json().ticket.body).toBe('<script>alert(1)</script> please add dark mode');

    const bobCreate = await call('POST', '/api/feedback', bob.token, { body: 'bob private issue' });
    expect(bobCreate.statusCode).toBe(201);

    const aliceList = await call('GET', '/api/feedback/me', alice.token);
    expect(aliceList.statusCode).toBe(200);
    const aliceItems = aliceList.json().items as Array<{ id: string; body: string; replies: unknown[] }>;
    expect(aliceItems.some((t) => t.body === 'bob private issue')).toBe(false);
    expect(aliceItems.some((t) => t.body === 'alice issue')).toBe(true);
    expect(aliceItems.some((t) => t.body.includes('dark mode'))).toBe(true);

    const bobList = await call('GET', '/api/feedback/me', bob.token);
    expect(bobList.json().items.every((t: { body: string }) => t.body === 'bob private issue')).toBe(true);
  });

  it('后台列表：状态筛选/分页/用户显示名，不泄露 telegramId', async () => {
    const all = await call('GET', '/api/admin/feedback', viewerToken);
    expect(all.statusCode).toBe(200);
    const body = all.json();
    expect(body.total).toBeGreaterThanOrEqual(7);
    expect(body.page).toBe(1);
    const item = body.items[0];
    expect(typeof item.userId).toBe('string');
    expect(typeof item.userDisplayName).toBe('string');
    expect('telegramId' in item).toBe(false);
    expect(typeof item.userId).toBe('string');

    const paged = await call('GET', '/api/admin/feedback?page=1&pageSize=2', viewerToken);
    expect(paged.json().items.length).toBeLessThanOrEqual(2);
    expect(paged.json().pageSize).toBe(2);

    const filtered = await call('GET', '/api/admin/feedback?status=closed', viewerToken);
    expect(filtered.statusCode).toBe(200);
    expect(filtered.json().items.every((t: { status: string }) => t.status === 'closed')).toBe(true);

    const badStatus = await call('GET', '/api/admin/feedback?status=bogus', viewerToken);
    expect(badStatus.statusCode).toBe(400);
  });

  it('后台回复：写回复、转 replied、发 support_reply 站内通知（豁免营销开关）、审计不含正文', async () => {
    // bob 关闭营销通知，客服回复仍应送达
    await ctx.bundle.db.update(users).set({ notifyOptIn: false }).where(eq(users.id, bob.userId));
    const list = await call('GET', '/api/admin/feedback', operatorToken);
    const bobTicket = list.json().items.find((t: { userId: string; status: string }) =>
      t.userId === bob.userId && t.status === 'open',
    );
    expect(bobTicket).toBeTruthy();

    const replyText = 'Thanks for the report <b>we are on it</b>';
    const replied = await call('PATCH', `/api/admin/feedback/${bobTicket.id}`, operatorToken, {
      reply: replyText,
    });
    expect(replied.statusCode).toBe(200);
    expect(replied.json().ticket).toMatchObject({ id: bobTicket.id, status: 'replied' });
    expect(replied.json().ticket.replies).toHaveLength(1);
    expect(replied.json().ticket.replies[0].body).toBe(replyText);
    expect(replied.json().ticket.userDisplayName).toBe(bobTicket.userDisplayName);

    const replyRows = await ctx.bundle.db
      .select()
      .from(feedbackReplies)
      .where(eq(feedbackReplies.ticketId, bobTicket.id));
    expect(replyRows.length).toBe(1);

    const sent = await ctx.bundle.db
      .select()
      .from(notifications)
      .where(eq(notifications.type, 'support_reply'));
    expect(sent.length).toBe(1);
    expect(sent[0]!.userId).toBe(bob.userId);
    expect(sent[0]!.data).toMatchObject({ ticketId: bobTicket.id, status: 'replied' });

    const audits = await auditActions('admin.feedback.replied');
    expect(audits.length).toBe(1);
    expect(audits[0]!.targetId).toBe(bobTicket.id);
    expect(JSON.stringify(audits[0]!.meta)).not.toContain(replyText);

    // 用户端可见回复
    const bobMe = await call('GET', '/api/feedback/me', bob.token);
    const mine = bobMe.json().items.find((t: { id: string }) => t.id === bobTicket.id);
    expect(mine).toMatchObject({ status: 'replied' });
    expect(mine.replies[0].body).toBe(replyText);
  });

  it('viewer 回复被拒并审计；仅改状态写 updated 审计；未知工单 404；非法 id 400', async () => {
    const list = await call('GET', '/api/admin/feedback', adminToken);
    const ticket = list.json().items.find((t: { status: string }) => t.status === 'open');
    expect(ticket).toBeTruthy();

    const viewerReply = await call('PATCH', `/api/admin/feedback/${ticket.id}`, viewerToken, {
      reply: 'viewer cannot reply',
    });
    expect(viewerReply.statusCode).toBe(403);
    assertErrorShape(viewerReply.json(), 'ADMIN_FORBIDDEN');
    expect((await auditActions('admin.feedback.write_denied')).length).toBe(1);

    const closeOnly = await call('PATCH', `/api/admin/feedback/${ticket.id}`, adminToken, {
      status: 'closed',
    });
    expect(closeOnly.statusCode).toBe(200);
    expect(closeOnly.json().ticket.status).toBe('closed');
    expect(closeOnly.json().ticket.replies).toHaveLength(0);
    expect((await auditActions('admin.feedback.updated')).length).toBe(1);

    const noField = await call('PATCH', `/api/admin/feedback/${ticket.id}`, adminToken, {});
    expect(noField.statusCode).toBe(400);

    const missing = await call(
      'PATCH',
      '/api/admin/feedback/00000000-0000-0000-0000-000000000000',
      adminToken,
      { status: 'closed' },
    );
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'FEEDBACK_NOT_FOUND');

    const badId = await call('PATCH', '/api/admin/feedback/not-a-uuid', adminToken, { status: 'closed' });
    expect(badId.statusCode).toBe(400);

    const tickets = await ctx.bundle.db.select().from(feedbackTickets);
    expect(tickets.length).toBeGreaterThanOrEqual(8);
  });
});
