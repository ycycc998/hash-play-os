import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admins,
  auditLogs,
  featureFlags,
  notifications,
  ticketMessages,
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

describe('V1.0 M4-B17 客服中心多轮工单（v10.support）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let operatorId: string;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let quotaUser: AuthedUser;
  let nextTelegramId = 590000;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `sp${id}`, first_name: `Sp${id}` };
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
      .where(eq(featureFlags.key, 'v10.support'));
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
      const username = `sp_${role}`;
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
      if (role === 'operator') {
        operatorToken = res.json().token;
        const [op] = await ctx.bundle.db.select().from(admins).where(eq(admins.username, username));
        operatorId = op!.id;
      } else {
        viewerToken = res.json().token;
      }
    }

    alice = await loginTelegram(ctx, newUser());
    bob = await loginTelegram(ctx, newUser());
    quotaUser = await loginTelegram(ctx, newUser());
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('flag 默认关闭：用户与后台客服接口均 403 FEATURE_DISABLED；未登录 401', async () => {
    await setFlag(false);
    const fakeId = '00000000-0000-4000-8000-000000000000';
    for (const [method, url, token, payload] of [
      ['GET', '/api/support/faq', alice.token, undefined],
      ['GET', '/api/support/tickets', alice.token, undefined],
      ['POST', '/api/support/tickets', alice.token, { body: 'hi' }],
      ['GET', `/api/support/tickets/${fakeId}`, alice.token, undefined],
      ['POST', `/api/support/tickets/${fakeId}/messages`, alice.token, { body: 'hi' }],
      ['POST', `/api/support/tickets/${fakeId}/rate`, alice.token, { rating: 5 }],
      ['GET', '/api/admin/support/tickets', adminToken, undefined],
      ['POST', `/api/admin/support/tickets/${fakeId}/reply`, adminToken, { body: 'hi' }],
      ['PATCH', `/api/admin/support/tickets/${fakeId}`, adminToken, { status: 'closed' }],
    ] as const) {
      const res = await call(method, url, token, payload as object | undefined);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(res.json(), 'FEATURE_DISABLED');
    }
    expect((await call('GET', '/api/support/tickets')).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/support/tickets')).statusCode).toBe(401);
  });

  it('flag 开启：FAQ、鉴权隔离（用户 token 与管理 token 不混用）', async () => {
    await setFlag(true);
    expect((await call('GET', '/api/support/faq', undefined)).statusCode).toBe(401);
    const faq = await call('GET', '/api/support/faq', alice.token);
    expect(faq.statusCode).toBe(200);
    expect(faq.json().items.length).toBeGreaterThanOrEqual(3);
    for (const item of faq.json().items) {
      expect(item).toMatchObject({
        code: expect.any(String),
        questionKey: expect.stringMatching(/^support\.faq\./),
        answerKey: expect.stringMatching(/^support\.faq\./),
      });
    }
    expect((await call('GET', '/api/support/tickets', adminToken)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/support/tickets', alice.token)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/support/tickets', viewerToken)).statusCode).toBe(200);
  });

  it('提交校验与限频：纯文本 1–1000 字、strict 拒绝多余字段、5 条/小时后 429', async () => {
    for (const payload of [
      { body: '   ' },
      { body: 'x'.repeat(1001) },
      { body: 'ok', priority: 'high' },
      { body: 'ok', category: 'bogus' },
    ]) {
      const res = await call('POST', '/api/support/tickets', quotaUser.token, payload);
      expect(res.statusCode, JSON.stringify(payload).slice(0, 60)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
    expect((await call('POST', '/api/support/tickets', quotaUser.token)).statusCode).toBe(400);

    for (let i = 1; i <= 5; i++) {
      const res = await call('POST', '/api/support/tickets', quotaUser.token, { body: `issue ${i}` });
      expect(res.statusCode, `ticket ${i}`).toBe(201);
      expect(res.json().ticket).toMatchObject({
        body: `issue ${i}`,
        status: 'open',
        category: 'general',
        priority: 'normal',
        assignedAdminId: null,
        rating: null,
      });
    }
    const sixth = await call('POST', '/api/support/tickets', quotaUser.token, { body: 'issue 6' });
    expect(sixth.statusCode).toBe(429);
    assertErrorShape(sixth.json(), 'RATE_LIMITED');
  });

  it('创建/读取/追加：纯文本原样保存，跨用户 404，非法 id 400，列表仅本人', async () => {
    const created = await call('POST', '/api/support/tickets', alice.token, {
      body: '  <script>alert(1)</script> 无法登录  ',
      category: 'account',
    });
    expect(created.statusCode).toBe(201);
    const ticket = created.json().ticket;
    expect(ticket).toMatchObject({
      body: '<script>alert(1)</script> 无法登录',
      status: 'open',
      category: 'account',
      priority: 'normal',
      rating: null,
    });
    expect(ticket.messages).toHaveLength(1);
    expect(ticket.messages[0]).toMatchObject({
      senderType: 'user',
      senderId: alice.userId,
      body: '<script>alert(1)</script> 无法登录',
    });

    const got = await call('GET', `/api/support/tickets/${ticket.id}`, alice.token);
    expect(got.statusCode).toBe(200);
    expect(got.json().ticket.id).toBe(ticket.id);

    // 跨用户访问/追加/评价均 404（不泄露存在性）
    expect((await call('GET', `/api/support/tickets/${ticket.id}`, bob.token)).statusCode).toBe(404);
    assertErrorShape(
      (await call('GET', `/api/support/tickets/${ticket.id}`, bob.token)).json(),
      'TICKET_NOT_FOUND',
    );
    expect(
      (await call('POST', `/api/support/tickets/${ticket.id}/messages`, bob.token, { body: 'hack' }))
        .statusCode,
    ).toBe(404);
    expect(
      (await call('POST', `/api/support/tickets/${ticket.id}/rate`, bob.token, { rating: 1 })).statusCode,
    ).toBe(404);

    expect((await call('GET', '/api/support/tickets/not-a-uuid', alice.token)).statusCode).toBe(400);
    expect(
      (await call('POST', '/api/support/tickets/not-a-uuid/messages', alice.token, { body: 'x' }))
        .statusCode,
    ).toBe(400);

    const bobCreate = await call('POST', '/api/support/tickets', bob.token, { body: 'bob private' });
    expect(bobCreate.statusCode).toBe(201);
    const aliceList = await call('GET', '/api/support/tickets', alice.token);
    expect(aliceList.statusCode).toBe(200);
    expect(aliceList.json().items.some((t: { body: string }) => t.body === 'bob private')).toBe(false);
    expect(aliceList.json().items.some((t: { id: string }) => t.id === ticket.id)).toBe(true);
  });

  it('多轮消息与后台回复：写 support_reply 通知（豁免营销开关）、审计不含正文、用户追问重开', async () => {
    // 关闭营销通知，客服回复仍应送达
    await ctx.bundle.db.update(users).set({ notifyOptIn: false }).where(eq(users.id, alice.userId));
    const created = await call('POST', '/api/support/tickets', alice.token, { body: 'first message' });
    const ticketId = created.json().ticket.id as string;

    const followUp = await call('POST', `/api/support/tickets/${ticketId}/messages`, alice.token, {
      body: '  second message  ',
    });
    expect(followUp.statusCode).toBe(201);
    expect(followUp.json().message).toMatchObject({ senderType: 'user', body: 'second message' });
    expect(followUp.json().ticket.messages).toHaveLength(2);

    // 消息校验
    expect(
      (await call('POST', `/api/support/tickets/${ticketId}/messages`, alice.token, { body: '' }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await call('POST', `/api/support/tickets/${ticketId}/messages`, alice.token, {
          body: 'x'.repeat(1001),
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call('POST', `/api/support/tickets/${ticketId}/messages`, alice.token, {
          body: 'ok',
          senderType: 'admin',
        })
      ).statusCode,
    ).toBe(400);

    const replyText = 'Thanks <b>we are on it</b>';
    const replied = await call(
      'POST',
      `/api/admin/support/tickets/${ticketId}/reply`,
      operatorToken,
      { body: replyText },
    );
    expect(replied.statusCode).toBe(200);
    expect(replied.json().ticket).toMatchObject({ id: ticketId, status: 'replied' });
    expect(replied.json().ticket.messages).toHaveLength(3);
    expect(replied.json().ticket.messages[2]).toMatchObject({
      senderType: 'admin',
      senderId: operatorId,
      body: replyText,
    });
    expect('telegramId' in replied.json().ticket).toBe(false);
    expect(typeof replied.json().ticket.userDisplayName).toBe('string');

    const sent = await ctx.bundle.db
      .select()
      .from(notifications)
      .where(eq(notifications.type, 'support_reply'));
    expect(sent.length).toBe(1);
    expect(sent[0]!.userId).toBe(alice.userId);
    expect(sent[0]!.data).toMatchObject({ ticketId, status: 'replied' });

    const audits = await auditActions('admin.support.replied');
    expect(audits.length).toBe(1);
    expect(audits[0]!.targetId).toBe(ticketId);
    expect(JSON.stringify(audits[0]!.meta)).not.toContain(replyText);

    // 用户可见回复，并可继续追问：状态回到 open
    const mine = await call('GET', `/api/support/tickets/${ticketId}`, alice.token);
    expect(mine.json().ticket.messages[2].body).toBe(replyText);
    const reopen = await call('POST', `/api/support/tickets/${ticketId}/messages`, alice.token, {
      body: 'still broken',
    });
    expect(reopen.statusCode).toBe(201);
    expect(reopen.json().ticket.status).toBe('open');
    expect(reopen.json().ticket.messages).toHaveLength(4);

    const rows = await ctx.bundle.db
      .select()
      .from(ticketMessages)
      .where(eq(ticketMessages.ticketId, ticketId));
    expect(rows).toHaveLength(4);
  });

  it('后台列表筛选/分页、viewer 只读拒绝并审计、分配与状态更新写审计', async () => {
    const list = await call('GET', '/api/admin/support/tickets?page=1&pageSize=2', viewerToken);
    expect(list.statusCode).toBe(200);
    expect(list.json().page).toBe(1);
    expect(list.json().pageSize).toBe(2);
    expect(list.json().total).toBeGreaterThanOrEqual(6);
    expect(list.json().items.length).toBeLessThanOrEqual(2);
    const first = list.json().items[0];
    expect(typeof first.userDisplayName).toBe('string');
    expect('telegramId' in first).toBe(false);

    const account = await call('GET', '/api/admin/support/tickets?category=account', viewerToken);
    expect(account.statusCode).toBe(200);
    expect(
      account.json().items.every((t: { category: string }) => t.category === 'account'),
    ).toBe(true);

    const badQuery = await call('GET', '/api/admin/support/tickets?status=bogus', viewerToken);
    expect(badQuery.statusCode).toBe(400);
    expect(
      (await call('GET', '/api/admin/support/tickets?pageSize=999', viewerToken)).statusCode,
    ).toBe(400);

    // 新建一张工单用于更新/关闭/评价
    const created = await call('POST', '/api/support/tickets', alice.token, {
      body: 'need help with points',
      category: 'points',
    });
    const ticketId = created.json().ticket.id as string;

    // viewer 写：拒绝并持久审计，不产生任何修改
    for (const [method, url, payload] of [
      ['POST', `/api/admin/support/tickets/${ticketId}/reply`, { body: 'viewer reply' }],
      ['PATCH', `/api/admin/support/tickets/${ticketId}`, { status: 'closed' }],
    ] as const) {
      const res = await call(method, url, viewerToken, payload);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(res.json(), 'ADMIN_FORBIDDEN');
    }
    const denied = await auditActions('admin.support.write_denied');
    expect(denied.length).toBeGreaterThanOrEqual(2);
    expect(await ctx.bundle.db.select().from(ticketMessages).where(eq(ticketMessages.ticketId, ticketId))).toHaveLength(1);

    // operator 更新优先级/分类/分派并写审计
    const updated = await call('PATCH', `/api/admin/support/tickets/${ticketId}`, operatorToken, {
      priority: 'high',
      category: 'game',
      assignedAdminId: operatorId,
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().ticket).toMatchObject({
      priority: 'high',
      category: 'game',
      assignedAdminId: operatorId,
    });
    const assignedList = await call(
      'GET',
      `/api/admin/support/tickets?assignedAdminId=${operatorId}&priority=high&category=game`,
      adminToken,
    );
    expect(assignedList.statusCode).toBe(200);
    expect(assignedList.json().items.some((t: { id: string }) => t.id === ticketId)).toBe(true);
    const updates = await auditActions('admin.support.updated');
    expect(updates.length).toBe(1);
    expect(updates[0]!.meta).toMatchObject({
      before: { priority: 'normal', category: 'points' },
      after: { priority: 'high', category: 'game', assignedAdminId: operatorId },
    });

    // 非法更新入参
    expect(
      (await call('PATCH', `/api/admin/support/tickets/${ticketId}`, operatorToken, {})).statusCode,
    ).toBe(400);
    expect(
      (
        await call('PATCH', `/api/admin/support/tickets/${ticketId}`, operatorToken, {
          priority: 'urgent',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call('PATCH', `/api/admin/support/tickets/${ticketId}`, operatorToken, {
          assignedAdminId: '00000000-0000-4000-8000-000000000000',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call(
          'PATCH',
          '/api/admin/support/tickets/00000000-0000-4000-8000-000000000000',
          operatorToken,
          { status: 'closed' },
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await call(
          'POST',
          '/api/admin/support/tickets/00000000-0000-4000-8000-000000000000/reply',
          operatorToken,
          { body: 'x' },
        )
      ).statusCode,
    ).toBe(404);
  });

  it('关闭工单不可追加消息（用户与客服均 409 TICKET_CLOSED）；关闭后仍可评价 1–5', async () => {
    const created = await call('POST', '/api/support/tickets', bob.token, {
      body: 'closing test',
      category: 'other',
    });
    const ticketId = created.json().ticket.id as string;

    const closed = await call('PATCH', `/api/admin/support/tickets/${ticketId}`, adminToken, {
      status: 'closed',
    });
    expect(closed.statusCode).toBe(200);
    expect(closed.json().ticket.status).toBe('closed');

    const userMsg = await call('POST', `/api/support/tickets/${ticketId}/messages`, bob.token, {
      body: 'after close',
    });
    expect(userMsg.statusCode).toBe(409);
    assertErrorShape(userMsg.json(), 'TICKET_CLOSED');

    const adminReply = await call(
      'POST',
      `/api/admin/support/tickets/${ticketId}/reply`,
      adminToken,
      { body: 'after close' },
    );
    expect(adminReply.statusCode).toBe(409);
    assertErrorShape(adminReply.json(), 'TICKET_CLOSED');

    // 评价校验与更新
    for (const payload of [{ rating: 0 }, { rating: 6 }, { rating: '5' }, { rating: 5, note: 'x' }]) {
      const res = await call('POST', `/api/support/tickets/${ticketId}/rate`, bob.token, payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
    const rated = await call('POST', `/api/support/tickets/${ticketId}/rate`, bob.token, { rating: 5 });
    expect(rated.statusCode).toBe(200);
    expect(rated.json().ticket).toMatchObject({ rating: 5, status: 'closed' });
    const rerated = await call('POST', `/api/support/tickets/${ticketId}/rate`, bob.token, { rating: 4 });
    expect(rerated.statusCode).toBe(200);
    expect(rerated.json().ticket.rating).toBe(4);
  });
});
