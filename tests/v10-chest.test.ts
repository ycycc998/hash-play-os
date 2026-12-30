import { createHash, createHmac } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admins,
  auditLogs,
  chestPools,
  featureFlags,
  pointLedger,
  userChestOpenings,
  userCosmetics,
} from '@hash-play/database';
import { deriveChestRoll, pickChestLoot } from '@hash-play/game-engine';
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

function independentRoll(serverSeed: string, clientSeed: string, nonce: number): number {
  return parseInt(createHmac('sha256', serverSeed).update(`${clientSeed}:${nonce}`, 'utf8').digest('hex').slice(0, 8), 16) % 10000;
}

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

const FORBIDDEN_KEYS = ['bet', 'odds', 'payout', 'stake', 'wager', 'jackpot', 'deposit', 'withdraw', 'transfer', 'price', 'cost', 'paid'];
function expectNoPaidFields(body: unknown) {
  const keys = new Set(collectKeys(body).map((k) => k.toLowerCase()));
  for (const key of FORBIDDEN_KEYS) expect(keys.has(key), `unexpected key ${key}`).toBe(false);
}

const HP_ONLY_LOOT = [
  { code: 'hp_only', nameKey: 'chests.loot.hp_only', kind: 'hp' as const, amount: 5, probability: 100 },
];
const BADGE_ONLY_LOOT = [
  { code: 'badge_only', nameKey: 'chests.loot.badge_only', kind: 'cosmetic' as const, cosmeticCode: 'badge_first_challenge', probability: 100 },
];

describe('V1.0 M4-B15 探索宝箱引擎（纯函数，可独立复算）', () => {
  it('pickChestLoot 边界严格按累计概率（probability*100）命中且覆盖 0–9999 全范围', () => {
    const table = [
      { code: 'a', probability: 60 },
      { code: 'b', probability: 25 },
      { code: 'c', probability: 10 },
      { code: 'd', probability: 5 },
    ];
    expect(pickChestLoot(table, 0).code).toBe('a');
    expect(pickChestLoot(table, 5999).code).toBe('a');
    expect(pickChestLoot(table, 6000).code).toBe('b');
    expect(pickChestLoot(table, 8499).code).toBe('b');
    expect(pickChestLoot(table, 8500).code).toBe('c');
    expect(pickChestLoot(table, 9499).code).toBe('c');
    expect(pickChestLoot(table, 9500).code).toBe('d');
    expect(pickChestLoot(table, 9999).code).toBe('d');
    const counts: Record<string, number> = { a: 0, b: 0, c: 0, d: 0 };
    for (let roll = 0; roll <= 9999; roll++) counts[pickChestLoot(table, roll).code]++;
    expect(counts).toEqual({ a: 6000, b: 2500, c: 1000, d: 500 });
    // 概率和不为 100 直接拒绝
    expect(() => pickChestLoot([{ code: 'x', probability: 60 }], 0)).toThrow(/sum to 100/);
    expect(() => pickChestLoot(table, 10000)).toThrow(/Invalid roll/);
  });

  it('deriveChestRoll 复用 HMAC-SHA256 前 8 位 hex mod 10000（nonce 固定 0）', () => {
    const samples = [
      { serverSeed: 'a'.repeat(64), clientSeed: 'user-1' },
      { serverSeed: createHash('sha256').update('chest-seed').digest('hex'), clientSeed: '玩家:seed' },
    ];
    for (const sample of samples) {
      const roll = deriveChestRoll(sample.serverSeed, sample.clientSeed);
      expect(roll).toBe(independentRoll(sample.serverSeed, sample.clientSeed, 0));
      expect(roll).toBeGreaterThanOrEqual(0);
      expect(roll).toBeLessThanOrEqual(9999);
    }
  });
});

describe('V1.0 M4-B15 探索宝箱 API（v10.explore_chest）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let nextTelegramId = 1370000;
  let itemCounter = 0;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `ch${id}`, first_name: `Ch${id}` };
  };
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

  async function setFlag(enabled: boolean) {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v10.explore_chest'));
  }

  const patchChest = (code: string, payload: object, token = operatorToken) =>
    call('PATCH', `/api/admin/chests/${code}`, token, payload);
  const open = (token: string, code: string, payload: object) =>
    call('POST', `/api/chests/${code}/open`, token, payload);
  const newKey = () => `chest-open-${itemCounter++}`;

  async function expectDbError(promise: Promise<unknown>, pattern: RegExp) {
    let caught: unknown;
    try {
      await promise;
    } catch (error) {
      caught = error;
    }
    expect(caught, 'expected database error').toBeTruthy();
    const e = caught as { message?: string; cause?: { message?: string; cause?: { message?: string } } };
    const text = [e?.message, e?.cause?.message, e?.cause?.cause?.message].filter(Boolean).join(' | ');
    expect(text).toMatch(pattern);
  }

  async function getCommitment(token: string): Promise<string> {
    const res = await call('GET', '/api/chests', token);
    expect(res.statusCode, res.body).toBe(200);
    return res.json().commitment.serverSeedHash as string;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    const login = await call('POST', '/api/admin/login', undefined, {
      username: TEST_ADMIN_USERNAME,
      password: TEST_ADMIN_PASSWORD,
    });
    expect(login.statusCode).toBe(200);
    adminToken = login.json().token;
    const [root] = await ctx.bundle.db.select().from(admins);
    for (const role of ['operator', 'viewer'] as const) {
      const username = `ch_${role}`;
      await ctx.bundle.db
        .insert(admins)
        .values({ username, role, passwordHash: root!.passwordHash })
        .onConflictDoNothing();
      const res = await call('POST', '/api/admin/login', undefined, { username, password: TEST_ADMIN_PASSWORD });
      expect(res.statusCode).toBe(200);
      if (role === 'operator') operatorToken = res.json().token;
      else viewerToken = res.json().token;
    }
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('默认关闭：flag 默认 false，宝箱全部接口 403 FEATURE_DISABLED；种子概率表合计 100% 且默认停用', async () => {
    const features = await call('GET', '/api/admin/features', adminToken);
    expect(features.json().items.find((f: { key: string }) => f.key === 'v10.explore_chest')).toMatchObject({
      enabled: false,
      requiresApproval: false,
    });
    const seeds = await ctx.bundle.db.select().from(chestPools);
    expect(seeds.length).toBeGreaterThanOrEqual(2);
    for (const pool of seeds) {
      const table = pool.lootTableJson as Array<{ probability: number }>;
      expect(table.reduce((sum, entry) => sum + entry.probability, 0)).toBe(100);
      expect(pool.enabled).toBe(false);
    }

    const alice = await loginTelegram(ctx, newUser());
    for (const [method, url, token, payload] of [
      ['GET', '/api/chests', alice.token, undefined],
      ['GET', '/api/chests/commitment', alice.token, undefined],
      ['POST', '/api/chests/explore_basic/open', alice.token, { idempotencyKey: 'x' }],
      ['GET', '/api/admin/chests', adminToken, undefined],
      ['PATCH', '/api/admin/chests/explore_basic', adminToken, { enabled: true }],
    ] as const) {
      const res = await call(method, url, token, payload as object | undefined);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(res.json(), 'FEATURE_DISABLED');
    }
    expect((await call('GET', '/api/chests')).statusCode).toBe(401);
    expect((await call('POST', '/api/chests/explore_basic/open', adminToken, { idempotencyKey: 'x' })).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/chests', alice.token)).statusCode).toBe(401);
  });

  it('管理端配置：概率和必须严格 100%（错误 400）；DB 触发器兜底；viewer 403 并审计；写审计', async () => {
    await setFlag(true);
    const list = await call('GET', '/api/admin/chests', operatorToken);
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(2);
    const basic = list.json().items.find((c: { code: string }) => c.code === 'explore_basic');
    expect(basic).toMatchObject({ enabled: false, cooldownSeconds: 3600, dailyLimit: 3 });
    expect(basic.lootTable.reduce((sum: number, e: { probability: number }) => sum + e.probability, 0)).toBe(100);

    for (const lootTable of [
      [{ code: 'a', kind: 'hp', amount: 1, probability: 99 }],
      [{ code: 'a', kind: 'hp', amount: 1, probability: 60 }, { code: 'b', kind: 'xp', amount: 2, probability: 41 }],
      [{ code: 'a', kind: 'hp', amount: 1, probability: 0 }, { code: 'b', kind: 'xp', amount: 2, probability: 100 }],
      [{ code: 'a', kind: 'hp', amount: 1, probability: 60.5 }],
      [{ code: 'a', kind: 'hp', amount: 0, probability: 100 }],
      [{ code: 'a', kind: 'xp', amount: 3, probability: 50 }, { code: 'a', kind: 'hp', amount: 3, probability: 50 }],
      [{ code: 'a', kind: 'cosmetic', cosmeticCode: 'not_a_cosmetic', probability: 100 }],
      [{ code: 'a', kind: 'cosmetic', probability: 100 }],
    ]) {
      const res = await patchChest('explore_basic', { lootTable });
      expect(res.statusCode, JSON.stringify(lootTable)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
    for (const body of [
      { enabled: true, price: 99 },
      { enabled: true, costHp: 10 },
      { enabled: true, lootTable: [{ code: 'a', kind: 'hp', amount: 1, probability: 100, price: 1 }] },
      {},
      { enabled: 'true' },
      { dailyLimit: 0 },
    ]) {
      const res = await patchChest('explore_basic', body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }

    // 数据库触发器兜底：绕过服务层直接写不合法概率表也会被拒绝
    await expectDbError(
      ctx.bundle.db
        .update(chestPools)
        .set({ lootTableJson: [{ code: 'a', kind: 'hp', amount: 1, probability: 60 }] })
        .where(eq(chestPools.code, 'explore_basic')),
      /chest_loot_table_invalid/,
    );

    // viewer 写：403 并持久化拒绝审计
    const denied = await patchChest('explore_basic', { enabled: true }, viewerToken);
    expect(denied.statusCode).toBe(403);
    assertErrorShape(denied.json(), 'ADMIN_FORBIDDEN');
    const deniedLogs = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.chest.write_denied'));
    expect(deniedLogs.some((row) => row.targetId === 'explore_basic')).toBe(true);

    const missing = await patchChest('missing_pool', { enabled: true });
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'CHEST_NOT_FOUND');

    // 合法更新：概率表 / 冷却 / 日限 / 启停，并写审计
    const updated = await patchChest('explore_basic', {
      enabled: true,
      cooldownSeconds: 0,
      dailyLimit: 3,
      lootTable: HP_ONLY_LOOT,
    });
    expect(updated.statusCode, updated.body).toBe(200);
    expectNoPaidFields(updated.json());
    expect(updated.json().chest).toMatchObject({ enabled: true, cooldownSeconds: 0, dailyLimit: 3 });
    expect(updated.json().chest.lootTable).toEqual([
      { code: 'hp_only', nameKey: 'chests.loot.hp_only', kind: 'hp', amount: 5, cosmeticCode: null, probability: 100 },
    ]);
    const audit = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.chest.updated'));
    const row = audit.find((r) => r.targetId === 'explore_basic');
    expect(row).toBeTruthy();
    const meta = row!.meta as { before?: { lootTable?: unknown[] }; after?: { enabled?: boolean } };
    expect(meta.after?.enabled).toBe(true);
    expect(meta.before?.lootTable?.length).toBe(4);
  });

  it('公开概率表 + 免费开箱：承诺-揭示可独立复算、固定 HP 奖励写账本、幂等与承诺轮换', async () => {
    const alice = await loginTelegram(ctx, newUser());
    const list = await call('GET', '/api/chests', alice.token);
    expect(list.statusCode, list.body).toBe(200);
    expect(list.headers['cache-control']).toBe('no-store');
    expectNoPaidFields(list.json());
    expect(list.json().items).toHaveLength(1);
    const chest = list.json().items[0];
    expect(chest).toMatchObject({ code: 'explore_basic', cooldownSeconds: 0, dailyLimit: 3, openedToday: 0, remainingToday: 3 });
    expect(chest.lootTable).toEqual([
      { code: 'hp_only', nameKey: 'chests.loot.hp_only', kind: 'hp', amount: 5, cosmeticCode: null, probability: 100 },
    ]);
    expect(chest.lootTable.reduce((s: number, e: { probability: number }) => s + e.probability, 0)).toBe(100);
    const commitmentHash = list.json().commitment.serverSeedHash as string;
    expect(commitmentHash).toMatch(/^[a-f0-9]{64}$/);

    const key = newKey();
    const opened = await open(alice.token, 'explore_basic', {
      commitmentHash,
      idempotencyKey: key,
      clientSeed: 'chest-client-seed',
    });
    expect(opened.statusCode, opened.body).toBe(200);
    expectNoPaidFields(opened.json());
    expect(opened.json().replayed).toBe(false);
    const opening = opened.json().opening;
    expect(opening).toMatchObject({
      poolCode: 'explore_basic',
      lootCode: 'hp_only',
      clientSeed: 'chest-client-seed',
      nonce: 0,
      idempotencyKey: key,
    });
    expect(opening.serverSeedHash).toBe(commitmentHash);
    expect(createHash('sha256').update(opening.serverSeed).digest('hex')).toBe(commitmentHash);
    const expectedRoll = independentRoll(opening.serverSeed, opening.clientSeed, 0);
    expect(opening.roll).toBe(expectedRoll);
    expect(opening.reward).toEqual({ lootCode: 'hp_only', kind: 'hp', amount: 5, cosmeticCode: null, granted: true });
    expect(opened.json().chest).toMatchObject({ openedToday: 1, remainingToday: 2 });
    expect(opened.json().nextCommitment.serverSeedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(opened.json().nextCommitment.serverSeedHash).not.toBe(commitmentHash);
    expect(opened.json().points.hp).toBe(5);

    const ledger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, alice.userId));
    const hpRows = ledger.filter((row) => row.reason === 'chest_open');
    expect(hpRows).toHaveLength(1);
    expect(hpRows[0]).toMatchObject({
      currency: 'HP',
      delta: 5,
      refType: 'chest_opening',
      refId: opening.id,
      idempotencyKey: `chest:${opening.id}:HP`,
    });

    // 同 key 重试返回原记录，不重复发奖/不消耗新承诺
    const replay = await open(alice.token, 'explore_basic', {
      commitmentHash,
      idempotencyKey: key,
      clientSeed: 'chest-client-seed',
    });
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json().replayed).toBe(true);
    expect(replay.json().opening.id).toBe(opening.id);
    expect(replay.json().nextCommitment.serverSeedHash).toBe(opened.json().nextCommitment.serverSeedHash);
    const openingsAfterReplay = await ctx.bundle.db
      .select()
      .from(userChestOpenings)
      .where(eq(userChestOpenings.userId, alice.userId));
    expect(openingsAfterReplay).toHaveLength(1);
    const ledgerAfterReplay = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, alice.userId));
    expect(ledgerAfterReplay.filter((row) => row.reason === 'chest_open')).toHaveLength(1);

    // 同 key 不同 clientSeed / 不同宝箱 → 409 IDEMPOTENCY_CONFLICT
    const diffSeed = await open(alice.token, 'explore_basic', {
      idempotencyKey: key,
      clientSeed: 'another-seed',
    });
    expect(diffSeed.statusCode).toBe(409);
    assertErrorShape(diffSeed.json(), 'IDEMPOTENCY_CONFLICT');
    await patchChest('explore_frame', { enabled: true, cooldownSeconds: 0, dailyLimit: 1 });
    const otherChest = await open(alice.token, 'explore_frame', { idempotencyKey: key });
    expect(otherChest.statusCode).toBe(409);
    assertErrorShape(otherChest.json(), 'IDEMPOTENCY_CONFLICT');

    // 过期承诺 → 409 COMMITMENT_MISMATCH，且不消耗当前承诺
    const stale = await open(alice.token, 'explore_basic', {
      commitmentHash,
      idempotencyKey: newKey(),
    });
    expect(stale.statusCode).toBe(409);
    assertErrorShape(stale.json(), 'COMMITMENT_MISMATCH');
    expect((await ctx.bundle.db.select().from(userChestOpenings).where(eq(userChestOpenings.userId, alice.userId))).length).toBe(1);
    const freshHash = await getCommitment(alice.token);
    expect(freshHash).toBe(opened.json().nextCommitment.serverSeedHash);
    const second = await open(alice.token, 'explore_basic', { commitmentHash: freshHash, idempotencyKey: newKey() });
    expect(second.statusCode, second.body).toBe(200);
    expect(second.json().points.hp).toBe(10);
  });

  it('抽中装饰：写入 user_cosmetics（幂等不重复），奖励仅平台内装饰', async () => {
    const bob = await loginTelegram(ctx, newUser());
    const patched = await patchChest('explore_basic', {
      enabled: true,
      cooldownSeconds: 0,
      dailyLimit: 5,
      lootTable: BADGE_ONLY_LOOT,
    });
    expect(patched.statusCode, patched.body).toBe(200);
    const hash = await getCommitment(bob.token);
    const first = await open(bob.token, 'explore_basic', { commitmentHash: hash, idempotencyKey: newKey() });
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json().opening.reward).toEqual({
      lootCode: 'badge_only',
      kind: 'cosmetic',
      amount: 0,
      cosmeticCode: 'badge_first_challenge',
      granted: true,
    });
    const owned = await ctx.bundle.db
      .select()
      .from(userCosmetics)
      .where(and(eq(userCosmetics.userId, bob.userId), eq(userCosmetics.cosmeticCode, 'badge_first_challenge')));
    expect(owned).toHaveLength(1);
    // 再次抽中同一装饰不报错、不重复
    const second = await open(bob.token, 'explore_basic', {
      commitmentHash: first.json().nextCommitment.serverSeedHash,
      idempotencyKey: newKey(),
    });
    expect(second.statusCode, second.body).toBe(200);
    const ownedAgain = await ctx.bundle.db
      .select()
      .from(userCosmetics)
      .where(and(eq(userCosmetics.userId, bob.userId), eq(userCosmetics.cosmeticCode, 'badge_first_challenge')));
    expect(ownedAgain).toHaveLength(1);
  });

  it('未获取承诺直接开箱 409 COMMITMENT_REQUIRED；GET /api/chests/commitment 可预取', async () => {
    const carol = await loginTelegram(ctx, newUser());
    const noCommit = await open(carol.token, 'explore_basic', { idempotencyKey: newKey() });
    expect(noCommit.statusCode).toBe(409);
    assertErrorShape(noCommit.json(), 'COMMITMENT_REQUIRED');
    const commitmentRes = await call('GET', '/api/chests/commitment', carol.token);
    expect(commitmentRes.statusCode).toBe(200);
    expect(commitmentRes.json().serverSeedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(typeof commitmentRes.json().createdAt).toBe('string');
    const opened = await open(carol.token, 'explore_basic', {
      commitmentHash: commitmentRes.json().serverSeedHash,
      idempotencyKey: newKey(),
    });
    expect(opened.statusCode, opened.body).toBe(200);
  });

  it('并发开箱：冷却内只成功 1 次（行锁强校验）', async () => {
    const dave = await loginTelegram(ctx, newUser());
    const patched = await patchChest('explore_basic', {
      enabled: true,
      cooldownSeconds: 3600,
      dailyLimit: 5,
      lootTable: HP_ONLY_LOOT,
    });
    expect(patched.statusCode, patched.body).toBe(200);
    const hash = await getCommitment(dave.token);
    const results = await Promise.all([
      open(dave.token, 'explore_basic', { commitmentHash: hash, idempotencyKey: newKey() }),
      open(dave.token, 'explore_basic', { commitmentHash: hash, idempotencyKey: newKey() }),
    ]);
    const ok = results.filter((res) => res.statusCode === 200);
    const cooldown = results.filter((res) => res.statusCode === 409);
    expect(ok).toHaveLength(1);
    expect(cooldown).toHaveLength(1);
    assertErrorShape(cooldown[0]!.json(), 'CHEST_COOLDOWN');
    const rows = await ctx.bundle.db.select().from(userChestOpenings).where(eq(userChestOpenings.userId, dave.userId));
    expect(rows).toHaveLength(1);
    const view = await call('GET', '/api/chests', dave.token);
    const chest = view.json().items.find((c: { code: string }) => c.code === 'explore_basic');
    expect(chest).toMatchObject({ openedToday: 1, remainingToday: 4 });
    expect(typeof chest.nextAvailableAt).toBe('string');
    expect(chest.nextAvailableAt).not.toBeNull();
  });

  it('并发开箱：日限内只成功 1 次；超过日限 409 CHEST_DAILY_LIMIT_REACHED', async () => {
    const erin = await loginTelegram(ctx, newUser());
    const patched = await patchChest('explore_basic', {
      enabled: true,
      cooldownSeconds: 0,
      dailyLimit: 1,
      lootTable: HP_ONLY_LOOT,
    });
    expect(patched.statusCode, patched.body).toBe(200);
    const hash = await getCommitment(erin.token);
    const results = await Promise.all([
      open(erin.token, 'explore_basic', { commitmentHash: hash, idempotencyKey: newKey() }),
      open(erin.token, 'explore_basic', { commitmentHash: hash, idempotencyKey: newKey() }),
    ]);
    const ok = results.filter((res) => res.statusCode === 200);
    const limited = results.filter((res) => res.statusCode === 409);
    expect(ok).toHaveLength(1);
    expect(limited).toHaveLength(1);
    assertErrorShape(limited[0]!.json(), 'CHEST_DAILY_LIMIT_REACHED');
    const rows = await ctx.bundle.db.select().from(userChestOpenings).where(eq(userChestOpenings.userId, erin.userId));
    expect(rows).toHaveLength(1);
    const thirdHash = await getCommitment(erin.token);
    const third = await open(erin.token, 'explore_basic', { commitmentHash: thirdHash, idempotencyKey: newKey() });
    expect(third.statusCode).toBe(409);
    assertErrorShape(third.json(), 'CHEST_DAILY_LIMIT_REACHED');
  });

  it('停用/未知宝箱、strict 拒绝付费字段、抽中记录只追加触发器', async () => {
    expect((await patchChest('explore_basic', { enabled: false })).statusCode).toBe(200);
    expect((await patchChest('explore_frame', { enabled: false })).statusCode).toBe(200);
    const frank = await loginTelegram(ctx, newUser());
    const list = await call('GET', '/api/chests', frank.token);
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toEqual([]);
    const disabled = await open(frank.token, 'explore_basic', { idempotencyKey: newKey() });
    expect(disabled.statusCode).toBe(403);
    assertErrorShape(disabled.json(), 'CHEST_DISABLED');
    const missing = await open(frank.token, 'missing_pool', { idempotencyKey: newKey() });
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'CHEST_NOT_FOUND');
    for (const body of [
      { idempotencyKey: 'k', price: 10 },
      { idempotencyKey: 'k', paid: true },
      { idempotencyKey: '' },
      { idempotencyKey: 'k', commitmentHash: 'not-hex' },
    ]) {
      const res = await open(frank.token, 'explore_basic', body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }

    // 抽取记录只追加：直写 UPDATE/DELETE 被触发器拒绝
    const [openingRow] = await ctx.bundle.db.select().from(userChestOpenings).limit(1);
    expect(openingRow).toBeTruthy();
    await expectDbError(
      ctx.bundle.db.update(userChestOpenings).set({ roll: (openingRow!.roll + 1) % 10000 }).where(eq(userChestOpenings.id, openingRow!.id)),
      /user_chest_openings_immutable/,
    );
    await expectDbError(
      ctx.bundle.db.delete(userChestOpenings).where(eq(userChestOpenings.id, openingRow!.id)),
      /user_chest_openings_immutable/,
    );
    expect((await ctx.bundle.db.select().from(userChestOpenings).where(eq(userChestOpenings.id, openingRow!.id)))).toHaveLength(1);
  });
});
