import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admins,
  auditLogs,
  campaignParticipations,
  campaigns,
  featureFlags,
  messageDispatches,
  messageTemplates,
  notifications,
  pointAccounts,
  pointLedger,
  userCosmetics,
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

const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
const HOUR = 60 * 60 * 1000;

describe('V0.5 M4-B11 活动配置与消息自动化（v05.campaigns）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let carol: AuthedUser;
  let nextTelegramId = 470000;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `cp${id}`, first_name: `Cp${id}` };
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
      .where(eq(featureFlags.key, 'v05.campaigns'));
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
      const username = `cp_${role}`;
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
    carol = await loginTelegram(ctx, newUser());
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('flag 默认关闭：活动与消息自动化接口均 403 FEATURE_DISABLED', async () => {
    await setFlag(false);
    const cases: Array<['GET' | 'POST' | 'PATCH', string, string | undefined, object | undefined]> = [
      ['GET', '/api/campaigns', alice.token, undefined],
      ['POST', '/api/campaigns/spring_week/join', alice.token, undefined],
      ['GET', '/api/admin/campaigns', adminToken, undefined],
      ['POST', '/api/admin/campaigns', adminToken, { code: 'x' }],
      ['PATCH', '/api/admin/campaigns/x', adminToken, { enabled: true }],
      ['GET', '/api/admin/notifications/templates', adminToken, undefined],
      ['POST', '/api/admin/notifications/templates', adminToken, { code: 'x' }],
      ['POST', '/api/admin/notifications/dispatch', adminToken, { templateCode: 'x' }],
    ];
    for (const [method, url, token, payload] of cases) {
      const res = await call(method, url, token, payload);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(res.json(), 'FEATURE_DISABLED');
    }
  });

  it('未登录 401；跨身份 401；viewer 只读且写被拒并审计', async () => {
    await setFlag(true);
    expect((await call('GET', '/api/campaigns')).statusCode).toBe(401);
    expect((await call('GET', '/api/campaigns', adminToken)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/campaigns')).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/campaigns', alice.token)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/notifications/templates', alice.token)).statusCode).toBe(401);

    expect((await call('GET', '/api/admin/campaigns', viewerToken)).statusCode).toBe(200);
    expect((await call('GET', '/api/admin/notifications/templates', viewerToken)).statusCode).toBe(200);

    const create = await call('POST', '/api/admin/campaigns', viewerToken, {
      code: 'viewer_campaign',
      name: 'Viewer',
      startsAt: iso(-HOUR),
      endsAt: iso(HOUR),
    });
    expect(create.statusCode).toBe(403);
    assertErrorShape(create.json(), 'ADMIN_FORBIDDEN');

    const patch = await call('PATCH', '/api/admin/campaigns/viewer_campaign', viewerToken, { enabled: true });
    expect(patch.statusCode).toBe(403);

    const template = await call('POST', '/api/admin/notifications/templates', viewerToken, {
      code: 'viewer_tpl',
      titleKey: 't',
      body: 'b',
    });
    expect(template.statusCode).toBe(403);

    const dispatch = await call('POST', '/api/admin/notifications/dispatch', viewerToken, {
      templateCode: 'viewer_tpl',
      idempotencyKey: 'viewer-key',
    });
    expect(dispatch.statusCode).toBe(403);

    expect((await auditActions('admin.campaign.write_denied')).length).toBeGreaterThanOrEqual(2);
    expect((await auditActions('admin.notification.write_denied')).length).toBeGreaterThanOrEqual(2);
    expect(
      (await ctx.bundle.db.select().from(campaigns).where(eq(campaigns.code, 'viewer_campaign'))).length,
    ).toBe(0);
  });

  it('管理员创建活动：校验时间窗/负奖励/未知装饰键/多余资金字段；审计与重复 409', async () => {
    const invalidWindow = await call('POST', '/api/admin/campaigns', operatorToken, {
      code: 'bad_window',
      name: 'Bad',
      startsAt: iso(HOUR),
      endsAt: iso(-HOUR),
    });
    expect(invalidWindow.statusCode).toBe(400);
    assertErrorShape(invalidWindow.json(), 'VALIDATION_ERROR');

    const negative = await call('POST', '/api/admin/campaigns', operatorToken, {
      code: 'bad_reward',
      name: 'Bad',
      startsAt: iso(-HOUR),
      endsAt: iso(HOUR),
      rewardHp: -1,
    });
    expect(negative.statusCode).toBe(400);

    const cashField = await call('POST', '/api/admin/campaigns', operatorToken, {
      code: 'cash_campaign',
      name: 'Cash',
      startsAt: iso(-HOUR),
      endsAt: iso(HOUR),
      cashPrize: 100,
    });
    expect(cashField.statusCode).toBe(400);
    assertErrorShape(cashField.json(), 'VALIDATION_ERROR');

    const unknownCosmetic = await call('POST', '/api/admin/campaigns', operatorToken, {
      code: 'bad_cosmetic',
      name: 'Bad cosmetic',
      startsAt: iso(-HOUR),
      endsAt: iso(HOUR),
      rewardCosmeticCode: 'frame_does_not_exist',
    });
    expect(unknownCosmetic.statusCode).toBe(400);

    const created = await call('POST', '/api/admin/campaigns', operatorToken, {
      code: 'spring_week',
      name: 'Spring Week',
      startsAt: iso(-HOUR),
      endsAt: iso(HOUR),
      rewardHp: 5,
      rewardXp: 10,
      rewardCosmeticCode: 'avatar_nova',
    });
    expect(created.statusCode).toBe(201);
    const campaign = created.json().campaign;
    expect(campaign).toMatchObject({
      code: 'spring_week',
      name: 'Spring Week',
      enabled: false,
      status: 'active',
      rewardHp: 5,
      rewardXp: 10,
      rewardCosmeticCode: 'avatar_nova',
      participantCount: 0,
      claimedCount: 0,
    });

    const dup = await call('POST', '/api/admin/campaigns', operatorToken, {
      code: 'spring_week',
      name: 'Again',
      startsAt: iso(-HOUR),
      endsAt: iso(HOUR),
    });
    expect(dup.statusCode).toBe(409);

    const audits = await auditActions('admin.campaign.created');
    expect(audits.some((a) => a.targetId === 'spring_week' && a.actorType === 'admin')).toBe(true);

    // 未启用时用户列表不可见
    const listDisabled = await call('GET', '/api/campaigns', alice.token);
    expect(listDisabled.statusCode).toBe(200);
    expect(listDisabled.json().items.some((i: { code: string }) => i.code === 'spring_week')).toBe(false);

    // 启用 + 创建 upcoming/ended/disabled 对照
    const enabled = await call('PATCH', '/api/admin/campaigns/spring_week', operatorToken, { enabled: true });
    expect(enabled.statusCode).toBe(200);
    expect(enabled.json().campaign.enabled).toBe(true);
    expect((await auditActions('admin.campaign.updated')).some((a) => a.targetId === 'spring_week')).toBe(true);

    for (const [code, startsAt, endsAt, enabledFlag] of [
      ['future_event', iso(HOUR), iso(2 * HOUR), true],
      ['past_event', iso(-2 * HOUR), iso(-HOUR), true],
      ['hidden_event', iso(-HOUR), iso(HOUR), false],
    ] as const) {
      const res = await call('POST', '/api/admin/campaigns', adminToken, {
        code,
        name: code,
        startsAt,
        endsAt,
        enabled: enabledFlag,
      });
      expect(res.statusCode).toBe(201);
    }
  });

  it('用户活动列表只含 enabled 活动，状态按时间计算', async () => {
    const res = await call('GET', '/api/campaigns', alice.token);
    expect(res.statusCode).toBe(200);
    const items = res.json().items as Array<{ code: string; status: string; joined: boolean }>;
    const byCode = new Map(items.map((i) => [i.code, i]));
    expect(byCode.has('hidden_event')).toBe(false);
    expect(byCode.get('spring_week')).toMatchObject({ status: 'active', joined: false });
    expect(byCode.get('future_event')).toMatchObject({ status: 'upcoming', joined: false });
    expect(byCode.get('past_event')).toMatchObject({ status: 'ended', joined: false });
  });

  it('参与活动：发固定 HP/XP/装饰且账本幂等；重复参与 409；过期/未开始/未启用拒领', async () => {
    const join = await call('POST', '/api/campaigns/spring_week/join', alice.token);
    expect(join.statusCode).toBe(200);
    const body = join.json();
    expect(body.campaign).toMatchObject({ code: 'spring_week', joined: true });
    expect(body.campaign.claimedAt).toBeTruthy();
    expect(body.granted).toEqual({ hp: 5, xp: 10, cosmeticCode: 'avatar_nova' });
    expect(body.points).toMatchObject({ hp: 5, xp: 10 });

    const ledger = await ctx.bundle.db
      .select()
      .from(pointLedger)
      .where(eq(pointLedger.userId, alice.userId));
    const entries = ledger.filter((l) => l.refType === 'campaign' && l.refId === 'spring_week');
    expect(entries.map((e) => e.idempotencyKey).sort()).toEqual([
      'campaign:spring_week:HP',
      'campaign:spring_week:XP',
    ]);
    expect(entries.find((e) => e.currency === 'HP')?.delta).toBe(5);
    expect(entries.find((e) => e.currency === 'XP')?.delta).toBe(10);
    expect(entries.every((e) => e.reason === 'campaign_reward')).toBe(true);

    const owned = await ctx.bundle.db
      .select()
      .from(userCosmetics)
      .where(and(eq(userCosmetics.userId, alice.userId), eq(userCosmetics.cosmeticCode, 'avatar_nova')));
    expect(owned.length).toBe(1);

    const participation = await ctx.bundle.db
      .select()
      .from(campaignParticipations)
      .where(
        and(eq(campaignParticipations.userId, alice.userId), eq(campaignParticipations.campaignId, 'spring_week')),
      );
    expect(participation.length).toBe(1);

    const again = await call('POST', '/api/campaigns/spring_week/join', alice.token);
    expect(again.statusCode).toBe(409);
    assertErrorShape(again.json(), 'CAMPAIGN_ALREADY_JOINED');
    const ledgerAfter = await ctx.bundle.db
      .select()
      .from(pointLedger)
      .where(eq(pointLedger.userId, alice.userId));
    expect(ledgerAfter.length).toBe(ledger.length);

    for (const code of ['future_event', 'past_event', 'hidden_event']) {
      const res = await call('POST', `/api/campaigns/${code}/join`, alice.token);
      expect(res.statusCode, code).toBe(403);
      assertErrorShape(res.json(), 'CAMPAIGN_INACTIVE');
    }
    const missing = await call('POST', '/api/campaigns/does_not_exist/join', alice.token);
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'CAMPAIGN_NOT_FOUND');

    // 管理员列表统计真实参与数
    const adminList = await call('GET', '/api/admin/campaigns', viewerToken);
    expect(adminList.statusCode).toBe(200);
    const item = adminList.json().items.find((i: { code: string }) => i.code === 'spring_week');
    expect(item).toMatchObject({ participantCount: 1, claimedCount: 1 });
  });

  it('消息模板：创建/重复 409/非法筛选 400/审计', async () => {
    const bad = await call('POST', '/api/admin/notifications/templates', operatorToken, {
      code: 'bad_filter',
      titleKey: 'notice.title',
      body: 'hello',
      audienceFilter: { levelMin: 5, levelMax: 2 },
    });
    expect(bad.statusCode).toBe(400);

    const emptyBody = await call('POST', '/api/admin/notifications/templates', operatorToken, {
      code: 'empty_body',
      titleKey: 'notice.title',
      body: '   ',
    });
    expect(emptyBody.statusCode).toBe(400);

    const created = await call('POST', '/api/admin/notifications/templates', operatorToken, {
      code: 'notice_level',
      titleKey: 'notice.title',
      body: 'Hello from operations',
      audienceFilter: { levelMin: 2 },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().template).toMatchObject({
      code: 'notice_level',
      titleKey: 'notice.title',
      body: 'Hello from operations',
      audienceFilter: { levelMin: 2 },
    });

    const dup = await call('POST', '/api/admin/notifications/templates', operatorToken, {
      code: 'notice_level',
      titleKey: 'x',
      body: 'y',
    });
    expect(dup.statusCode).toBe(409);
    assertErrorShape(dup.json(), 'TEMPLATE_ALREADY_EXISTS');

    const listed = await call('GET', '/api/admin/notifications/templates', viewerToken);
    expect(listed.statusCode).toBe(200);
    expect(listed.json().items.some((t: { code: string }) => t.code === 'notice_level')).toBe(true);
    expect((await auditActions('admin.notification_template.created')).length).toBeGreaterThanOrEqual(1);
  });

  it('消息派发：尊重 notify_opt_in 与等级筛选；同 idempotencyKey 409 不重复写；审计', async () => {
    // 设置等级：alice=3(opt-in), bob=3(opt-in), carol=1(opt-in)
    for (const [userId, level] of [
      [alice.userId, 3],
      [bob.userId, 3],
      [carol.userId, 1],
    ] as const) {
      await ctx.bundle.db
        .insert(pointAccounts)
        .values({ userId, hpBalance: 0, xp: 0, level })
        .onConflictDoUpdate({ target: pointAccounts.userId, set: { level } });
    }

    const first = await call('POST', '/api/admin/notifications/dispatch', operatorToken, {
      templateCode: 'notice_level',
      idempotencyKey: 'dispatch-1',
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().dispatch).toMatchObject({
      templateCode: 'notice_level',
      idempotencyKey: 'dispatch-1',
      total: 2,
      enqueuedCount: 2,
      skippedCount: 0,
    });

    const sent = await ctx.bundle.db
      .select()
      .from(notifications)
      .where(eq(notifications.type, 'campaign_notice'));
    expect(sent.map((n) => n.userId).sort()).toEqual([alice.userId, bob.userId].sort());
    const payload = sent.find((n) => n.userId === alice.userId)!.data as Record<string, unknown>;
    expect(payload).toMatchObject({
      templateCode: 'notice_level',
      titleKey: 'notice.title',
      body: 'Hello from operations',
    });

    // bob 关闭通知后：total 仍 2，enqueued 1，skipped 1
    await ctx.bundle.db.update(users).set({ notifyOptIn: false }).where(eq(users.id, bob.userId));
    const second = await call('POST', '/api/admin/notifications/dispatch', adminToken, {
      templateCode: 'notice_level',
      idempotencyKey: 'dispatch-2',
    });
    expect(second.statusCode).toBe(200);
    expect(second.json().dispatch).toMatchObject({ total: 2, enqueuedCount: 1, skippedCount: 1 });
    const sentAfter = await ctx.bundle.db
      .select()
      .from(notifications)
      .where(eq(notifications.type, 'campaign_notice'));
    expect(sentAfter.length).toBe(3);
    expect(sentAfter.filter((n) => n.userId === bob.userId).length).toBe(1);

    // 相同 idempotencyKey 再次派发 → 409，通知数与批次不增
    const replay = await call('POST', '/api/admin/notifications/dispatch', operatorToken, {
      templateCode: 'notice_level',
      idempotencyKey: 'dispatch-2',
    });
    expect(replay.statusCode).toBe(409);
    assertErrorShape(replay.json(), 'IDEMPOTENCY_CONFLICT');
    const sentReplay = await ctx.bundle.db
      .select()
      .from(notifications)
      .where(eq(notifications.type, 'campaign_notice'));
    expect(sentReplay.length).toBe(3);
    const dispatches = await ctx.bundle.db.select().from(messageDispatches);
    expect(dispatches.length).toBe(2);

    const unknown = await call('POST', '/api/admin/notifications/dispatch', operatorToken, {
      templateCode: 'missing_template',
      idempotencyKey: 'dispatch-3',
    });
    expect(unknown.statusCode).toBe(404);
    assertErrorShape(unknown.json(), 'TEMPLATE_NOT_FOUND');

    // targetFilter 与模板筛选合并后矛盾 → 400
    const conflictFilter = await call('POST', '/api/admin/notifications/dispatch', operatorToken, {
      templateCode: 'notice_level',
      idempotencyKey: 'dispatch-4',
      targetFilter: { levelMax: 1 },
    });
    expect(conflictFilter.statusCode).toBe(400);

    const audits = await auditActions('admin.notification.dispatched');
    expect(audits.length).toBe(2);
    const meta = audits.find((a) => (a.meta as Record<string, unknown>).idempotencyKey === 'dispatch-2')!
      .meta as Record<string, unknown>;
    expect(meta).toMatchObject({ total: 2, enqueuedCount: 1, skippedCount: 1 });

    const templates = await ctx.bundle.db.select().from(messageTemplates);
    expect(templates.length).toBe(1);
    const [count] = await ctx.bundle.db
      .select({ c: sql<number>`count(*)::int` })
      .from(notifications);
    expect(Number(count?.c)).toBe(3);
  });
});
