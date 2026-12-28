import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertErrorShape,
  authHeader,
  createTestApp,
  loginTelegram,
  makeInitData,
  type AuthedUser,
  type TestContext,
} from './helpers';

describe('认证 / 邀请 / 好友列表 / 通知 / 个人设置', () => {
  let ctx: TestContext;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let carol: AuthedUser;
  let dave: AuthedUser;
  let erin: AuthedUser;
  let frank: AuthedUser;

  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await loginTelegram(ctx, { id: 200001, username: 'alice', first_name: 'Alice', language_code: 'en' });
    bob = await loginTelegram(ctx, { id: 200002, username: 'bob', first_name: 'Bob' }, { ref: alice.inviteCode });
    carol = await loginTelegram(ctx, { id: 200003, username: 'carol', first_name: 'Carol' });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('200：重复登录同一 telegram_id 不重复建号、不更换邀请码与邀请关系', async () => {
    const again = await loginTelegram(ctx, { id: 200002, username: 'bob_new', first_name: 'Bob', last_name: 'New' }, { ref: carol.inviteCode });
    expect(again.body.isNewUser).toBe(false);
    expect(again.userId).toBe(bob.userId);
    expect(again.inviteCode).toBe(bob.inviteCode);
    expect(again.body.user.invitedBy).toBe(alice.userId);
    expect(again.body.inviteBinding.status).toBe('rejected');
    expect(again.body.inviteBinding.reason).toBe('INVITE_ALREADY_BOUND');
    expect(again.body.user.displayName).toBe('Bob New');
  });

  it('200：带 ref 首次注册自动绑定邀请人（INVITE_BOUND），并给邀请人写站内通知', async () => {
    expect(bob.body.isNewUser).toBe(true);
    expect(bob.body.inviteBinding.status).toBe('bound');
    expect(bob.body.inviteBinding.inviterUserId).toBe(alice.userId);
    expect(bob.body.user.invitedBy).toBe(alice.userId);

    const res = await ctx.bundle.app.inject({
      method: 'GET',
      url: '/api/notifications',
      headers: authHeader(alice.token),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.unreadCount).toBe(1);
    expect(body.items).toHaveLength(1);
    expect(body.items[0].type).toBe('friend_joined');
    expect(body.items[0].data.friendUserId).toBe(bob.userId);
    expect(body.items[0].data.friendName).toBe('Bob');
    expect(body.items[0].data.friendUsername).toBe('bob');
    expect(body.items[0].readAt).toBeNull();
  });

  it('200：GET /api/invite/me 返回邀请码、链接、二维码 URL 与统计', async () => {
    const res = await ctx.bundle.app.inject({ method: 'GET', url: '/api/invite/me', headers: authHeader(alice.token) });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(alice.inviteCode);
    expect(body.link).toBe(`https://t.me/hashtoy_bot?startapp=${alice.inviteCode}`);
    expect(body.qrUrl).toBe('/api/invite/qr.svg');
    expect(body.stats).toEqual({ total: 1, active: 1, banned: 0, last7Days: 1 });

    const carolRes = await ctx.bundle.app.inject({ method: 'GET', url: '/api/invite/me', headers: authHeader(carol.token) });
    expect(carolRes.statusCode).toBe(200);
    expect(carolRes.json().stats).toEqual({ total: 0, active: 0, banned: 0, last7Days: 0 });
  });

  it('200：GET /api/invites 返回好友列表（仅授权字段）与分页', async () => {
    const res = await ctx.bundle.app.inject({ method: 'GET', url: '/api/invites', headers: authHeader(alice.token) });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ page: 1, pageSize: 20, total: 1 });
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      userId: bob.userId,
      // 好友列表展示好友当前 Telegram 资料（上一用例中已改名为 Bob New）
      displayName: 'Bob New',
      username: 'bob_new',
      status: 'active',
      channel: 'telegram',
    });
    expect(typeof body.items[0].joinedAt).toBe('string');
    expect(body.items[0]).not.toHaveProperty('telegramId');

    const empty = await ctx.bundle.app.inject({ method: 'GET', url: '/api/invites', headers: authHeader(carol.token) });
    expect(empty.statusCode).toBe(200);
    expect(empty.json().items).toHaveLength(0);
    expect(empty.json().total).toBe(0);
  });

  it('400：GET /api/invites 分页参数非法', async () => {
    for (const qs of ['page=0', 'page=abc', 'pageSize=999', 'pageSize=0']) {
      const res = await ctx.bundle.app.inject({ method: 'GET', url: `/api/invites?${qs}`, headers: authHeader(alice.token) });
      expect(res.statusCode).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
  });

  it('200：GET /api/me 与 PATCH /api/me/settings（通知开关 / 语言 / 昵称）', async () => {
    const meRes = await ctx.bundle.app.inject({ method: 'GET', url: '/api/me', headers: authHeader(alice.token) });
    expect(meRes.statusCode).toBe(200);
    const me = meRes.json();
    expect(me.user.id).toBe(alice.userId);
    expect(me.user.telegramId).toBe(200001);
    expect(me.invite.code).toBe(alice.inviteCode);
    expect(me.invite.stats.total).toBe(1);

    const patchRes = await ctx.bundle.app.inject({
      method: 'PATCH',
      url: '/api/me/settings',
      headers: authHeader(alice.token),
      payload: { notifyOptIn: false, languageCode: 'en', nickname: 'Boss' },
    });
    expect(patchRes.statusCode).toBe(200);
    const updated = patchRes.json().user;
    expect(updated.notifyOptIn).toBe(false);
    expect(updated.languageCode).toBe('en');
    expect(updated.nickname).toBe('Boss');
    expect(updated.displayName).toBe('Boss');

    const clearRes = await ctx.bundle.app.inject({
      method: 'PATCH',
      url: '/api/me/settings',
      headers: authHeader(alice.token),
      payload: { nickname: null },
    });
    expect(clearRes.statusCode).toBe(200);
    expect(clearRes.json().user.nickname).toBeNull();
    expect(clearRes.json().user.displayName).toBe('Alice');

    const restoreRes = await ctx.bundle.app.inject({
      method: 'PATCH',
      url: '/api/me/settings',
      headers: authHeader(alice.token),
      payload: { notifyOptIn: false },
    });
    expect(restoreRes.statusCode).toBe(200);
  });

  it('400：PATCH /api/me/settings 校验空 body、非法昵称、非法语言', async () => {
    const cases: unknown[] = [
      {},
      { nickname: '' },
      { nickname: 'x'.repeat(33) },
      { nickname: 'bad\u0007name' },
      { languageCode: 'fr' },
      { notifyOptIn: 'yes' },
      { unknownField: true },
    ];
    for (const payload of cases) {
      const res = await ctx.bundle.app.inject({
        method: 'PATCH',
        url: '/api/me/settings',
        headers: authHeader(alice.token),
        payload: payload as Record<string, unknown>,
      });
      expect(res.statusCode).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
  });

  it('200：邀请人关闭 notify_opt_in 后，新好友绑定不再产生站内通知', async () => {
    dave = await loginTelegram(ctx, { id: 200004, first_name: 'Dave' }, { ref: alice.inviteCode });
    expect(dave.body.inviteBinding.status).toBe('bound');
    const res = await ctx.bundle.app.inject({ method: 'GET', url: '/api/notifications', headers: authHeader(alice.token) });
    expect(res.statusCode).toBe(200);
    expect(res.json().unreadCount).toBe(1);
    expect(res.json().items).toHaveLength(1);

    const statsRes = await ctx.bundle.app.inject({ method: 'GET', url: '/api/invite/me', headers: authHeader(alice.token) });
    expect(statsRes.statusCode).toBe(200);
    expect(statsRes.json().stats).toEqual({ total: 2, active: 2, banned: 0, last7Days: 2 });
  });

  it('200：POST /api/notifications/read 标记已读（全部 / 指定）', async () => {
    const before = await ctx.bundle.app.inject({ method: 'GET', url: '/api/notifications', headers: authHeader(alice.token) });
    expect(before.json().unreadCount).toBe(1);

    const all = await ctx.bundle.app.inject({ method: 'POST', url: '/api/notifications/read', headers: authHeader(alice.token), payload: {} });
    expect(all.statusCode).toBe(200);
    expect(all.json()).toEqual({ updated: 1, unreadCount: 0 });

    const again = await ctx.bundle.app.inject({ method: 'POST', url: '/api/notifications/read', headers: authHeader(alice.token), payload: { ids: [] } });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual({ updated: 0, unreadCount: 0 });

    const after = await ctx.bundle.app.inject({ method: 'GET', url: '/api/notifications?unreadOnly=true', headers: authHeader(alice.token) });
    expect(after.statusCode).toBe(200);
    expect(after.json().items).toHaveLength(0);
    expect(after.json().unreadCount).toBe(0);
  });

  it('400：POST /api/notifications/read 非法 ids', async () => {
    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/notifications/read',
      headers: authHeader(alice.token),
      payload: { ids: ['not-a-uuid'] },
    });
    expect(res.statusCode).toBe(400);
    assertErrorShape(res.json(), 'VALIDATION_ERROR');
  });

  it('200：无效 ref（格式错误 / 不存在）被忽略且正常注册', async () => {
    const invalidFormat = await loginTelegram(ctx, { id: 200010, first_name: 'FormatBad' }, { ref: 'bad!' });
    expect(invalidFormat.body.isNewUser).toBe(true);
    expect(invalidFormat.body.inviteBinding).toMatchObject({ status: 'ignored', reason: 'INVITE_NOT_FOUND' });
    expect(invalidFormat.body.user.invitedBy).toBeNull();

    erin = await loginTelegram(ctx, { id: 200011, first_name: 'Erin' }, { ref: 'ZZZZ9999' });
    expect(erin.body.isNewUser).toBe(true);
    expect(erin.body.inviteBinding).toMatchObject({ status: 'ignored', reason: 'INVITE_NOT_FOUND' });
    expect(erin.body.user.invitedBy).toBeNull();

    const me = await ctx.bundle.app.inject({ method: 'GET', url: '/api/me', headers: authHeader(erin.token) });
    expect(me.statusCode).toBe(200);
    expect(me.json().invite.stats.total).toBe(0);
  });

  it('200：自邀（使用自己的邀请码）被拒且不建立绑定', async () => {
    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/auth/telegram',
      payload: { initData: makeInitData({ id: 200001, username: 'alice', first_name: 'Alice' }), ref: alice.inviteCode },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.isNewUser).toBe(false);
    expect(body.inviteBinding).toMatchObject({ status: 'rejected', reason: 'INVITE_SELF_NOT_ALLOWED' });
    expect(body.user.invitedBy).toBeNull();
  });

  it('200：循环绑定（A 接受 B 的邀请，而 B 已由 A 邀请）被拒', async () => {
    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/auth/telegram',
      payload: {
        initData: makeInitData({ id: 200001, username: 'alice', first_name: 'Alice' }),
        ref: bob.inviteCode,
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().inviteBinding).toMatchObject({ status: 'rejected', reason: 'INVITE_CYCLE_DETECTED' });
    expect(res.json().user.invitedBy).toBeNull();
  });

  it('200：POST /api/invite/bind 显式绑定成功并计入好友列表', async () => {
    const res = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/invite/bind',
      headers: authHeader(erin.token),
      payload: { code: carol.inviteCode.toLowerCase(), channel: 'share_link' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.binding).toMatchObject({ status: 'bound', inviterUserId: carol.userId });
    expect(body.user.invitedBy).toBe(carol.userId);
    expect(body.user.inviteBoundAt).toBeTruthy();

    const carolFriends = await ctx.bundle.app.inject({ method: 'GET', url: '/api/invites', headers: authHeader(carol.token) });
    expect(carolFriends.statusCode).toBe(200);
    expect(carolFriends.json().total).toBe(1);
    expect(carolFriends.json().items[0]).toMatchObject({ userId: erin.userId, channel: 'share_link' });

    const carolMe = await ctx.bundle.app.inject({ method: 'GET', url: '/api/invite/me', headers: authHeader(carol.token) });
    expect(carolMe.statusCode).toBe(200);
    expect(carolMe.json().stats).toEqual({ total: 1, active: 1, banned: 0, last7Days: 1 });
  });

  it('409 / 404 / 400：POST /api/invite/bind 重复绑定、无效邀请码、自邀、缺参', async () => {
    const dup = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/invite/bind',
      headers: authHeader(erin.token),
      payload: { code: alice.inviteCode },
    });
    expect(dup.statusCode).toBe(409);
    assertErrorShape(dup.json(), 'INVITE_ALREADY_BOUND');

    const missing = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/invite/bind',
      headers: authHeader(erin.token),
      payload: { code: 'NOPE1234' },
    });
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'INVITE_NOT_FOUND');

    const badFormat = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/invite/bind',
      headers: authHeader(erin.token),
      payload: { code: 'no' },
    });
    expect(badFormat.statusCode).toBe(404);
    assertErrorShape(badFormat.json(), 'INVITE_NOT_FOUND');

    const badBody = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/invite/bind',
      headers: authHeader(erin.token),
      payload: { channel: 'telegram' },
    });
    expect(badBody.statusCode).toBe(400);
    assertErrorShape(badBody.json(), 'VALIDATION_ERROR');

    frank = await loginTelegram(ctx, { id: 200012, first_name: 'Frank' });
    const selfBind = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/invite/bind',
      headers: authHeader(frank.token),
      payload: { code: frank.inviteCode },
    });
    expect(selfBind.statusCode).toBe(409);
    assertErrorShape(selfBind.json(), 'INVITE_SELF_NOT_ALLOWED');
  });

  it('200：GET /api/invite/qr.svg 与 qr.png 返回真实二维码图像', async () => {
    const svg = await ctx.bundle.app.inject({ method: 'GET', url: '/api/invite/qr.svg', headers: authHeader(alice.token) });
    expect(svg.statusCode).toBe(200);
    expect(svg.headers['content-type']).toContain('image/svg+xml');
    expect(svg.body).toContain('<svg');

    const png = await ctx.bundle.app.inject({ method: 'GET', url: '/api/invite/qr.png', headers: authHeader(alice.token) });
    expect(png.statusCode).toBe(200);
    expect(png.headers['content-type']).toContain('image/png');
    expect(png.rawPayload.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  });

  it('401：所有受保护接口缺少或伪造 token 均被拒绝', async () => {
    const endpoints: Array<[string, string, Record<string, unknown>?]> = [
      ['GET', '/api/me'],
      ['PATCH', '/api/me/settings', { notifyOptIn: true }],
      ['GET', '/api/invite/me'],
      ['GET', '/api/invite/qr.svg'],
      ['GET', '/api/invite/qr.png'],
      ['GET', '/api/invites'],
      ['POST', '/api/invite/bind', { code: 'ABCDEFGH' }],
      ['GET', '/api/notifications'],
      ['POST', '/api/notifications/read', {}],
      ['POST', '/api/auth/logout'],
    ];
    for (const [method, url, payload] of endpoints) {
      const noAuth = await ctx.bundle.app.inject({
        method: method as 'GET',
        url,
        ...(payload ? { payload } : {}),
      });
      expect(noAuth.statusCode, `${method} ${url} without token`).toBe(401);
      assertErrorShape(noAuth.json(), 'UNAUTHORIZED');

      const badAuth = await ctx.bundle.app.inject({
        method: method as 'GET',
        url,
        headers: authHeader('this-is-not-a-valid-session-token-value'),
        ...(payload ? { payload } : {}),
      });
      expect(badAuth.statusCode, `${method} ${url} with bad token`).toBe(401);
      assertErrorShape(badAuth.json(), 'UNAUTHORIZED');
    }
  });

  it('204 / 401：注销后会话立即失效（可吊销）', async () => {
    const temp = await loginTelegram(ctx, { id: 200099, first_name: 'Temp' });
    const logout = await ctx.bundle.app.inject({ method: 'POST', url: '/api/auth/logout', headers: authHeader(temp.token) });
    expect(logout.statusCode).toBe(204);
    const me = await ctx.bundle.app.inject({ method: 'GET', url: '/api/me', headers: authHeader(temp.token) });
    expect(me.statusCode).toBe(401);
    assertErrorShape(me.json(), 'UNAUTHORIZED');
  });
});
