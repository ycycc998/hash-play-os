import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import {
  admins,
  auditLogs,
  featureFlags,
  notifications,
  pointAccounts,
  pointLedger,
  rewardItems,
  rewardRedemptions,
  userCosmetics,
} from '@hash-play/database';
import {
  assertErrorShape,
  authHeader,
  createTestApp,
  loginTelegram,
  TEST_ADMIN_PASSWORD,
  TEST_ADMIN_USERNAME,
  type AuthedUser,
  type TestContext,
} from './helpers';

describe('M4-B07 内部虚拟权益兑换 API（真实 PGlite）', () => {
  let ctx: TestContext;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let carol: AuthedUser;
  let dave: AuthedUser;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let viewerId: string;
  let operatorId: string;

  const call = (
    method: 'GET' | 'POST' | 'PATCH',
    url: string,
    token?: string,
    payload?: Record<string, unknown>,
  ) =>
    ctx.bundle.app.inject({
      method,
      url,
      headers: token ? authHeader(token) : {},
      ...(payload === undefined ? {} : { payload }),
    });

  async function adjustHp(token: string, userId: string, delta: number) {
    const res = await call('POST', '/api/admin/points/adjust', token, {
      userId,
      currency: 'HP',
      delta,
      reason: 'rewards test seed',
    });
    expect(res.statusCode, res.body).toBe(200);
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await loginTelegram(ctx, { id: 970001, first_name: 'Alice' });
    bob = await loginTelegram(ctx, { id: 970002, first_name: 'Bob' });
    carol = await loginTelegram(ctx, { id: 970003, first_name: 'Carol' });
    dave = await loginTelegram(ctx, { id: 970004, first_name: 'Dave' });

    const login = await call('POST', '/api/admin/login', undefined, {
      username: TEST_ADMIN_USERNAME,
      password: TEST_ADMIN_PASSWORD,
    });
    adminToken = login.json().token;
    const [root] = await ctx.bundle.db
      .select()
      .from(admins)
      .where(eq(admins.username, TEST_ADMIN_USERNAME));
    for (const role of ['operator', 'viewer'] as const) {
      const [row] = await ctx.bundle.db
        .insert(admins)
        .values({ username: `rew_${role}`, role, passwordHash: root!.passwordHash })
        .returning();
      const res = await call('POST', '/api/admin/login', undefined, {
        username: `rew_${role}`,
        password: TEST_ADMIN_PASSWORD,
      });
      if (role === 'operator') {
        operatorToken = res.json().token;
        operatorId = row!.id;
      } else {
        viewerToken = res.json().token;
        viewerId = row!.id;
      }
    }
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('0011_v04_rewards.sql 幂等重复执行不重复种子', async () => {
    const raw = (ctx.bundle.db as unknown as { $client: { exec: (s: string) => Promise<unknown> } }).$client;
    const migrationSql = readFileSync(
      join(process.cwd(), 'database', 'migrations', '0011_v04_rewards.sql'),
      'utf8',
    );
    await raw.exec(migrationSql);
    await raw.exec(migrationSql);
    const items = await ctx.bundle.db.select().from(rewardItems);
    expect(items).toHaveLength(4);
    expect(items.map((i) => i.code).sort()).toEqual([
      'reward_avatar_nova',
      'reward_event_pass_weekly',
      'reward_frame_bronze',
      'reward_title_veteran',
    ]);
    expect(items.every((i) => ['cosmetic', 'title', 'event_pass'].includes(i.grantType))).toBe(true);
    expect(items.every((i) => i.costHp > 0)).toBe(true);
    expect(await ctx.bundle.db.select().from(rewardRedemptions)).toHaveLength(0);
  });

  it('flag 默认关闭；未批准开启/使用返回 FEATURE_APPROVAL_REQUIRED；批准后开启；鉴权隔离', async () => {
    for (const [method, url, payload] of [
      ['GET', '/api/rewards', undefined],
      ['GET', '/api/rewards/history', undefined],
      ['POST', '/api/rewards/reward_avatar_nova/redeem', { idempotencyKey: 'closed' }],
    ] as const) {
      expect((await call(method, url, undefined, payload)).statusCode).toBe(401);
      expect((await call(method, url, adminToken, payload)).statusCode).toBe(401);
      const denied = await call(method, url, alice.token, payload);
      expect(denied.statusCode).toBe(403);
      assertErrorShape(denied.json(), 'FEATURE_DISABLED');
    }
    expect((await call('GET', '/api/admin/rewards', alice.token)).statusCode).toBe(401);
    // 管理端只读/列表不受业务 flag 门禁，便于在功能关闭时配置。
    const adminList = await call('GET', '/api/admin/rewards', viewerToken);
    expect(adminList.statusCode, adminList.body).toBe(200);
    expect(adminList.json().items).toHaveLength(4);

    const deniedEnable = await call('PATCH', '/api/admin/features/v04.rewards', adminToken, { enabled: true });
    expect(deniedEnable.statusCode).toBe(403);
    assertErrorShape(deniedEnable.json(), 'FEATURE_APPROVAL_REQUIRED');
    const deniedLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.feature.write_denied'));
    expect(deniedLogs.some((l) => l.targetId === 'v04.rewards' && l.meta?.reason === 'FEATURE_APPROVAL_REQUIRED')).toBe(true);

    // 模拟配置不一致（enabled=true 但无批准）：仍必须拒绝使用。
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled: true })
      .where(eq(featureFlags.key, 'v04.rewards'));
    const unapprovedList = await call('GET', '/api/rewards', alice.token);
    expect(unapprovedList.statusCode).toBe(403);
    assertErrorShape(unapprovedList.json(), 'FEATURE_APPROVAL_REQUIRED');
    const unapprovedRedeem = await call('POST', '/api/rewards/reward_avatar_nova/redeem', alice.token, {
      idempotencyKey: 'unapproved',
    });
    expect(unapprovedRedeem.statusCode).toBe(403);
    assertErrorShape(unapprovedRedeem.json(), 'FEATURE_APPROVAL_REQUIRED');
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled: false })
      .where(eq(featureFlags.key, 'v04.rewards'));

    const approve = await call('POST', '/api/admin/features/v04.rewards/approve', adminToken, {});
    expect(approve.statusCode, approve.body).toBe(200);
    expect(approve.json().feature).toMatchObject({ enabled: false, approvedBy: expect.any(String), approvedAt: expect.any(String) });
    const enabled = await call('PATCH', '/api/admin/features/v04.rewards', adminToken, { enabled: true });
    expect(enabled.statusCode, enabled.body).toBe(200);
    expect(enabled.json().feature.enabled).toBe(true);
  });

  it('GET /api/rewards 返回虚拟非现金权益目录与非现金标注', async () => {
    const res = await call('GET', '/api/rewards', alice.token);
    expect(res.statusCode, res.body).toBe(200);
    const items = res.json().items as Array<Record<string, unknown>>;
    expect(items.map((i) => i.code)).toEqual([
      'reward_avatar_nova',
      'reward_frame_bronze',
      'reward_title_veteran',
      'reward_event_pass_weekly',
    ]);
    for (const item of items) {
      expect(item).toMatchObject({ enabled: true, nonCash: true, transferable: false, redeemedByMe: 0 });
      expect(typeof item.costHp).toBe('number');
      expect(['cosmetic', 'title', 'event_pass']).toContain(item.grantType);
    }
    expect(items.find((i) => i.code === 'reward_event_pass_weekly')).toMatchObject({
      stock: 100,
      perUserLimit: 1,
    });
    const serialized = JSON.stringify(res.json());
    expect(serialized).not.toMatch(/提现|兑换现金|充值|下注|赔率|奖金/);
    expect(serialized).not.toMatch(/"(cashValue|withdrawable|voucherCode|cryptoAddress)"/i);
  });

  it('HP 不足 400 INSUFFICIENT_POINTS 不扣款；不存在/参数非法校验', async () => {
    const poor = await call('POST', '/api/rewards/reward_avatar_nova/redeem', alice.token, {
      idempotencyKey: 'alice-broke',
    });
    expect(poor.statusCode, poor.body).toBe(400);
    assertErrorShape(poor.json(), 'INSUFFICIENT_POINTS');
    const me = await call('GET', '/api/points/me', alice.token);
    expect(me.json()).toMatchObject({ hp: 0, xp: 0, level: 1 });
    expect(await ctx.bundle.db.select().from(rewardRedemptions)).toHaveLength(0);
    expect(await ctx.bundle.db.select().from(userCosmetics)).toHaveLength(0);

    const missing = await call('POST', '/api/rewards/nope_0/redeem', alice.token, { idempotencyKey: 'x' });
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'REWARD_NOT_FOUND');

    for (const [url, payload] of [
      ['/api/rewards/reward_avatar_nova/redeem', {}],
      ['/api/rewards/reward_avatar_nova/redeem', { idempotencyKey: '' }],
      ['/api/rewards/reward_avatar_nova/redeem', { idempotencyKey: 'x', extra: 1 }],
      ['/api/rewards/Bad-Code/redeem', { idempotencyKey: 'x' }],
    ] as const) {
      const bad = await call('POST', url, alice.token, payload as Record<string, unknown>);
      expect(bad.statusCode, `${url} ${JSON.stringify(payload)}`).toBe(400);
      assertErrorShape(bad.json(), 'VALIDATION_ERROR');
    }
  });

  it('兑换 cosmetic：扣 HP 不动 XP、写账本/记录/装饰/通知；幂等重试与 key 冲突', async () => {
    await adjustHp(adminToken, alice.userId, 200);
    expect((await call('GET', '/api/points/me', alice.token)).json()).toMatchObject({ hp: 200, xp: 0, level: 1 });

    const res = await call('POST', '/api/rewards/reward_avatar_nova/redeem', alice.token, {
      idempotencyKey: 'alice-avatar-1',
    });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      redemption: {
        rewardCode: 'reward_avatar_nova',
        costHp: 20,
        grantType: 'cosmetic',
        grantRef: 'avatar_nova',
        status: 'completed',
        idempotencyKey: 'alice-avatar-1',
      },
      points: { hp: 180, xp: 0, level: 1 },
      granted: { grantType: 'cosmetic', grantRef: 'avatar_nova', cosmeticCode: 'avatar_nova' },
      replayed: false,
    });
    expect(typeof body.redemption.id).toBe('string');
    expect(typeof body.redemption.createdAt).toBe('string');

    const account = (await ctx.bundle.db.select().from(pointAccounts).where(eq(pointAccounts.userId, alice.userId)))[0];
    expect(account).toMatchObject({ hpBalance: 180, xp: 0, level: 1 });

    const ledger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, alice.userId));
    const debit = ledger.find((l) => l.idempotencyKey === 'reward_redeem:alice-avatar-1:HP');
    expect(debit).toMatchObject({
      currency: 'HP',
      delta: -20,
      reason: 'reward_redeem',
      refType: 'reward_redemption',
      refId: body.redemption.id,
    });
    expect(ledger.filter((l) => l.currency === 'XP')).toHaveLength(0);

    const owned = await ctx.bundle.db
      .select()
      .from(userCosmetics)
      .where(and(eq(userCosmetics.userId, alice.userId), eq(userCosmetics.cosmeticCode, 'avatar_nova')));
    expect(owned).toHaveLength(1);

    const notices = await ctx.bundle.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, alice.userId), eq(notifications.type, 'reward_redeemed')));
    expect(notices).toHaveLength(1);
    expect(notices[0].data).toMatchObject({
      redemptionId: body.redemption.id,
      rewardCode: 'reward_avatar_nova',
      costHp: 20,
      grantType: 'cosmetic',
      grantRef: 'avatar_nova',
    });

    const list = await call('GET', '/api/rewards', alice.token);
    expect(list.json().items.find((i: { code: string }) => i.code === 'reward_avatar_nova')).toMatchObject({
      redeemedByMe: 1,
      stock: null,
    });
    const history = await call('GET', '/api/rewards/history', alice.token);
    expect(history.statusCode, history.body).toBe(200);
    expect(history.json()).toMatchObject({ page: 1, pageSize: 20, total: 1 });
    expect(history.json().items[0]).toMatchObject({ id: body.redemption.id, rewardCode: 'reward_avatar_nova' });

    // 同 key 重试：返回同一记录且不重复扣 HP / 发装饰 / 写通知。
    const replay = await call('POST', '/api/rewards/reward_avatar_nova/redeem', alice.token, {
      idempotencyKey: 'alice-avatar-1',
    });
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json().replayed).toBe(true);
    expect(replay.json().redemption.id).toBe(body.redemption.id);
    expect(replay.json().points.hp).toBe(180);
    expect(
      (await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, alice.userId))).filter(
        (l) => l.idempotencyKey.startsWith('reward_redeem:'),
      ),
    ).toHaveLength(1);
    expect(
      (await ctx.bundle.db.select().from(rewardRedemptions).where(eq(rewardRedemptions.userId, alice.userId))),
    ).toHaveLength(1);
    expect(await ctx.bundle.db.select().from(userCosmetics)).toHaveLength(1);
    expect(
      (await ctx.bundle.db.select().from(notifications).where(eq(notifications.userId, alice.userId))).filter(
        (n) => n.type === 'reward_redeemed',
      ),
    ).toHaveLength(1);

    // 同 key 改兑另一个权益：409，不扣款。
    const conflict = await call('POST', '/api/rewards/reward_frame_bronze/redeem', alice.token, {
      idempotencyKey: 'alice-avatar-1',
    });
    expect(conflict.statusCode).toBe(409);
    assertErrorShape(conflict.json(), 'IDEMPOTENCY_CONFLICT');
    expect((await call('GET', '/api/points/me', alice.token)).json().hp).toBe(180);
    expect(await ctx.bundle.db.select().from(rewardRedemptions)).toHaveLength(1);
  });

  it('per_user_limit 拦截重复兑换；同 key 并发兑换仅扣一次', async () => {
    const overLimit = await call('POST', '/api/rewards/reward_avatar_nova/redeem', alice.token, {
      idempotencyKey: 'alice-avatar-2',
    });
    expect(overLimit.statusCode).toBe(409);
    assertErrorShape(overLimit.json(), 'REWARD_LIMIT_REACHED');
    expect((await call('GET', '/api/points/me', alice.token)).json().hp).toBe(180);
    expect(await ctx.bundle.db.select().from(rewardRedemptions)).toHaveLength(1);

    await adjustHp(adminToken, bob.userId, 100);
    const [first, second] = await Promise.all([
      call('POST', '/api/rewards/reward_frame_bronze/redeem', bob.token, { idempotencyKey: 'bob-frame-1' }),
      call('POST', '/api/rewards/reward_frame_bronze/redeem', bob.token, { idempotencyKey: 'bob-frame-1' }),
    ]);
    expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
    expect(first.json().redemption.id).toBe(second.json().redemption.id);
    expect([first.json().replayed, second.json().replayed].sort()).toEqual([false, true]);
    expect((await call('GET', '/api/points/me', bob.token)).json()).toMatchObject({ hp: 70, xp: 0, level: 1 });
    const bobLedger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, bob.userId));
    expect(bobLedger.filter((l) => l.idempotencyKey === 'reward_redeem:bob-frame-1:HP')).toHaveLength(1);
    expect(
      await ctx.bundle.db.select().from(rewardRedemptions).where(eq(rewardRedemptions.userId, bob.userId)),
    ).toHaveLength(1);
    expect(
      (await ctx.bundle.db.select().from(userCosmetics).where(eq(userCosmetics.userId, bob.userId))).map(
        (c) => c.cosmeticCode,
      ),
    ).toEqual(['frame_bronze']);

    // 并发不同 key 抢 per_user_limit=1 的 title：仅一次成功，另一次 409。
    await adjustHp(adminToken, carol.userId, 200);
    const [t1, t2] = await Promise.all([
      call('POST', '/api/rewards/reward_title_veteran/redeem', carol.token, { idempotencyKey: 'carol-title-1' }),
      call('POST', '/api/rewards/reward_title_veteran/redeem', carol.token, { idempotencyKey: 'carol-title-2' }),
    ]);
    expect([t1.statusCode, t2.statusCode].sort()).toEqual([200, 409]);
    const denied = [t1, t2].find((r) => r.statusCode === 409)!;
    assertErrorShape(denied.json(), 'REWARD_LIMIT_REACHED');
    const won = [t1, t2].find((r) => r.statusCode === 200)!.json();
    expect(won).toMatchObject({
      redemption: { rewardCode: 'reward_title_veteran', grantType: 'title', grantRef: 'title_veteran' },
      points: { hp: 150, xp: 0, level: 1 },
      granted: { grantType: 'title', grantRef: 'title_veteran', cosmeticCode: null },
      replayed: false,
    });
    expect((await ctx.bundle.db.select().from(pointAccounts).where(eq(pointAccounts.userId, carol.userId)))[0]).toMatchObject({
      hpBalance: 150,
      xp: 0,
    });
    expect(
      await ctx.bundle.db.select().from(rewardRedemptions).where(eq(rewardRedemptions.userId, carol.userId)),
    ).toHaveLength(1);
    expect(
      await ctx.bundle.db.select().from(userCosmetics).where(eq(userCosmetics.userId, carol.userId)),
    ).toHaveLength(0);
  });

  it('event_pass 兑换记录权益；notify_opt_in=false 不写通知；历史分页严格校验', async () => {
    expect((await call('PATCH', '/api/me/settings', carol.token, { notifyOptIn: false })).statusCode).toBe(200);
    const res = await call('POST', '/api/rewards/reward_event_pass_weekly/redeem', carol.token, {
      idempotencyKey: 'carol-pass-1',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      redemption: { rewardCode: 'reward_event_pass_weekly', grantType: 'event_pass', grantRef: 'weekly_event_pass', costHp: 40 },
      points: { hp: 110, xp: 0, level: 1 },
      granted: { grantType: 'event_pass', grantRef: 'weekly_event_pass', cosmeticCode: null },
    });
    const notices = await ctx.bundle.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, carol.userId), eq(notifications.type, 'reward_redeemed')));
    expect(notices).toHaveLength(1);
    expect(notices[0].data).toMatchObject({ rewardCode: 'reward_title_veteran' });

    const list = await call('GET', '/api/rewards', carol.token);
    expect(list.json().items.find((i: { code: string }) => i.code === 'reward_event_pass_weekly')).toMatchObject({
      redeemedByMe: 1,
      stock: 99,
    });
    const history = await call('GET', '/api/rewards/history', carol.token);
    expect(history.json().total).toBe(2);
    const page1 = await call('GET', '/api/rewards/history?page=1&pageSize=1', carol.token);
    expect(page1.statusCode, page1.body).toBe(200);
    expect(page1.json()).toMatchObject({ page: 1, pageSize: 1, total: 2 });
    expect(page1.json().items).toHaveLength(1);
    expect(page1.json().items[0].rewardCode).toBe('reward_event_pass_weekly');
    const page2 = await call('GET', '/api/rewards/history?page=2&pageSize=1', carol.token);
    expect(page2.json().items[0].rewardCode).toBe('reward_title_veteran');
    for (const qs of ['page=0', 'pageSize=101', 'page=1&extra=1']) {
      const bad = await call('GET', `/api/rewards/history?${qs}`, carol.token);
      expect(bad.statusCode, qs).toBe(400);
      assertErrorShape(bad.json(), 'VALIDATION_ERROR');
    }
  });

  it('并发兑换限量权益不超卖；库存归零后拒绝', async () => {
    const created = await call('POST', '/api/admin/rewards', operatorToken, {
      code: 'limited_pass',
      name: '限量活动标记',
      nameKey: 'rewards.limited_pass.name',
      descriptionKey: 'rewards.limited_pass.desc',
      costHp: 10,
      grantType: 'event_pass',
      grantRef: 'limited_pass_event',
      stock: 1,
      perUserLimit: null,
      enabled: true,
      sortOrder: 90,
    });
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().reward).toMatchObject({
      code: 'limited_pass',
      stock: 1,
      grantType: 'event_pass',
      nonCash: true,
      transferable: false,
      redemptionCount: 0,
    });

    await adjustHp(adminToken, dave.userId, 100);
    const requests = await Promise.all([
      call('POST', '/api/rewards/limited_pass/redeem', alice.token, { idempotencyKey: 'stock-alice' }),
      call('POST', '/api/rewards/limited_pass/redeem', bob.token, { idempotencyKey: 'stock-bob' }),
      call('POST', '/api/rewards/limited_pass/redeem', carol.token, { idempotencyKey: 'stock-carol' }),
      call('POST', '/api/rewards/limited_pass/redeem', dave.token, { idempotencyKey: 'stock-dave' }),
    ]);
    expect(requests.map((r) => r.statusCode).sort()).toEqual([200, 409, 409, 409]);
    for (const denied of requests.filter((r) => r.statusCode === 409)) {
      assertErrorShape(denied.json(), 'REWARD_OUT_OF_STOCK');
    }
    const winner = requests.find((r) => r.statusCode === 200)!.json();
    expect(winner.redemption.rewardCode).toBe('limited_pass');

    const [item] = await ctx.bundle.db.select().from(rewardItems).where(eq(rewardItems.code, 'limited_pass'));
    expect(item!.stock).toBe(0);
    const rows = await ctx.bundle.db
      .select()
      .from(rewardRedemptions)
      .where(eq(rewardRedemptions.rewardCode, 'limited_pass'));
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(winner.redemption.id);
    expect(
      await ctx.bundle.db
        .select()
        .from(pointLedger)
        .where(sql`${pointLedger.refType} = 'reward_redemption' and ${pointLedger.refId} = ${winner.redemption.id}`),
    ).toHaveLength(1);

    const afterSoldOut = await call('POST', '/api/rewards/limited_pass/redeem', alice.token, {
      idempotencyKey: 'stock-after',
    });
    expect(afterSoldOut.statusCode).toBe(409);
    assertErrorShape(afterSoldOut.json(), 'REWARD_OUT_OF_STOCK');
    const adminList = await call('GET', '/api/admin/rewards', viewerToken);
    expect(adminList.json().items.find((i: { code: string }) => i.code === 'limited_pass')).toMatchObject({
      stock: 0,
      redemptionCount: 1,
    });
  });

  it('管理端 RBAC、严格校验、启停与审计、兑换记录筛选分页', async () => {
    const valid = {
      code: 'reward_title_event',
      name: '活动荣誉称号',
      nameKey: 'rewards.reward_title_event.name',
      descriptionKey: 'rewards.reward_title_event.desc',
      costHp: 15,
      grantType: 'title',
      grantRef: 'event_hero',
      stock: null,
      perUserLimit: null,
      enabled: true,
      sortOrder: 95,
    };

    const deniedPost = await call('POST', '/api/admin/rewards', viewerToken, valid);
    expect(deniedPost.statusCode).toBe(403);
    assertErrorShape(deniedPost.json(), 'ADMIN_FORBIDDEN');
    const deniedPatch = await call('PATCH', '/api/admin/rewards/reward_event_pass_weekly', viewerToken, { enabled: false });
    expect(deniedPatch.statusCode).toBe(403);
    assertErrorShape(deniedPatch.json(), 'ADMIN_FORBIDDEN');
    const deniedLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.reward.write_denied'));
    expect(deniedLogs).toHaveLength(2);
    expect(deniedLogs.every((l) => l.actorId === viewerId && l.meta?.role === 'viewer')).toBe(true);
    expect(deniedLogs.some((l) => l.targetId === 'reward_event_pass_weekly')).toBe(true);

    for (const bad of [
      { ...valid, code: 'cash_reward', grantType: 'cash', grantRef: 'rmb' },
      { ...valid, code: 'voucher_reward', grantType: 'voucher', grantRef: 'coupon' },
      { ...valid, code: 'crypto_reward', grantType: 'crypto', grantRef: 'btc' },
      { ...valid, code: 'cosmetic_missing', grantType: 'cosmetic', grantRef: 'nope_0' },
      { ...valid, code: 'bad_ref', grantRef: 'https://evil.example/x' },
      { ...valid, code: 'Bad Code' },
      { ...valid, costHp: 0 },
      { ...valid, stock: -1 },
      { ...valid, perUserLimit: 0 },
      { ...valid, extra: true },
    ]) {
      const res = await call('POST', '/api/admin/rewards', operatorToken, bad as Record<string, unknown>);
      expect(res.statusCode, JSON.stringify(bad)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }

    const created = await call('POST', '/api/admin/rewards', operatorToken, valid);
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().reward).toMatchObject({
      code: 'reward_title_event',
      grantType: 'title',
      enabled: true,
      redemptionCount: 0,
    });
    const dup = await call('POST', '/api/admin/rewards', adminToken, valid);
    expect(dup.statusCode).toBe(409);
    assertErrorShape(dup.json(), 'REWARD_ALREADY_EXISTS');

    const off = await call('PATCH', '/api/admin/rewards/reward_title_event', adminToken, { enabled: false });
    expect(off.statusCode, off.body).toBe(200);
    expect(off.json().reward.enabled).toBe(false);
    const disabledRedeem = await call('POST', '/api/rewards/reward_title_event/redeem', alice.token, {
      idempotencyKey: 'disabled-reward',
    });
    expect(disabledRedeem.statusCode).toBe(403);
    assertErrorShape(disabledRedeem.json(), 'REWARD_DISABLED');
    expect((await call('GET', '/api/rewards', alice.token)).json().items.some((i: { code: string }) => i.code === 'reward_title_event')).toBe(false);

    const on = await call('PATCH', '/api/admin/rewards/reward_title_event', operatorToken, { enabled: true });
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json().reward.enabled).toBe(true);
    const missing = await call('PATCH', '/api/admin/rewards/nope_0', adminToken, { enabled: false });
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'REWARD_NOT_FOUND');
    for (const bad of [{ enabled: 'yes' }, {}, { enabled: true, extra: 1 }]) {
      const res = await call('PATCH', '/api/admin/rewards/reward_title_event', adminToken, bad);
      expect(res.statusCode).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }

    const createdLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.reward.created'));
    expect(createdLogs.length).toBeGreaterThanOrEqual(2);
    expect(createdLogs.some((l) => l.targetId === 'reward_title_event' && l.actorId === operatorId)).toBe(true);
    const updatedLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.reward.updated'));
    expect(updatedLogs).toHaveLength(2);
    expect(updatedLogs[0].meta).toMatchObject({ from: true, to: false });
    expect(updatedLogs[1].meta).toMatchObject({ from: false, to: true });

    const redemptions = await call('GET', '/api/admin/rewards/redemptions?page=1&pageSize=2', viewerToken);
    expect(redemptions.statusCode, redemptions.body).toBe(200);
    expect(redemptions.json()).toMatchObject({ page: 1, pageSize: 2 });
    expect(redemptions.json().total).toBeGreaterThanOrEqual(4);
    expect(redemptions.json().items).toHaveLength(2);
    for (const item of redemptions.json().items) {
      expect(typeof item.userId).toBe('string');
      expect(typeof item.userDisplayName).toBe('string');
      expect(item).not.toHaveProperty('telegramId');
    }
    const byReward = await call('GET', '/api/admin/rewards/redemptions?rewardCode=reward_avatar_nova', viewerToken);
    expect(byReward.json().total).toBe(1);
    expect(byReward.json().items[0]).toMatchObject({ rewardCode: 'reward_avatar_nova', userId: alice.userId });
    const byUser = await call('GET', `/api/admin/rewards/redemptions?userId=${bob.userId}`, viewerToken);
    expect(byUser.json().total).toBe(1);
    expect(byUser.json().items[0]).toMatchObject({ rewardCode: 'reward_frame_bronze', userId: bob.userId });
    for (const qs of ['page=0', 'pageSize=101', 'userId=not-uuid', 'extra=1']) {
      const bad = await call('GET', `/api/admin/rewards/redemptions?${qs}`, viewerToken);
      expect(bad.statusCode, qs).toBe(400);
      assertErrorShape(bad.json(), 'VALIDATION_ERROR');
    }
  });

  it('point_ledger 与 reward_redemptions 只追加：UPDATE/DELETE 触发器抛错；DB CHECK 锁定 grant_type', async () => {
    async function expectDbError(promise: Promise<unknown>, pattern: RegExp) {
      let error: unknown;
      try {
        await promise;
      } catch (e) {
        error = e;
      }
      expect(error, 'expected database error').toBeTruthy();
      const err = error as { message?: string; cause?: { message?: string; cause?: { message?: string } } };
      const text = `${err?.message ?? ''} ${err?.cause?.message ?? ''} ${err?.cause?.cause?.message ?? ''}`;
      expect(text).toMatch(pattern);
    }

    const ledgerRows = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, alice.userId));
    const debit = ledgerRows.find((l) => l.reason === 'reward_redeem')!;
    await expectDbError(
      ctx.bundle.db.update(pointLedger).set({ delta: 999 }).where(eq(pointLedger.id, debit.id)),
      /point_ledger_immutable/i,
    );
    await expectDbError(
      ctx.bundle.db.delete(pointLedger).where(eq(pointLedger.id, debit.id)),
      /point_ledger_immutable/i,
    );

    const redemption = (await ctx.bundle.db.select().from(rewardRedemptions).limit(1))[0]!;
    await expectDbError(
      ctx.bundle.db.update(rewardRedemptions).set({ rewardCode: 'reward_frame_bronze' }).where(eq(rewardRedemptions.id, redemption.id)),
      /reward_redemptions_immutable/i,
    );
    await expectDbError(
      ctx.bundle.db.delete(rewardRedemptions).where(eq(rewardRedemptions.id, redemption.id)),
      /reward_redemptions_immutable/i,
    );
    expect(
      (await ctx.bundle.db.select().from(rewardRedemptions).where(eq(rewardRedemptions.id, redemption.id)))[0],
    ).toMatchObject({ rewardCode: redemption.rewardCode, status: 'completed' });

    await expect(
      ctx.bundle.db.insert(rewardItems).values({
        code: 'evil_cash',
        name: '违规',
        nameKey: 'x',
        descriptionKey: 'x',
        costHp: 5,
        grantType: 'cash',
        grantRef: 'cash',
      }),
    ).rejects.toThrow();
    await expect(
      ctx.bundle.db.insert(rewardItems).values({
        code: 'evil_cost',
        name: '违规',
        nameKey: 'x',
        descriptionKey: 'x',
        costHp: 0,
        grantType: 'title',
        grantRef: 'x',
      }),
    ).rejects.toThrow();
    await expect(
      ctx.bundle.db.insert(rewardItems).values({
        code: 'evil_stock',
        name: '违规',
        nameKey: 'x',
        descriptionKey: 'x',
        costHp: 5,
        grantType: 'title',
        grantRef: 'x',
        stock: -1,
      }),
    ).rejects.toThrow();
  });

  it('迁移再次重复执行保留自定义配置/库存与只追加兑换记录', async () => {
    const before = await ctx.bundle.db.select().from(rewardRedemptions);
    const [limitedBefore] = await ctx.bundle.db.select().from(rewardItems).where(eq(rewardItems.code, 'limited_pass'));
    const [disabledBefore] = await ctx.bundle.db
      .select()
      .from(rewardItems)
      .where(eq(rewardItems.code, 'reward_title_event'));
    expect(limitedBefore).toMatchObject({ stock: 0 });
    expect(disabledBefore).toMatchObject({ enabled: true });

    const raw = (ctx.bundle.db as unknown as { $client: { exec: (s: string) => Promise<unknown> } }).$client;
    const migrationSql = readFileSync(
      join(process.cwd(), 'database', 'migrations', '0011_v04_rewards.sql'),
      'utf8',
    );
    await raw.exec(migrationSql);
    await raw.exec(migrationSql);
    expect(await ctx.bundle.db.select().from(rewardRedemptions)).toHaveLength(before.length);
    const [limitedAfter] = await ctx.bundle.db.select().from(rewardItems).where(eq(rewardItems.code, 'limited_pass'));
    expect(limitedAfter).toMatchObject({ stock: 0, code: 'limited_pass' });
    const [eventPass] = await ctx.bundle.db
      .select()
      .from(rewardItems)
      .where(eq(rewardItems.code, 'reward_event_pass_weekly'));
    expect(eventPass).toMatchObject({ stock: 99, enabled: true });

    let remainingError: unknown;
    try {
      await ctx.bundle.db.delete(rewardRedemptions).where(eq(rewardRedemptions.id, before[0]!.id));
    } catch (e) {
      remainingError = e;
    }
    expect(remainingError).toBeTruthy();
    const remainingErr = remainingError as { message?: string; cause?: { message?: string } };
    expect(`${remainingErr?.message ?? ''} ${remainingErr?.cause?.message ?? ''}`).toMatch(/reward_redemptions_immutable/i);
  });

  it('关闭 flag 后用户端恢复 403 FEATURE_DISABLED；无现金/提现类接口', async () => {
    const off = await call('PATCH', '/api/admin/features/v04.rewards', adminToken, { enabled: false });
    expect(off.statusCode, off.body).toBe(200);
    const list = await call('GET', '/api/rewards', alice.token);
    expect(list.statusCode).toBe(403);
    assertErrorShape(list.json(), 'FEATURE_DISABLED');
    const redeem = await call('POST', '/api/rewards/reward_avatar_nova/redeem', alice.token, {
      idempotencyKey: 'after-off',
    });
    expect(redeem.statusCode).toBe(403);
    assertErrorShape(redeem.json(), 'FEATURE_DISABLED');

    for (const path of [
      '/api/rewards/withdraw',
      '/api/rewards/transfer',
      '/api/rewards/cash',
      '/api/admin/rewards/withdrawals',
    ]) {
      for (const method of ['GET', 'POST'] as const) {
        const res = await call(method, path, alice.token, {});
        expect(res.statusCode, `${method} ${path}`).toBe(404);
      }
    }
  });
});
