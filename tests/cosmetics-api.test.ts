import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { admins, auditLogs, cosmeticItems, userCosmetics, users } from '@hash-play/database';
import { COSMETIC_ASSET_KEYS } from '@hash-play/shared-types';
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

describe('M4-B06 装饰（头像/头像框/徽章）API（真实 PGlite）', () => {
  let ctx: TestContext;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;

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

  async function grant(userId: string, cosmeticCode: string, token = adminToken) {
    const res = await call('POST', `/api/admin/users/${userId}/cosmetics`, token, { cosmeticCode });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await loginTelegram(ctx, { id: 960001, first_name: 'Alice' });
    bob = await loginTelegram(ctx, { id: 960002, first_name: 'Bob' }, { ref: alice.inviteCode });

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
      await ctx.bundle.db
        .insert(admins)
        .values({ username: `cos_${role}`, role, passwordHash: root!.passwordHash });
      const res = await call('POST', '/api/admin/login', undefined, {
        username: `cos_${role}`,
        password: TEST_ADMIN_PASSWORD,
      });
      if (role === 'operator') operatorToken = res.json().token;
      else viewerToken = res.json().token;
    }
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('0010_v04_cosmetics.sql 幂等重复执行不重复种子', async () => {
    const raw = (ctx.bundle.db as unknown as { $client: { exec: (s: string) => Promise<unknown> } }).$client;
    const migrationSql = readFileSync(
      join(process.cwd(), 'database', 'migrations', '0010_v04_cosmetics.sql'),
      'utf8',
    );
    await raw.exec(migrationSql);
    await raw.exec(migrationSql);
    const items = await ctx.bundle.db.select().from(cosmeticItems);
    expect(items).toHaveLength(14);
    expect(items.filter((i) => i.type === 'avatar')).toHaveLength(4);
    expect(items.filter((i) => i.type === 'frame')).toHaveLength(4);
    expect(items.filter((i) => i.type === 'badge')).toHaveLength(6);
    const [aliceRow] = await ctx.bundle.db.select().from(users).where(eq(users.id, alice.userId));
    expect(aliceRow).toMatchObject({ avatarCosmetic: null, frameCosmetic: null, badgeCosmetic: null });
  });

  it('flag 默认关闭 403；/api/me 与 /api/invites 返回全 null 装饰键且不泄露 telegramId', async () => {
    for (const [method, url, payload] of [
      ['GET', '/api/cosmetics', undefined],
      ['PATCH', '/api/me/cosmetics', { avatar: null }],
    ] as const) {
      expect((await call(method, url)).statusCode).toBe(401);
      expect((await call(method, url, adminToken, payload)).statusCode).toBe(401);
      const denied = await call(method, url, alice.token, payload);
      expect(denied.statusCode).toBe(403);
      assertErrorShape(denied.json(), 'FEATURE_DISABLED');
    }
    expect((await call('GET', '/api/admin/cosmetics', alice.token)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/cosmetics', adminToken)).statusCode).toBe(200);

    const me = await call('GET', '/api/me', alice.token);
    expect(me.statusCode).toBe(200);
    expect(me.json().cosmetics).toEqual({ avatar: null, frame: null, badge: null });
    const invites = await call('GET', '/api/invites', alice.token);
    expect(invites.statusCode).toBe(200);
    expect(invites.json().items).toHaveLength(1);
    expect(invites.json().items[0].cosmetics).toEqual({ avatar: null, frame: null, badge: null });
    expect(invites.json().items[0]).not.toHaveProperty('telegramId');
    expect(JSON.stringify(invites.json().items[0])).not.toContain('960002');

    const adminList = await call('GET', '/api/admin/cosmetics', viewerToken);
    expect(adminList.statusCode).toBe(200);
    expect(adminList.json().items).toHaveLength(14);
    expect(adminList.json().items.every((i: { ownedCount: number }) => i.ownedCount === 0)).toBe(true);

    const enabled = await call('PATCH', '/api/admin/features/v04.cosmetics', adminToken, { enabled: true });
    expect(enabled.statusCode, enabled.body).toBe(200);
    expect(enabled.json().feature.enabled).toBe(true);
  });

  it('GET /api/cosmetics 返回内置白名单目录、拥有与佩戴状态', async () => {
    const res = await call('GET', '/api/cosmetics', alice.token);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.catalog).toHaveLength(14);
    expect(body.owned).toEqual([]);
    expect(body.equipped).toEqual({ avatar: null, frame: null, badge: null });
    const allAssetKeys = new Set<string>([
      ...COSMETIC_ASSET_KEYS.avatar,
      ...COSMETIC_ASSET_KEYS.frame,
      ...COSMETIC_ASSET_KEYS.badge,
    ]);
    for (const item of body.catalog) {
      expect(item.enabled).toBe(true);
      expect(item.owned).toBe(false);
      expect(allAssetKeys.has(item.assetKey)).toBe(true);
      expect(item.assetKey).not.toMatch(/^https?:/);
    }
    expect(body.catalog.map((i: { code: string }) => i.code)).toContain('frame_bronze');
    expect(body.catalog.map((i: { code: string }) => i.code)).toContain('badge_inviter');
  });

  it('PATCH /api/me/cosmetics 拒绝未拥有/不存在/外部 URL/未知字段/空 body', async () => {
    const notOwned = await call('PATCH', '/api/me/cosmetics', alice.token, { avatar: 'avatar_nova' });
    expect(notOwned.statusCode).toBe(403);
    assertErrorShape(notOwned.json(), 'COSMETIC_NOT_OWNED');

    const notFound = await call('PATCH', '/api/me/cosmetics', alice.token, { avatar: 'avatar_missing' });
    expect(notFound.statusCode).toBe(404);
    assertErrorShape(notFound.json(), 'COSMETIC_NOT_FOUND');

    for (const payload of [
      { avatar: 'https://evil.example/x.png' },
      { avatar: 'javascript:alert(1)' },
      { avatar: 123 },
      {},
      { unknown: 'x' },
    ]) {
      const bad = await call('PATCH', '/api/me/cosmetics', alice.token, payload as Record<string, unknown>);
      expect(bad.statusCode, JSON.stringify(payload)).toBe(400);
      assertErrorShape(bad.json(), 'VALIDATION_ERROR');
    }
    const me = await call('GET', '/api/me', alice.token);
    expect(me.json().cosmetics).toEqual({ avatar: null, frame: null, badge: null });
  });

  it('管理端 RBAC/白名单校验/创建/启停/发放与审计', async () => {
    const validCreate = {
      code: 'avatar_promo',
      type: 'avatar',
      name: '活动头像',
      nameKey: 'cosmetics.avatar_promo.name',
      assetKey: 'avatar_nova',
      enabled: true,
      sortOrder: 50,
    };
    const deniedCreate = await call('POST', '/api/admin/cosmetics', viewerToken, validCreate);
    expect(deniedCreate.statusCode).toBe(403);
    assertErrorShape(deniedCreate.json(), 'ADMIN_FORBIDDEN');
    const deniedPatch = await call('PATCH', '/api/admin/cosmetics/avatar_nova', viewerToken, { enabled: false });
    expect(deniedPatch.statusCode).toBe(403);
    assertErrorShape(deniedPatch.json(), 'ADMIN_FORBIDDEN');
    const deniedGrant = await call('POST', `/api/admin/users/${bob.userId}/cosmetics`, viewerToken, {
      cosmeticCode: 'avatar_nova',
    });
    expect(deniedGrant.statusCode).toBe(403);
    assertErrorShape(deniedGrant.json(), 'ADMIN_FORBIDDEN');
    const deniedLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.cosmetic.write_denied'));
    expect(deniedLogs).toHaveLength(3);
    expect(deniedLogs.every((l) => l.actorLabel === 'cos_viewer' && l.targetType === 'cosmetic')).toBe(true);
    expect(deniedLogs.some((l) => l.targetId === 'avatar_nova')).toBe(true);
    expect((await call('POST', '/api/admin/cosmetics', alice.token, validCreate)).statusCode).toBe(401);

    for (const bad of [
      { ...validCreate, code: 'avatar_evil', assetKey: 'https://evil.example/a.png' },
      { ...validCreate, code: 'avatar_evil', assetKey: 'avatar_unknown' },
      { ...validCreate, code: 'Bad Code' },
      { ...validCreate, type: 'cash' },
      { ...validCreate, code: 'avatar_x', extra: true },
      { ...validCreate, name: '' },
    ]) {
      const res = await call('POST', '/api/admin/cosmetics', operatorToken, bad as Record<string, unknown>);
      expect(res.statusCode, JSON.stringify(bad)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }

    const created = await call('POST', '/api/admin/cosmetics', operatorToken, validCreate);
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().item).toMatchObject({
      code: 'avatar_promo',
      type: 'avatar',
      assetKey: 'avatar_nova',
      enabled: true,
      ownedCount: 0,
    });
    const dup = await call('POST', '/api/admin/cosmetics', operatorToken, validCreate);
    expect(dup.statusCode).toBe(409);
    assertErrorShape(dup.json(), 'COSMETIC_ALREADY_EXISTS');

    const off = await call('PATCH', '/api/admin/cosmetics/avatar_promo', adminToken, { enabled: false });
    expect(off.statusCode, off.body).toBe(200);
    expect(off.json().item.enabled).toBe(false);
    const on = await call('PATCH', '/api/admin/cosmetics/avatar_promo', adminToken, { enabled: true });
    expect(on.statusCode).toBe(200);
    expect(on.json().item.enabled).toBe(true);
    const missing = await call('PATCH', '/api/admin/cosmetics/nope_0', adminToken, { enabled: false });
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'COSMETIC_NOT_FOUND');

    const createdLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.cosmetic.created'));
    expect(createdLogs).toHaveLength(1);
    expect(createdLogs[0]).toMatchObject({ targetType: 'cosmetic', targetId: 'avatar_promo' });
    const updatedLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.cosmetic.updated'));
    expect(updatedLogs).toHaveLength(2);
    expect(updatedLogs[0].meta).toMatchObject({ from: true, to: false });
    expect(updatedLogs[1].meta).toMatchObject({ from: false, to: true });

    expect(await grant(bob.userId, 'avatar_nova')).toEqual({
      userId: bob.userId,
      cosmeticCode: 'avatar_nova',
      granted: true,
    });
    expect(await grant(bob.userId, 'avatar_nova')).toMatchObject({ granted: false });
    expect(await grant(alice.userId, 'avatar_nova')).toMatchObject({ granted: true });
    for (const userId of [alice.userId, bob.userId]) {
      expect(await grant(userId, 'frame_bronze')).toMatchObject({ granted: true });
      expect(await grant(userId, 'badge_inviter')).toMatchObject({ granted: true });
    }
    const grantLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.user.cosmetic_granted'));
    expect(grantLogs).toHaveLength(7);
    expect(grantLogs.filter((l) => l.meta?.granted === false)).toHaveLength(1);

    const missingUser = await call('POST', `/api/admin/users/00000000-0000-4000-8000-000000000000/cosmetics`, adminToken, {
      cosmeticCode: 'avatar_nova',
    });
    expect(missingUser.statusCode).toBe(404);
    assertErrorShape(missingUser.json(), 'USER_NOT_FOUND');
    const missingCosmetic = await call('POST', `/api/admin/users/${bob.userId}/cosmetics`, adminToken, {
      cosmeticCode: 'nope_0',
    });
    expect(missingCosmetic.statusCode).toBe(404);
    assertErrorShape(missingCosmetic.json(), 'COSMETIC_NOT_FOUND');

    const adminList = await call('GET', '/api/admin/cosmetics', adminToken);
    expect(adminList.json().items.find((i: { code: string }) => i.code === 'avatar_nova').ownedCount).toBe(2);
  });

  it('佩戴/类型错配拒绝/好友列表展示装饰且不含 telegramId', async () => {
    const equip = await call('PATCH', '/api/me/cosmetics', bob.token, {
      avatar: 'avatar_nova',
      frame: 'frame_bronze',
      badge: 'badge_inviter',
    });
    expect(equip.statusCode, equip.body).toBe(200);
    expect(equip.json()).toEqual({
      equipped: { avatar: 'avatar_nova', frame: 'frame_bronze', badge: 'badge_inviter' },
    });
    const equipAlice = await call('PATCH', '/api/me/cosmetics', alice.token, {
      avatar: 'avatar_nova',
      frame: 'frame_bronze',
      badge: 'badge_inviter',
    });
    expect(equipAlice.statusCode, equipAlice.body).toBe(200);

    const wrongType = await call('PATCH', '/api/me/cosmetics', alice.token, { frame: 'avatar_nova' });
    expect(wrongType.statusCode).toBe(400);
    assertErrorShape(wrongType.json(), 'VALIDATION_ERROR');

    const bobMe = await call('GET', '/api/me', bob.token);
    expect(bobMe.json().cosmetics).toEqual({
      avatar: 'avatar_nova',
      frame: 'frame_bronze',
      badge: 'badge_inviter',
    });
    const bobCosmetics = await call('GET', '/api/cosmetics', bob.token);
    expect(bobCosmetics.json().equipped).toEqual({
      avatar: 'avatar_nova',
      frame: 'frame_bronze',
      badge: 'badge_inviter',
    });
    expect(bobCosmetics.json().catalog).toHaveLength(15);
    expect(
      bobCosmetics.json().catalog
        .filter((i: { owned: boolean }) => i.owned)
        .map((i: { code: string }) => i.code)
        .sort(),
    ).toEqual(['avatar_nova', 'badge_inviter', 'frame_bronze']);
    expect(bobCosmetics.json().owned).toHaveLength(3);
    expect(typeof bobCosmetics.json().owned[0].acquiredAt).toBe('string');

    const invites = await call('GET', '/api/invites', alice.token);
    expect(invites.statusCode).toBe(200);
    const friend = invites.json().items[0];
    expect(friend).toMatchObject({
      userId: bob.userId,
      displayName: 'Bob',
      cosmetics: { avatar: 'avatar_nova', frame: 'frame_bronze', badge: 'badge_inviter' },
    });
    expect(friend).not.toHaveProperty('telegramId');
    expect(JSON.stringify(friend)).not.toContain('960002');

    const stored = await ctx.bundle.db
      .select()
      .from(users)
      .where(eq(users.id, bob.userId));
    expect(stored[0]).toMatchObject({
      avatarCosmetic: 'avatar_nova',
      frameCosmetic: 'frame_bronze',
      badgeCosmetic: 'badge_inviter',
    });
    expect(
      await ctx.bundle.db
        .select()
        .from(userCosmetics)
        .where(and(eq(userCosmetics.userId, bob.userId), eq(userCosmetics.cosmeticCode, 'avatar_nova'))),
    ).toHaveLength(1);
  });

  it('关闭 flag 时展示回退 null 但保留已选；重新开启恢复', async () => {
    const off = await call('PATCH', '/api/admin/features/v04.cosmetics', adminToken, { enabled: false });
    expect(off.statusCode).toBe(200);
    expect((await call('GET', '/api/me', bob.token)).json().cosmetics).toEqual({
      avatar: null,
      frame: null,
      badge: null,
    });
    expect((await call('GET', '/api/invites', alice.token)).json().items[0].cosmetics).toEqual({
      avatar: null,
      frame: null,
      badge: null,
    });
    const list = await call('GET', '/api/cosmetics', bob.token);
    expect(list.statusCode).toBe(403);
    assertErrorShape(list.json(), 'FEATURE_DISABLED');
    const patch = await call('PATCH', '/api/me/cosmetics', bob.token, { badge: null });
    expect(patch.statusCode).toBe(403);
    assertErrorShape(patch.json(), 'FEATURE_DISABLED');

    expect((await call('PATCH', '/api/admin/features/v04.cosmetics', adminToken, { enabled: true })).statusCode).toBe(200);
    expect((await call('GET', '/api/me', bob.token)).json().cosmetics).toEqual({
      avatar: 'avatar_nova',
      frame: 'frame_bronze',
      badge: 'badge_inviter',
    });
  });

  it('禁用物品展示回退默认且不可新佩戴，重新启用恢复；可清空槽位', async () => {
    const disable = await call('PATCH', '/api/admin/cosmetics/frame_bronze', adminToken, { enabled: false });
    expect(disable.statusCode).toBe(200);
    expect((await call('GET', '/api/me', bob.token)).json().cosmetics).toEqual({
      avatar: 'avatar_nova',
      frame: null,
      badge: 'badge_inviter',
    });
    expect((await call('GET', '/api/invites', alice.token)).json().items[0].cosmetics).toEqual({
      avatar: 'avatar_nova',
      frame: null,
      badge: 'badge_inviter',
    });
    const aliceCosmetics = await call('GET', '/api/cosmetics', alice.token);
    expect(aliceCosmetics.json().catalog.some((i: { code: string }) => i.code === 'frame_bronze')).toBe(false);
    expect(aliceCosmetics.json().owned.find((i: { code: string }) => i.code === 'frame_bronze')).toMatchObject({
      enabled: false,
    });
    expect(aliceCosmetics.json().equipped.frame).toBeNull();

    const reEquipDisabled = await call('PATCH', '/api/me/cosmetics', alice.token, { frame: 'frame_bronze' });
    expect(reEquipDisabled.statusCode).toBe(400);
    assertErrorShape(reEquipDisabled.json(), 'VALIDATION_ERROR');
    const stored = await ctx.bundle.db.select().from(users).where(eq(users.id, bob.userId));
    expect(stored[0].frameCosmetic).toBe('frame_bronze');

    expect((await call('PATCH', '/api/admin/cosmetics/frame_bronze', adminToken, { enabled: true })).statusCode).toBe(200);
    expect((await call('GET', '/api/me', bob.token)).json().cosmetics.frame).toBe('frame_bronze');

    const clear = await call('PATCH', '/api/me/cosmetics', alice.token, { badge: null });
    expect(clear.statusCode, clear.body).toBe(200);
    expect(clear.json().equipped).toEqual({ avatar: 'avatar_nova', frame: 'frame_bronze', badge: null });
    expect((await call('GET', '/api/me', alice.token)).json().cosmetics.badge).toBeNull();
    const aliceStored = await ctx.bundle.db.select().from(users).where(eq(users.id, alice.userId));
    expect(aliceStored[0].badgeCosmetic).toBeNull();
  });
});
