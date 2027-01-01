import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  achievementDefinitions,
  admins,
  auditLogs,
  cosmeticItems,
  featureFlags,
  notifications,
  pointLedger,
  seasonTasks,
  seasons,
  stageDefinitions,
  userAchievements,
  userCosmetics,
  userSeasonClaims,
  userStageProgress,
} from '@hash-play/database';
import type { CollectionResponse } from '@hash-play/shared-types';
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

const FORBIDDEN_TEXT = /提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/;
const FORBIDDEN_KEYS = [
  'telegramid',
  'telegram_id',
  'username',
  'userid',
  'user_id',
  'firstname',
  'lastname',
  'nickname',
  'bet',
  'odds',
  'payout',
  'stake',
  'wager',
  'deposit',
  'withdraw',
  'transfer',
  'price',
  'trade',
];

function collectKeys(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, out);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      out.push(key);
      collectKeys(child, out);
    }
  }
  return out;
}

function expectCleanPayload(body: unknown, bannedSubstrings: string[] = []) {
  const keys = new Set(collectKeys(body).map((k) => k.toLowerCase()));
  for (const key of FORBIDDEN_KEYS) {
    expect(keys.has(key), `unexpected key ${key}`).toBe(false);
  }
  const text = JSON.stringify(body);
  expect(text).not.toMatch(FORBIDDEN_TEXT);
  for (const banned of bannedSubstrings) {
    expect(text.includes(banned), `response must not include ${banned}`).toBe(false);
  }
}

describe('V1.1 M5.3 收藏聚合 API（M5-B08，v11.collection）', () => {
  let ctx: TestContext;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let carol: AuthedUser;
  let adminToken: string;
  let viewerToken: string;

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

  async function setCollectionFlag(enabled: boolean) {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v11.collection'));
  }

  async function sliceCounts(userId: string) {
    return {
      achievements: (await ctx.bundle.db.select().from(userAchievements)).filter((r) => r.userId === userId).length,
      cosmetics: (await ctx.bundle.db.select().from(userCosmetics)).filter((r) => r.userId === userId).length,
      stages: (await ctx.bundle.db.select().from(userStageProgress)).filter((r) => r.userId === userId).length,
      claims: (await ctx.bundle.db.select().from(userSeasonClaims)).filter((r) => r.userId === userId).length,
      ledger: (await ctx.bundle.db.select().from(pointLedger)).filter((r) => r.userId === userId).length,
    };
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await loginTelegram(ctx, { id: 1550001, username: 'col_alice', first_name: 'Alice' });
    bob = await loginTelegram(ctx, { id: 1550002, username: 'col_bob', first_name: 'Bob' }, { ref: alice.inviteCode });
    carol = await loginTelegram(ctx, { id: 1550003, username: 'col_carol', first_name: 'Carol' });

    const login = await call('POST', '/api/admin/login', undefined, {
      username: TEST_ADMIN_USERNAME,
      password: TEST_ADMIN_PASSWORD,
    });
    adminToken = login.json().token;
    const [root] = await ctx.bundle.db.select().from(admins).where(eq(admins.username, TEST_ADMIN_USERNAME));
    await ctx.bundle.db
      .insert(admins)
      .values({ username: 'col_viewer', role: 'viewer', passwordHash: root!.passwordHash });
    viewerToken = (
      await call('POST', '/api/admin/login', undefined, { username: 'col_viewer', password: TEST_ADMIN_PASSWORD })
    ).json().token;
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('默认关闭：未登录 401、管理员/viewer token 401、flag 关 403 FEATURE_DISABLED；只读无写入口', async () => {
    const unauth = await call('GET', '/api/collection');
    expect(unauth.statusCode).toBe(401);
    assertErrorShape(unauth.json(), 'UNAUTHORIZED');
    for (const token of [adminToken, viewerToken]) {
      const res = await call('GET', '/api/collection', token);
      expect(res.statusCode, res.body).toBe(401);
      assertErrorShape(res.json(), 'UNAUTHORIZED');
    }
    const disabled = await call('GET', '/api/collection', alice.token);
    expect(disabled.statusCode).toBe(403);
    assertErrorShape(disabled.json(), 'FEATURE_DISABLED');
    // 无写入口（POST/PATCH 不走用户路由）
    expect((await call('POST', '/api/collection', alice.token, {})).statusCode).toBe(404);
    expect((await call('PATCH', '/api/collection', alice.token, {})).statusCode).toBe(404);
    expect(await ctx.bundle.db.select().from(userAchievements)).toEqual([]);
  });

  it('开启后空数据：真实目录总数 + 0 计数，全部 locked/unowned；只读不写库；零敏感字段', async () => {
    await setCollectionFlag(true);
    const ledgerBefore = await ctx.bundle.db.select().from(pointLedger);
    const notificationsBefore = await ctx.bundle.db.select().from(notifications);
    const auditBefore = await ctx.bundle.db.select().from(auditLogs);

    const res = await call('GET', '/api/collection', alice.token);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json() as CollectionResponse;
    expect(Object.keys(body).sort()).toEqual(['achievements', 'cosmetics', 'seasons', 'stages']);

    // 目录总数来自真实种子（成就 7 / 装饰 14 / 关卡 5），与独立 SQL 计数一致
    const enabledAch = await ctx.bundle.db
      .select()
      .from(achievementDefinitions)
      .where(eq(achievementDefinitions.enabled, true));
    const enabledCos = await ctx.bundle.db
      .select()
      .from(cosmeticItems)
      .where(eq(cosmeticItems.enabled, true));
    const enabledStages = await ctx.bundle.db
      .select()
      .from(stageDefinitions)
      .where(eq(stageDefinitions.enabled, true));
    expect(body.achievements.totalCount).toBe(enabledAch.length);
    expect(body.cosmetics.totalCount).toBe(enabledCos.length);
    expect(body.stages.totalCount).toBe(enabledStages.length);
    expect(body.achievements.totalCount).toBe(7);
    expect(body.achievements.unlockedCount).toBe(0);
    expect(body.achievements.items.map((i) => i.code)).toEqual([
      'first_round',
      'rounds_10',
      'rounds_50',
      'invite_1',
      'level_2',
      'hp_100',
      'explorer_3',
    ]);
    expect(body.achievements.items.every((i) => i.unlocked === false && i.unlockedAt === null)).toBe(true);
    expect(body.achievements.items.every((i) => typeof i.nameKey === 'string' && i.nameKey.startsWith('achievements.'))).toBe(true);

    expect(body.cosmetics.totalCount).toBe(14);
    expect(body.cosmetics.ownedCount).toBe(0);
    expect(body.cosmetics.items).toHaveLength(14);
    expect(body.cosmetics.items.every((i) => i.owned === false)).toBe(true);
    expect(body.cosmetics.items.map((i) => i.code).slice(0, 3)).toEqual(['avatar_default', 'avatar_nova', 'avatar_pixel']);
    expect(new Set(body.cosmetics.items.map((i) => i.type))).toEqual(new Set(['avatar', 'frame', 'badge']));
    expect(body.cosmetics.items.every((i) => i.code.startsWith(i.type === 'avatar' ? 'avatar_' : i.type === 'frame' ? 'frame_' : 'badge_'))).toBe(true);
    expect(body.cosmetics.items.every((i) => i.assetKey === i.code && i.nameKey.startsWith('cosmetics.'))).toBe(true);

    expect(body.stages).toEqual({ clearedCount: 0, totalCount: 5 });
    expect(body.seasons).toEqual({ claimedTaskCount: 0 });

    expectCleanPayload(body, ['col_alice', '1550001']);
    // 只读：不新增账本/通知/审计，不写任何用户事实表
    expect((await ctx.bundle.db.select().from(pointLedger)).length).toBe(ledgerBefore.length);
    expect((await ctx.bundle.db.select().from(notifications)).length).toBe(notificationsBefore.length);
    expect((await ctx.bundle.db.select().from(auditLogs)).length).toBe(auditBefore.length);
    expect(await sliceCounts(alice.userId)).toEqual({ achievements: 0, cosmetics: 0, stages: 0, claims: 0, ledger: 0 });
  });

  it('有真实数据：已解锁成就 / 已拥有装饰 / 已通关关卡 / 历史赛季已领任务计数，逐项与库内事实一致且按用户隔离', async () => {
    // bob：解锁 1 个成就（first_round）
    const unlockedAt = new Date('2027-01-01T03:00:00.000Z');
    await ctx.bundle.db
      .insert(userAchievements)
      .values({ userId: bob.userId, achievementCode: 'first_round', unlockedAt, claimedAt: unlockedAt });

    // bob：拥有 2 个内置装饰（avatar_nova / frame_gold）
    await ctx.bundle.db.insert(userCosmetics).values([
      { userId: bob.userId, cosmeticCode: 'avatar_nova' },
      { userId: bob.userId, cosmeticCode: 'frame_gold' },
    ]);

    // bob：通关 stage 1，stage 2 仅尝试未通关
    await ctx.bundle.db.insert(userStageProgress).values([
      { userId: bob.userId, stageNo: 1, bestRoll: 10, clearedAt: new Date('2027-01-01T04:00:00.000Z'), claimedAt: null },
      { userId: bob.userId, stageNo: 2, bestRoll: 5, clearedAt: null, claimedAt: null },
    ]);

    // bob：历史赛季已领 2 个任务；carol：1 个任务
    const [season] = await ctx.bundle.db.select().from(seasons).where(eq(seasons.code, 'v11_s1_free'));
    expect(season).toBeDefined();
    const tasks = await ctx.bundle.db
      .select()
      .from(seasonTasks)
      .where(eq(seasonTasks.seasonId, season!.id));
    expect(tasks.length).toBeGreaterThanOrEqual(2);
    await ctx.bundle.db.insert(userSeasonClaims).values([
      { userId: bob.userId, seasonId: season!.id, taskId: tasks[0]!.id },
      { userId: bob.userId, seasonId: season!.id, taskId: tasks[1]!.id },
      { userId: carol.userId, seasonId: season!.id, taskId: tasks[0]!.id },
    ]);

    const ledgerBefore = (await ctx.bundle.db.select().from(pointLedger)).length;
    const notificationsBefore = (await ctx.bundle.db.select().from(notifications)).length;

    const bobRes = await call('GET', '/api/collection', bob.token);
    expect(bobRes.statusCode, bobRes.body).toBe(200);
    const bobBody = bobRes.json() as CollectionResponse;
    expect(bobBody.achievements.unlockedCount).toBe(1);
    expect(bobBody.achievements.totalCount).toBe(7);
    expect(bobBody.achievements.items.find((i) => i.code === 'first_round')).toEqual({
      code: 'first_round',
      nameKey: 'achievements.first_round.name',
      unlocked: true,
      unlockedAt: unlockedAt.toISOString(),
    });
    expect(bobBody.achievements.items.filter((i) => i.unlocked).map((i) => i.code)).toEqual(['first_round']);

    expect(bobBody.cosmetics.ownedCount).toBe(2);
    expect(bobBody.cosmetics.totalCount).toBe(14);
    expect(bobBody.cosmetics.items.filter((i) => i.owned).map((i) => i.code)).toEqual(['avatar_nova', 'frame_gold']);
    expect(bobBody.cosmetics.items.find((i) => i.code === 'frame_gold')).toEqual({
      code: 'frame_gold',
      type: 'frame',
      nameKey: 'cosmetics.frame_gold.name',
      assetKey: 'frame_gold',
      owned: true,
    });

    expect(bobBody.stages).toEqual({ clearedCount: 1, totalCount: 5 });
    expect(bobBody.seasons).toEqual({ claimedTaskCount: 2 });
    expectCleanPayload(bobBody, ['col_bob', '1550002', bob.userId]);

    // 用户隔离：alice 无数据仍为 0；carol 仅自己的 1 条赛季领取
    const aliceBody = (await call('GET', '/api/collection', alice.token)).json() as CollectionResponse;
    expect(aliceBody.achievements.unlockedCount).toBe(0);
    expect(aliceBody.cosmetics.ownedCount).toBe(0);
    expect(aliceBody.stages.clearedCount).toBe(0);
    expect(aliceBody.seasons.claimedTaskCount).toBe(0);
    const carolBody = (await call('GET', '/api/collection', carol.token)).json() as CollectionResponse;
    expect(carolBody.seasons.claimedTaskCount).toBe(1);
    expect(carolBody.achievements.unlockedCount).toBe(0);

    // 只读：不写账本（不发奖励）、不创建通知
    expect((await ctx.bundle.db.select().from(pointLedger)).length).toBe(ledgerBefore);
    expect((await ctx.bundle.db.select().from(notifications)).length).toBe(notificationsBefore);
    // 与独立 SQL 计数对账
    const clearedRows = await ctx.bundle.db
      .select()
      .from(userStageProgress)
      .where(and(eq(userStageProgress.userId, bob.userId)));
    expect(bobBody.stages.clearedCount).toBe(clearedRows.filter((r) => r.clearedAt != null).length);
    const claimRows = await ctx.bundle.db
      .select()
      .from(userSeasonClaims)
      .where(eq(userSeasonClaims.userId, bob.userId));
    expect(bobBody.seasons.claimedTaskCount).toBe(claimRows.length);
  });

  it('禁用目录项不计入 items/totalCount；目录全禁用时返回 0/[]（空态）；恢复后恢复', async () => {
    // 禁用 1 个成就 / 1 个装饰 / 1 个关卡
    await ctx.bundle.db
      .update(achievementDefinitions)
      .set({ enabled: false })
      .where(eq(achievementDefinitions.code, 'explorer_3'));
    await ctx.bundle.db
      .update(cosmeticItems)
      .set({ enabled: false })
      .where(eq(cosmeticItems.code, 'badge_veteran'));
    await ctx.bundle.db
      .update(stageDefinitions)
      .set({ enabled: false })
      .where(eq(stageDefinitions.stageNo, 5));
    try {
      const bobBody = (await call('GET', '/api/collection', bob.token)).json() as CollectionResponse;
      expect(bobBody.achievements.totalCount).toBe(6);
      expect(bobBody.achievements.items.map((i) => i.code)).not.toContain('explorer_3');
      expect(bobBody.cosmetics.totalCount).toBe(13);
      expect(bobBody.cosmetics.items.map((i) => i.code)).not.toContain('badge_veteran');
      expect(bobBody.cosmetics.ownedCount).toBe(2);
      expect(bobBody.stages.totalCount).toBe(4);
      expect(bobBody.stages.clearedCount).toBe(1);

      // 全部目录禁用 → alice（无任何用户数据）返回 0 / []
      await ctx.bundle.db.update(achievementDefinitions).set({ enabled: false });
      await ctx.bundle.db.update(cosmeticItems).set({ enabled: false });
      await ctx.bundle.db.update(stageDefinitions).set({ enabled: false });
      const emptyRes = await call('GET', '/api/collection', alice.token);
      expect(emptyRes.statusCode, emptyRes.body).toBe(200);
      expect(emptyRes.json()).toEqual({
        achievements: { unlockedCount: 0, totalCount: 0, items: [] },
        cosmetics: { ownedCount: 0, totalCount: 0, items: [] },
        stages: { clearedCount: 0, totalCount: 0 },
        seasons: { claimedTaskCount: 0 },
      });
    } finally {
      await ctx.bundle.db.update(achievementDefinitions).set({ enabled: true });
      await ctx.bundle.db.update(cosmeticItems).set({ enabled: true });
      await ctx.bundle.db.update(stageDefinitions).set({ enabled: true });
    }
    const restored = (await call('GET', '/api/collection', bob.token)).json() as CollectionResponse;
    expect(restored.achievements.totalCount).toBe(7);
    expect(restored.cosmetics.totalCount).toBe(14);
    expect(restored.stages.totalCount).toBe(5);
  });

  it('再次关闭 flag：恢复 403 FEATURE_DISABLED 且不返回任何数据', async () => {
    await setCollectionFlag(false);
    const res = await call('GET', '/api/collection', bob.token);
    expect(res.statusCode).toBe(403);
    assertErrorShape(res.json(), 'FEATURE_DISABLED');
    expect(JSON.stringify(res.json())).not.toContain('first_round');
  });
});
