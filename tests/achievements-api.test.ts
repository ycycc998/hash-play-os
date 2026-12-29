import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  achievementDefinitions,
  admins,
  auditLogs,
  notifications,
  pointAccounts,
  pointLedger,
  userAchievements,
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

describe('M4-B05 成就 API（真实 PGlite）', () => {
  let ctx: TestContext;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let operatorId: string;
  let viewerId: string;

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

  async function playOne(token: string, key: string) {
    const commitment = await call('GET', '/api/games/commitment', token);
    const res = await call('POST', '/api/games/parity/play', token, {
      option: 'even',
      idempotencyKey: key,
      commitmentHash: commitment.json().serverSeedHash,
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await loginTelegram(ctx, { id: 950001, first_name: 'Alice' });
    bob = await loginTelegram(ctx, { id: 950002, first_name: 'Bob' }, { ref: alice.inviteCode });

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
        .values({ username: `ach_${role}`, role, passwordHash: root!.passwordHash })
        .returning();
      const res = await call('POST', '/api/admin/login', undefined, {
        username: `ach_${role}`,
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

  it('0009_v04_achievements.sql 幂等重复执行不重复种子', async () => {
    const raw = (ctx.bundle.db as unknown as { $client: { exec: (s: string) => Promise<unknown> } }).$client;
    const migrationSql = readFileSync(
      join(process.cwd(), 'database', 'migrations', '0009_v04_achievements.sql'),
      'utf8',
    );
    await raw.exec(migrationSql);
    await raw.exec(migrationSql);
    const defs = await ctx.bundle.db.select().from(achievementDefinitions);
    expect(defs).toHaveLength(7);
    expect(defs.find((d) => d.code === 'hp_100')?.name).toBe('累计获得 100 HP');
    expect(defs.every((d) => d.enabled)).toBe(true);
    for (const code of ['first_round', 'rounds_10', 'rounds_50', 'invite_1', 'level_2', 'hp_100', 'explorer_3']) {
      expect(defs.some((d) => d.code === code)).toBe(true);
    }
    expect(await ctx.bundle.db.select().from(userAchievements)).toHaveLength(0);
  });

  it('flag 默认关闭 403 FEATURE_DISABLED；用户/管理员鉴权隔离；管理端只读可看', async () => {
    for (const [method, url, payload] of [
      ['GET', '/api/achievements', undefined],
      ['POST', '/api/achievements/first_round/claim', undefined],
    ] as const) {
      expect((await call(method, url, undefined, payload)).statusCode).toBe(401);
      expect((await call(method, url, adminToken, payload)).statusCode).toBe(401);
      const denied = await call(method, url, alice.token, payload);
      expect(denied.statusCode).toBe(403);
      assertErrorShape(denied.json(), 'FEATURE_DISABLED');
    }
    expect((await call('GET', '/api/admin/achievements', alice.token)).statusCode).toBe(401);
    expect((await call('PATCH', '/api/admin/achievements/first_round', alice.token, { enabled: false })).statusCode).toBe(401);

    for (const token of [adminToken, operatorToken, viewerToken]) {
      const res = await call('GET', '/api/admin/achievements', token);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().items).toHaveLength(7);
      expect(res.json().items.every((a: { claimCount: number; unlockedCount: number }) => a.claimCount === 0 && a.unlockedCount === 0)).toBe(true);
    }

    const enabled = await call('PATCH', '/api/admin/features/v04.achievements', adminToken, { enabled: true });
    expect(enabled.statusCode, enabled.body).toBe(200);
    expect(enabled.json().feature.enabled).toBe(true);
  });

  it('GET 进度对齐真实事实且只读不写库', async () => {
    const before = await call('GET', '/api/achievements', alice.token);
    expect(before.statusCode, before.body).toBe(200);
    const items = before.json().items as Array<{
      code: string;
      progress: number;
      threshold: number;
      unlocked: boolean;
      claimed: boolean;
      unlockedAt: string | null;
      claimedAt: string | null;
    }>;
    expect(items.map((i) => i.code)).toEqual([
      'first_round',
      'rounds_10',
      'rounds_50',
      'invite_1',
      'level_2',
      'hp_100',
      'explorer_3',
    ]);
    expect(items.find((i) => i.code === 'invite_1')).toMatchObject({ progress: 1, unlocked: true, claimed: false });
    expect(items.find((i) => i.code === 'first_round')).toMatchObject({ progress: 0, unlocked: false, claimed: false });
    expect(items.every((i) => i.unlockedAt === null && i.claimedAt === null)).toBe(true);
    expect(await ctx.bundle.db.select().from(userAchievements)).toHaveLength(0);

    await playOne(alice.token, 'ach-play-1');
    const after = await call('GET', '/api/achievements', alice.token);
    const fresh = after.json().items as Array<{ code: string; progress: number; unlocked: boolean }>;
    expect(fresh.find((i) => i.code === 'first_round')).toMatchObject({ progress: 1, unlocked: true });
    expect(fresh.find((i) => i.code === 'hp_100')).toMatchObject({ progress: 1, unlocked: false });
    expect(await ctx.bundle.db.select().from(userAchievements)).toHaveLength(0);

    const bobItems = (await call('GET', '/api/achievements', bob.token)).json().items as Array<{
      code: string;
      progress: number;
      unlocked: boolean;
    }>;
    expect(bobItems.find((i) => i.code === 'first_round')).toMatchObject({ progress: 0, unlocked: false });
    expect(bobItems.find((i) => i.code === 'invite_1')).toMatchObject({ progress: 0, unlocked: false });
  });

  it('领取校验：未解锁 400 / 未找到 404 / 参数非法 400 / 跨用户进度隔离', async () => {
    const locked = await call('POST', '/api/achievements/rounds_10/claim', alice.token);
    expect(locked.statusCode).toBe(400);
    assertErrorShape(locked.json(), 'ACHIEVEMENT_NOT_UNLOCKED');

    const missing = await call('POST', '/api/achievements/nope_0/claim', alice.token);
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'ACHIEVEMENT_NOT_FOUND');

    const invalid = await call('POST', '/api/achievements/Bad-Code/claim', alice.token);
    expect(invalid.statusCode).toBe(400);
    assertErrorShape(invalid.json(), 'VALIDATION_ERROR');

    const bobInvite = await call('POST', '/api/achievements/invite_1/claim', bob.token);
    expect(bobInvite.statusCode).toBe(400);
    assertErrorShape(bobInvite.json(), 'ACHIEVEMENT_NOT_UNLOCKED');
  });

  it('领取首次挑战：写账本/徽章/通知/已领状态，重复领 409 且不重复发奖', async () => {
    const before = await call('GET', '/api/points/me', alice.token);
    expect(before.json()).toMatchObject({ hp: 1, xp: 2, level: 1 });

    const res = await call('POST', '/api/achievements/first_round/claim', alice.token);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.achievement).toMatchObject({
      code: 'first_round',
      progress: 1,
      threshold: 1,
      unlocked: true,
      claimed: true,
      rewardHp: 5,
      rewardXp: 10,
      badgeKey: 'badge_first_challenge',
    });
    expect(typeof body.achievement.unlockedAt).toBe('string');
    expect(typeof body.achievement.claimedAt).toBe('string');
    expect(body.granted).toEqual({ hp: 5, xp: 10, badgeKey: 'badge_first_challenge' });
    expect(body.points).toMatchObject({ hp: 6, xp: 12, level: 1 });

    const ledger = await ctx.bundle.db
      .select()
      .from(pointLedger)
      .where(eq(pointLedger.userId, alice.userId));
    expect(ledger.find((l) => l.idempotencyKey === 'ach:first_round:HP')).toMatchObject({
      currency: 'HP',
      delta: 5,
      reason: 'achievement_reward',
      refType: 'achievement',
      refId: 'first_round',
    });
    expect(ledger.find((l) => l.idempotencyKey === 'ach:first_round:XP')).toMatchObject({
      currency: 'XP',
      delta: 10,
    });

    const rows = await ctx.bundle.db
      .select()
      .from(userAchievements)
      .where(and(eq(userAchievements.userId, alice.userId), eq(userAchievements.achievementCode, 'first_round')));
    expect(rows).toHaveLength(1);
    expect(rows[0].unlockedAt).toBeInstanceOf(Date);
    expect(rows[0].claimedAt).toBeInstanceOf(Date);

    const badges = await ctx.bundle.db
      .select()
      .from(userCosmetics)
      .where(and(eq(userCosmetics.userId, alice.userId), eq(userCosmetics.cosmeticCode, 'badge_first_challenge')));
    expect(badges).toHaveLength(1);

    const notices = await ctx.bundle.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, alice.userId), eq(notifications.type, 'achievement_unlocked')));
    expect(notices).toHaveLength(1);
    expect(notices[0].data).toMatchObject({ achievementCode: 'first_round', badgeKey: 'badge_first_challenge' });

    const dup = await call('POST', '/api/achievements/first_round/claim', alice.token);
    expect(dup.statusCode).toBe(409);
    assertErrorShape(dup.json(), 'ACHIEVEMENT_ALREADY_CLAIMED');
    expect((await call('GET', '/api/points/me', alice.token)).json()).toMatchObject({ hp: 6, xp: 12 });
    expect(
      (await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, alice.userId))).filter((l) =>
        l.idempotencyKey.startsWith('ach:first_round:'),
      ),
    ).toHaveLength(2);
    expect(
      (await ctx.bundle.db.select().from(notifications).where(eq(notifications.userId, alice.userId))).filter(
        (n) => n.type === 'achievement_unlocked',
      ),
    ).toHaveLength(1);
  });

  it('并发重复领取同一成就仅一次成功，另一次 409', async () => {
    const [a, b] = await Promise.all([
      call('POST', '/api/achievements/invite_1/claim', alice.token),
      call('POST', '/api/achievements/invite_1/claim', alice.token),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    const denied = [a, b].find((r) => r.statusCode === 409)!;
    assertErrorShape(denied.json(), 'ACHIEVEMENT_ALREADY_CLAIMED');
    const ledger = await ctx.bundle.db
      .select()
      .from(pointLedger)
      .where(eq(pointLedger.userId, alice.userId));
    expect(ledger.filter((l) => l.idempotencyKey === 'ach:invite_1:HP')).toHaveLength(1);
    expect(ledger.filter((l) => l.idempotencyKey === 'ach:invite_1:XP')).toHaveLength(1);
  });

  it('升级成就对齐等级并更新等级/发徽章', async () => {
    // 此时 alice: xp 12 + 20(invite_1) = 32；补 90 XP 到 122 -> L2
    const boost = await call('POST', '/api/admin/points/adjust', adminToken, {
      userId: alice.userId,
      currency: 'XP',
      delta: 90,
      reason: 'achievement level test',
    });
    expect(boost.statusCode, boost.body).toBe(200);
    const list = await call('GET', '/api/achievements', alice.token);
    const level2 = (list.json().items as Array<{ code: string; progress: number; unlocked: boolean }>).find(
      (i) => i.code === 'level_2',
    );
    expect(level2).toMatchObject({ progress: 2, unlocked: true });

    const claim = await call('POST', '/api/achievements/level_2/claim', alice.token);
    expect(claim.statusCode, claim.body).toBe(200);
    expect(claim.json().points.level).toBe(2);
    expect(claim.json().granted).toEqual({ hp: 10, xp: 20, badgeKey: 'badge_level2' });
    const account = (await ctx.bundle.db.select().from(pointAccounts).where(eq(pointAccounts.userId, alice.userId)))[0];
    expect(account).toMatchObject({ level: 2, xp: 142 });
    const badge = await ctx.bundle.db
      .select()
      .from(userCosmetics)
      .where(and(eq(userCosmetics.userId, alice.userId), eq(userCosmetics.cosmeticCode, 'badge_level2')));
    expect(badge).toHaveLength(1);
  });

  it('关闭 notify_opt_in 时领取不写站内通知，奖励仍正常发放', async () => {
    const settings = await call('PATCH', '/api/me/settings', bob.token, { notifyOptIn: false });
    expect(settings.statusCode, settings.body).toBe(200);
    await playOne(bob.token, 'bob-play-1');
    const claim = await call('POST', '/api/achievements/first_round/claim', bob.token);
    expect(claim.statusCode, claim.body).toBe(200);
    expect(claim.json().points).toMatchObject({ hp: 6, xp: 12 });
    const notices = await ctx.bundle.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, bob.userId), eq(notifications.type, 'achievement_unlocked')));
    expect(notices).toHaveLength(0);
    const ledger = await ctx.bundle.db
      .select()
      .from(pointLedger)
      .where(eq(pointLedger.userId, bob.userId));
    expect(ledger.some((l) => l.idempotencyKey === 'ach:first_round:HP')).toBe(true);
  });

  it('管理端统计真实领取数；viewer 写 403+审计，operator/super_admin 成功+审计', async () => {
    const stats = await call('GET', '/api/admin/achievements', viewerToken);
    expect(stats.statusCode).toBe(200);
    const items = stats.json().items as Array<{
      code: string;
      enabled: boolean;
      claimCount: number;
      unlockedCount: number;
    }>;
    expect(items.find((i) => i.code === 'first_round')).toMatchObject({
      enabled: true,
      claimCount: 2,
      unlockedCount: 2,
    });
    expect(items.find((i) => i.code === 'invite_1')).toMatchObject({ claimCount: 1, unlockedCount: 1 });
    expect(items.find((i) => i.code === 'level_2')).toMatchObject({ claimCount: 1, unlockedCount: 1 });

    const denied = await call('PATCH', '/api/admin/achievements/explorer_3', viewerToken, { enabled: false });
    expect(denied.statusCode).toBe(403);
    assertErrorShape(denied.json(), 'ADMIN_FORBIDDEN');
    const deniedLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.achievement.write_denied'));
    expect(deniedLogs).toHaveLength(1);
    expect(deniedLogs[0]).toMatchObject({
      actorType: 'admin',
      actorId: viewerId,
      actorLabel: 'ach_viewer',
      targetType: 'achievement',
      targetId: 'explorer_3',
    });
    expect(deniedLogs[0].meta).toMatchObject({ role: 'viewer', method: 'PATCH', path: '/api/admin/achievements/explorer_3' });

    const byOperator = await call('PATCH', '/api/admin/achievements/explorer_3', operatorToken, { enabled: false });
    expect(byOperator.statusCode, byOperator.body).toBe(200);
    expect(byOperator.json().achievement).toMatchObject({ code: 'explorer_3', enabled: false, claimCount: 0 });
    const updatedLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.achievement.updated'));
    expect(updatedLogs).toHaveLength(1);
    expect(updatedLogs[0]).toMatchObject({ actorId: operatorId, targetId: 'explorer_3', targetType: 'achievement' });
    expect(updatedLogs[0].meta).toMatchObject({ from: true, to: false });

    const userList = await call('GET', '/api/achievements', alice.token);
    expect(userList.json().items).toHaveLength(6);
    expect(userList.json().items.some((i: { code: string }) => i.code === 'explorer_3')).toBe(false);
    const claimDisabled = await call('POST', '/api/achievements/explorer_3/claim', alice.token);
    expect(claimDisabled.statusCode).toBe(404);
    assertErrorShape(claimDisabled.json(), 'ACHIEVEMENT_NOT_FOUND');

    const restored = await call('PATCH', '/api/admin/achievements/explorer_3', adminToken, { enabled: true });
    expect(restored.statusCode, restored.body).toBe(200);
    expect(restored.json().achievement.enabled).toBe(true);
    expect(
      await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.achievement.updated')),
    ).toHaveLength(2);

    for (const payload of [{ enabled: 'yes' }, {}, { enabled: true, extra: 1 }]) {
      const bad = await call('PATCH', '/api/admin/achievements/explorer_3', adminToken, payload);
      expect(bad.statusCode).toBe(400);
      assertErrorShape(bad.json(), 'VALIDATION_ERROR');
    }
    const missing = await call('PATCH', '/api/admin/achievements/nope_0', adminToken, { enabled: false });
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'ACHIEVEMENT_NOT_FOUND');
  });

  it('关闭开关后用户端恢复 403 FEATURE_DISABLED', async () => {
    const off = await call('PATCH', '/api/admin/features/v04.achievements', adminToken, { enabled: false });
    expect(off.statusCode).toBe(200);
    const list = await call('GET', '/api/achievements', alice.token);
    expect(list.statusCode).toBe(403);
    assertErrorShape(list.json(), 'FEATURE_DISABLED');
    const claim = await call('POST', '/api/achievements/first_round/claim', alice.token);
    expect(claim.statusCode).toBe(403);
    assertErrorShape(claim.json(), 'FEATURE_DISABLED');
  });
});
