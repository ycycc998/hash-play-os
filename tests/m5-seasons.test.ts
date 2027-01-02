import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  admins,
  auditLogs,
  connectDb,
  featureFlags,
  gameRounds,
  MIGRATIONS_DIR,
  migrateHandle,
  pointLedger,
  puzzleDefinitions,
  queryRows,
  seasonTasks,
  seasons,
  userNotificationPrefs,
  userPrivacySettings,
  userPuzzleAttempts,
  userSeasonClaims,
  userStagePlays,
  userStreaks,
  userTaskProgress,
  users,
} from '@hash-play/database';
import { getDailyPeriodKey } from '@hash-play/point-engine';
import {
  SEASON_LIMITS,
  type AdminSeasonItem,
  type AdminSeasonsResponse,
  type ClaimSeasonResponse,
  type SeasonCurrentResponse,
  type SeasonsMeResponse,
} from '@hash-play/shared-types';
import { claimSeasonTask, getCurrentSeason } from '../apps/api/src/services/seasons';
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

const DAY_MS = 24 * 60 * 60 * 1000;
const HEX64 = 'a'.repeat(64);
const HEX64_HASH = 'b'.repeat(64);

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

const FORBIDDEN_KEYS = ['bet', 'odds', 'payout', 'stake', 'wager', 'jackpot', 'deposit', 'withdraw', 'transfer', 'telegramid', 'username', 'serverseed'];
const FORBIDDEN_TEXT = /提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/;
function expectCleanPayload(body: unknown) {
  const keys = new Set(collectKeys(body).map((k) => k.toLowerCase()));
  for (const key of FORBIDDEN_KEYS) expect(keys.has(key), `unexpected key ${key}`).toBe(false);
  expect(JSON.stringify(body)).not.toMatch(FORBIDDEN_TEXT);
}

describe('V1.1 M5-B01 迁移 0021：幂等、种子、约束与只追加触发器', () => {
  it('迁移应用 0021；6 个 v11 flag 默认关闭；示例赛季 draft + 7 任务合计 25 HP / 50 XP；重复执行幂等', async () => {
    const handle = await connectDb();
    try {
      const first = await migrateHandle(handle);
      expect(first.applied).toContain('0021_v11_retention.sql');
      expect(first.applied).toContain('0022_v11_factory_template.sql');
      expect(first.applied).toContain('0023_v10_third_party.sql');
      expect(first.applied).toHaveLength(28);

      const flags = await handle.db.select().from(featureFlags);
      expect(flags).toHaveLength(33);
      const v11 = flags.filter((f) => f.key.startsWith('v11.')).sort((a, b) => a.key.localeCompare(b.key));
      expect(v11.map((f) => f.key)).toEqual([
        'v11.collection',
        'v11.featured',
        'v11.leaderboard',
        'v11.notify_prefs',
        'v11.seasons',
        'v11.streak',
      ]);
      for (const flag of v11) {
        expect(flag).toMatchObject({ enabled: false, requiresApproval: false, approvedBy: null, approvedAt: null });
      }

      const [seed] = await handle.db.select().from(seasons).where(eq(seasons.code, 'v11_s1_free'));
      expect(seed).toMatchObject({ name: '免费赛季 S1', status: 'draft' });
      expect(seed!.startsAt.toISOString()).toBe('2027-01-03T17:00:00.000Z'); // 2027-01-04 00:00 +07
      expect(seed!.endsAt.toISOString()).toBe('2027-01-17T17:00:00.000Z'); // 2027-01-18 00:00 +07
      const tasks = await handle.db.select().from(seasonTasks).where(eq(seasonTasks.seasonId, seed!.id));
      expect(tasks).toHaveLength(7);
      const sumHp = tasks.reduce((sum, t) => sum + t.rewardHp, 0);
      const sumXp = tasks.reduce((sum, t) => sum + t.rewardXp, 0);
      expect(sumHp).toBe(25);
      expect(sumXp).toBe(50);
      expect(sumHp).toBeLessThanOrEqual(25);
      expect(sumXp).toBeLessThanOrEqual(50);
      expect(tasks.map((t) => t.code).sort()).toEqual([
        's_duel_1',
        's_explore_1',
        's_play_15',
        's_play_25',
        's_play_5',
        's_puzzle_1',
        's_signin_3',
      ]);
      // 不写任何用户数据
      expect(await handle.db.select().from(userSeasonClaims)).toEqual([]);
      expect(await handle.db.select().from(userStreaks)).toEqual([]);

      // 已有状态在重复执行原 SQL 时保留（ON CONFLICT DO NOTHING）
      await handle.db.update(featureFlags).set({ enabled: true }).where(eq(featureFlags.key, 'v11.seasons'));
      const migrationSql = readFileSync(join(MIGRATIONS_DIR, '0021_v11_retention.sql'), 'utf8');
      const raw = handle.raw as { exec(sql: string): Promise<unknown> };
      await raw.exec(migrationSql);
      await raw.exec(migrationSql);
      expect((await handle.db.select().from(featureFlags)).filter((f) => f.key.startsWith('v11.'))).toHaveLength(6);
      expect((await handle.db.select().from(featureFlags).where(eq(featureFlags.key, 'v11.seasons')))[0].enabled).toBe(true);
      expect(await handle.db.select().from(seasons)).toHaveLength(1);
      expect(await handle.db.select().from(seasonTasks)).toHaveLength(7);
      await handle.db.update(featureFlags).set({ enabled: false }).where(eq(featureFlags.key, 'v11.seasons'));
      expect((await migrateHandle(handle)).applied).toEqual([]);
    } finally {
      await handle.close();
    }
  });

  it('CHECK 约束、索引、隐私/通知偏好默认值与 user_season_claims 只追加触发器', async () => {
    const handle = await connectDb();
    try {
      await migrateHandle(handle);
      const db = handle.db;
      const [user] = await db.insert(users).values({ telegramId: 9900001, inviteCode: 'MIGTEST1' }).returning();
      const [season] = await db.select().from(seasons).where(eq(seasons.code, 'v11_s1_free'));
      const [task] = await db.select().from(seasonTasks).where(eq(seasonTasks.seasonId, season!.id)).limit(1);

      // seasons：ends_at > starts_at / status 枚举 / code 格式
      await expect(
        db.insert(seasons).values({
          code: 'bad_window',
          name: 'bad',
          startsAt: new Date('2027-02-01T00:00:00Z'),
          endsAt: new Date('2027-02-01T00:00:00Z'),
        }),
      ).rejects.toThrow();
      await expect(
        db.insert(seasons).values({
          code: 'bad_status',
          name: 'bad',
          startsAt: new Date('2027-02-01T00:00:00Z'),
          endsAt: new Date('2027-02-02T00:00:00Z'),
          status: 'running',
        }),
      ).rejects.toThrow();

      // season_tasks：target 1–100 / reward_hp 1–20 / reward_xp 1–40 / metric 枚举
      const baseTask = { seasonId: season!.id, code: 'x_task', metric: 'game_rounds', target: 1, rewardHp: 1, rewardXp: 1 };
      for (const bad of [
        { ...baseTask, code: 'bad_target_0', target: 0 },
        { ...baseTask, code: 'bad_target_101', target: 101 },
        { ...baseTask, code: 'bad_hp_0', rewardHp: 0 },
        { ...baseTask, code: 'bad_hp_21', rewardHp: 21 },
        { ...baseTask, code: 'bad_xp_0', rewardXp: 0 },
        { ...baseTask, code: 'bad_xp_41', rewardXp: 41 },
        { ...baseTask, code: 'bad_metric', metric: 'unknown_metric' },
      ]) {
        await expect(db.insert(seasonTasks).values(bad)).rejects.toThrow();
      }
      // 唯一 (season_id, code)
      await expect(
        db.insert(seasonTasks).values({ ...baseTask, code: task!.code }),
      ).rejects.toThrow();

      // user_streaks：longest >= current 且非负
      await expect(
        db.insert(userStreaks).values({ userId: user!.id, currentStreak: 5, longestStreak: 2 }),
      ).rejects.toThrow();
      await expect(
        db.insert(userStreaks).values({ userId: user!.id, currentStreak: -1, longestStreak: 0 }),
      ).rejects.toThrow();

      // 隐私默认关闭；通知偏好默认全开且 system 不可关
      const [privacy] = await db.insert(userPrivacySettings).values({ userId: user!.id }).returning();
      expect(privacy!.leaderboardOptIn).toBe(false);
      await expect(
        db.insert(userNotificationPrefs).values({ userId: user!.id, systemEnabled: false }),
      ).rejects.toThrow();
      const [prefs] = await db
        .insert(userNotificationPrefs)
        .values({ userId: user!.id, taskEnabled: false })
        .onConflictDoUpdate({ target: userNotificationPrefs.userId, set: { taskEnabled: false } })
        .returning();
      expect(prefs).toMatchObject({ taskEnabled: false, socialEnabled: true, seasonEnabled: true, systemEnabled: true });

      // user_season_claims 只追加：UPDATE / DELETE 触发 check_violation
      await db.insert(userSeasonClaims).values({ userId: user!.id, seasonId: season!.id, taskId: task!.id });
      const errorChain = (error: unknown): string => {
        const parts: string[] = [];
        let current: unknown = error;
        for (let depth = 0; depth < 5 && current; depth++) {
          const e = current as { message?: string; cause?: unknown };
          if (e.message) parts.push(e.message);
          current = e.cause;
        }
        return parts.join(' | ');
      };
      let updateError: unknown;
      try {
        await db.update(userSeasonClaims).set({ claimedAt: new Date() }).where(eq(userSeasonClaims.userId, user!.id));
      } catch (error) {
        updateError = error;
      }
      expect(errorChain(updateError)).toContain('user_season_claims_immutable');
      let deleteError: unknown;
      try {
        await db.delete(userSeasonClaims).where(eq(userSeasonClaims.userId, user!.id));
      } catch (error) {
        deleteError = error;
      }
      expect(errorChain(deleteError)).toContain('user_season_claims_immutable');

      // 索引存在：point_ledger(user_id, currency, created_at) 与 user_season_claims(season_id)
      const indexes = await queryRows<{ indexname: string }>(
        db,
        sql`select indexname from pg_indexes where tablename in ('point_ledger', 'user_season_claims')`,
      );
      const names = indexes.map((row) => row.indexname);
      expect(names).toContain('point_ledger_user_currency_created_idx');
      expect(names).toContain('user_season_claims_season_idx');
    } finally {
      await handle.close();
    }
  });
});

describe('V1.1 M5-B03 赛季 API（v11.seasons）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let carol: AuthedUser;
  let dave: AuthedUser;
  let erin: AuthedUser;
  let nextTelegramId = 1510000;
  let playCounter = 0;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `se${id}`, first_name: `Se${id}` };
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

  async function setSeasonsFlag(enabled: boolean) {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v11.seasons'));
  }

  async function playOnce(user: AuthedUser): Promise<void> {
    const key = `m5-season-round-${playCounter++}`;
    const commitment = await call('GET', '/api/games/commitment', user.token);
    expect(commitment.statusCode, commitment.body).toBe(200);
    const res = await call('POST', '/api/games/parity/play', user.token, { option: 'even', idempotencyKey: key });
    expect(res.statusCode, res.body).toBe(200);
  }

  async function insertRounds(userId: string, count: number, createdAt: Date, nonceStart: number): Promise<void> {
    for (let i = 0; i < count; i++) {
      await ctx.bundle.db.insert(gameRounds).values({
        userId,
        gameCode: 'parity',
        rulesVersion: 1,
        option: 'even',
        roll: 0,
        hit: true,
        clientSeed: 'test-client',
        serverSeed: 'test-server',
        serverSeedHash: 'test-hash',
        nonce: nonceStart + i,
        createdAt,
        revealedAt: createdAt,
      });
    }
  }

  const sampleTask = (code: string, extra: Record<string, unknown> = {}) => ({
    code,
    metric: 'game_rounds',
    target: 1,
    rewardHp: 1,
    rewardXp: 1,
    ...extra,
  });

  const mainTasks = [
    { code: 's_play_5', metric: 'game_rounds', target: 5, rewardHp: 3, rewardXp: 6, sortOrder: 10 },
    { code: 's_play_15', metric: 'game_rounds', target: 15, rewardHp: 5, rewardXp: 10, sortOrder: 20 },
    { code: 's_signin_3', metric: 'daily_signin', target: 3, rewardHp: 2, rewardXp: 4, sortOrder: 30 },
    { code: 's_puzzle_1', metric: 'puzzle_solved', target: 1, rewardHp: 3, rewardXp: 6, sortOrder: 40 },
    { code: 's_duel_1', metric: 'duel_revealed', target: 1, rewardHp: 3, rewardXp: 6, sortOrder: 50 },
    { code: 's_explore_1', metric: 'explore_activity', target: 1, rewardHp: 3, rewardXp: 6, sortOrder: 60 },
    { code: 's_play_25', metric: 'game_rounds', target: 25, rewardHp: 6, rewardXp: 12, sortOrder: 70 },
  ];

  const boundaryCode = 'v11_m5_boundary';
  const lifecycleCode = 'v11_m5_lifecycle';
  const lifecycle2Code = 'v11_m5_lifecycle_2';
  const mainCode = 'v11_m5_main';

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
      await ctx.bundle.db
        .insert(admins)
        .values({ username: `m5_${role}`, role, passwordHash: root!.passwordHash })
        .onConflictDoNothing();
      const res = await call('POST', '/api/admin/login', undefined, { username: `m5_${role}`, password: TEST_ADMIN_PASSWORD });
      expect(res.statusCode).toBe(200);
      if (role === 'operator') operatorToken = res.json().token;
      else viewerToken = res.json().token;
    }
    alice = await loginTelegram(ctx, newUser());
    bob = await loginTelegram(ctx, newUser());
    carol = await loginTelegram(ctx, newUser());
    dave = await loginTelegram(ctx, newUser());
    erin = await loginTelegram(ctx, newUser());
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('默认关闭：全部赛季接口 403 FEATURE_DISABLED；未登录 401；示例 draft 赛季对用户不可见', async () => {
    for (const [method, url, token, payload] of [
      ['GET', '/api/seasons/current', alice.token, undefined],
      ['GET', '/api/seasons/me', alice.token, undefined],
      ['POST', '/api/seasons/v11_s1_free/claim', alice.token, { taskCode: 's_play_5' }],
      ['GET', '/api/admin/seasons', adminToken, undefined],
      ['POST', '/api/admin/seasons', adminToken, { name: 'x', startsAt: '2027-06-07T00:00:00+07:00', endsAt: '2027-06-21T00:00:00+07:00', tasks: [sampleTask('t_1')] }],
    ] as const) {
      const res = await call(method, url, token, payload);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(res.json(), 'FEATURE_DISABLED');
    }

    // 未登录 401（鉴权先于 flag 守卫）
    for (const url of ['/api/seasons/current', '/api/seasons/me', '/api/admin/seasons']) {
      expect((await call('GET', url)).statusCode).toBe(401);
    }
    expect((await call('POST', '/api/seasons/v11_s1_free/claim', undefined, { taskCode: 's_play_5' })).statusCode).toBe(401);

    await setSeasonsFlag(true);
    const current = await call('GET', '/api/seasons/current', alice.token);
    expect(current.statusCode).toBe(200);
    expect(current.headers['cache-control']).toBe('no-store');
    expect(current.json()).toMatchObject({ season: null, tasks: [] });
    expect((await call('GET', '/api/seasons/me', alice.token)).json()).toEqual({
      items: [],
      totals: { claimedCount: 0, claimedHp: 0, claimedXp: 0 },
    });
    // 种子示例赛季为 draft：未被发布前用户端不可见
    expect((await call('POST', '/api/seasons/v11_s1_free/claim', alice.token, { taskCode: 's_play_5' })).statusCode).toBe(403);
    assertErrorShape((await call('POST', '/api/seasons/v11_s1_free/claim', alice.token, { taskCode: 's_play_5' })).json(), 'SEASON_ENDED');
  });

  it('管理端校验上限、.strict() 拒绝、RBAC 与审计（viewer 403、operator/super_admin 可写）', async () => {
    const valid = {
      name: '测试赛季',
      startsAt: '2027-06-07T00:00:00+07:00',
      endsAt: '2027-06-21T00:00:00+07:00',
      tasks: [sampleTask('t_play_1', { target: 1, rewardHp: 1, rewardXp: 1 })],
    };

    // viewer 只读：GET 200，写 403 ADMIN_FORBIDDEN 并持久化拒绝审计
    expect((await call('GET', '/api/admin/seasons', viewerToken)).statusCode).toBe(200);
    const denied = await call('POST', '/api/admin/seasons', viewerToken, valid);
    expect(denied.statusCode).toBe(403);
    assertErrorShape(denied.json(), 'ADMIN_FORBIDDEN');
    const deniedLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.season.write_denied'));
    expect(deniedLogs).toHaveLength(1);
    expect(deniedLogs[0]).toMatchObject({ actorType: 'admin', targetType: 'season' });
    expect(deniedLogs[0]!.meta).toMatchObject({ role: 'viewer' });

    // 参数校验（全部 400 VALIDATION_ERROR）
    const invalidBodies: object[] = [
      { ...valid, extra: true },
      { ...valid, tasks: [] },
      { ...valid, tasks: Array.from({ length: 11 }, (_, i) => sampleTask(`t_${i + 1}`)) },
      { ...valid, tasks: [sampleTask('t_a', { rewardHp: 0 })] },
      { ...valid, tasks: [sampleTask('t_a', { rewardHp: 21 })] },
      { ...valid, tasks: [sampleTask('t_a', { rewardXp: 0 })] },
      { ...valid, tasks: [sampleTask('t_a', { rewardXp: 41 })] },
      { ...valid, tasks: [sampleTask('t_a', { target: 0 })] },
      { ...valid, tasks: [sampleTask('t_a', { target: 101 })] },
      { ...valid, tasks: [sampleTask('t_a', { metric: 'unknown' })] },
      { ...valid, tasks: [sampleTask('t_a'), sampleTask('t_a')] },
      { ...valid, startsAt: '2027-06-07T00:00:00', endsAt: '2027-06-21T00:00:00+07:00' },
      { ...valid, startsAt: '2027-06-07T00:00:00+07:00', endsAt: '2027-06-09T00:00:00+07:00' }, // 2 天
      { ...valid, startsAt: '2027-06-07T00:00:00+07:00', endsAt: '2027-08-07T00:00:00+07:00' }, // 61 天
      { ...valid, startsAt: '2027-06-21T00:00:00+07:00', endsAt: '2027-06-07T00:00:00+07:00' },
      { name: 'x', startsAt: valid.startsAt, endsAt: valid.endsAt }, // tasks 缺失
    ];
    for (const body of invalidBodies) {
      const res = await call('POST', '/api/admin/seasons', adminToken, body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
    // 上限常量自检：种子 7 任务上限与规格一致
    expect(SEASON_LIMITS).toMatchObject({ minTasks: 1, maxTasks: 10, maxRewardHp: 20, maxRewardXp: 40, minDurationDays: 3, maxDurationDays: 60 });

    // operator 创建草稿（201）
    const created = await call('POST', '/api/admin/seasons', operatorToken, {
      ...valid,
      code: 'v11_m5_validation',
      tasks: [
        sampleTask('t_one', { target: 2, rewardHp: 20, rewardXp: 40 }),
        sampleTask('t_two', { metric: 'daily_signin', target: 100, rewardHp: 1, rewardXp: 1 }),
      ],
    });
    expect(created.statusCode, created.body).toBe(201);
    const season = created.json().season as AdminSeasonItem;
    expect(season).toMatchObject({ code: 'v11_m5_validation', status: 'draft', effectiveStatus: 'upcoming', taskCount: 2 });
    expect(season.tasks.map((t) => t.code)).toEqual(['t_one', 't_two']);
    expect(season.stats).toEqual({ participantCount: 0, claimCount: 0, grantedHp: 0, grantedXp: 0 });

    // 重复 code 409
    const dup = await call('POST', '/api/admin/seasons', adminToken, { ...valid, code: 'v11_m5_validation' });
    expect(dup.statusCode).toBe(409);
    assertErrorShape(dup.json(), 'SEASON_ALREADY_EXISTS');

    // PATCH 草稿：更新名称与任务；空 body / 多余字段 400
    const patched = await call('PATCH', `/api/admin/seasons/${season.id}`, operatorToken, {
      name: '测试赛季（改）',
      tasks: [sampleTask('t_one', { target: 3, rewardHp: 2, rewardXp: 4 })],
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(patched.json().season).toMatchObject({ name: '测试赛季（改）', taskCount: 1 });
    expect((await call('PATCH', `/api/admin/seasons/${season.id}`, operatorToken, {})).statusCode).toBe(400);
    expect((await call('PATCH', `/api/admin/seasons/${season.id}`, operatorToken, { name: 'x', extra: 1 })).statusCode).toBe(400);
    // 未知 id 404
    const missingId = '00000000-0000-4000-8000-000000000000';
    expect((await call('PATCH', `/api/admin/seasons/${missingId}`, operatorToken, { name: 'x' })).statusCode).toBe(404);

    // 审计：创建/更新/拒绝（不含 telegramId/username 等敏感 PII）
    const actions = (await ctx.bundle.db.select().from(auditLogs)).map((log) => log.action);
    expect(actions).toContain('admin.season.created');
    expect(actions).toContain('admin.season.updated');
    const seasonAudits = await ctx.bundle.db.select().from(auditLogs);
    for (const log of seasonAudits.filter((l) => l.action.startsWith('admin.season.'))) {
      expect(JSON.stringify(log.meta ?? {})).not.toMatch(/telegramId|username|@se/);
    }
  });

  it('发布/结束状态机与唯一 active（SEASON_OVERLAP）；状态冲突 409；列表筛选与分页', async () => {
    const base = {
      startsAt: '2027-07-05T00:00:00+07:00',
      endsAt: '2027-07-19T00:00:00+07:00',
      tasks: [sampleTask('t_play_1')],
    };
    const create = async (code: string, token = operatorToken) =>
      call('POST', '/api/admin/seasons', token, { ...base, code, name: `赛季 ${code}` });

    const s1 = await create(lifecycleCode);
    const s2 = await create(lifecycle2Code);
    expect(s1.statusCode, s1.body).toBe(201);
    expect(s2.statusCode, s2.body).toBe(201);
    const id1 = s1.json().season.id as string;
    const id2 = s2.json().season.id as string;

    // operator 可发布/结束（与 super_admin 同写权限）
    const pub1 = await call('POST', `/api/admin/seasons/${id1}/publish`, operatorToken, {});
    expect(pub1.statusCode, pub1.body).toBe(200);
    // 2027-07-05 在未来：已发布（status=active）但展示为 upcoming，窗口外不可领取
    expect(pub1.json().season).toMatchObject({ status: 'active', effectiveStatus: 'upcoming' });

    // 重复发布 / 编辑 active → 409 SEASON_INVALID_STATE
    const pub1Again = await call('POST', `/api/admin/seasons/${id1}/publish`, operatorToken, {});
    expect(pub1Again.statusCode).toBe(409);
    assertErrorShape(pub1Again.json(), 'SEASON_INVALID_STATE');
    const editActive = await call('PATCH', `/api/admin/seasons/${id1}`, operatorToken, { name: 'x' });
    expect(editActive.statusCode).toBe(409);
    assertErrorShape(editActive.json(), 'SEASON_INVALID_STATE');

    // 已有 active 时再发布另一个 → 409 SEASON_OVERLAP
    const overlap = await call('POST', `/api/admin/seasons/${id2}/publish`, adminToken, {});
    expect(overlap.statusCode).toBe(409);
    assertErrorShape(overlap.json(), 'SEASON_OVERLAP');

    // super_admin 结束 active 赛季
    const ended = await call('POST', `/api/admin/seasons/${id1}/end`, adminToken, {});
    expect(ended.statusCode, ended.body).toBe(200);
    expect(ended.json().season).toMatchObject({ status: 'ended', effectiveStatus: 'ended' });
    const endAgain = await call('POST', `/api/admin/seasons/${id1}/end`, adminToken, {});
    expect(endAgain.statusCode).toBe(409);
    assertErrorShape(endAgain.json(), 'SEASON_INVALID_STATE');
    // 已结束不可再发布
    const pubEnded = await call('POST', `/api/admin/seasons/${id1}/publish`, adminToken, {});
    expect(pubEnded.statusCode).toBe(409);
    assertErrorShape(pubEnded.json(), 'SEASON_INVALID_STATE');

    // 结束旧赛季后可发布第二个
    const pub2 = await call('POST', `/api/admin/seasons/${id2}/publish`, adminToken, {});
    expect(pub2.statusCode, pub2.body).toBe(200);
    const ended2 = await call('POST', `/api/admin/seasons/${id2}/end`, operatorToken, {});
    expect(ended2.statusCode, ended2.body).toBe(200);

    // 列表筛选/分页
    const list = await call('GET', '/api/admin/seasons?status=ended&page=1&pageSize=2', viewerToken);
    expect(list.statusCode).toBe(200);
    const body = list.json() as AdminSeasonsResponse;
    expect(body.page).toBe(1);
    expect(body.pageSize).toBe(2);
    expect(body.total).toBeGreaterThanOrEqual(2);
    expect(body.items).toHaveLength(2);
    for (const item of body.items) expect(item.status).toBe('ended');
    expect((await call('GET', '/api/admin/seasons?status=bad', viewerToken)).statusCode).toBe(400);
    expect((await call('GET', '/api/admin/seasons?extra=1', viewerToken)).statusCode).toBe(400);

    const auditActions = (await ctx.bundle.db.select().from(auditLogs)).map((l) => l.action);
    expect(auditActions).toContain('admin.season.published');
    expect(auditActions).toContain('admin.season.ended');
  });

  it('跨日界/跨窗口（Asia/Phnom_Penh）：窗口外 403 SEASON_ENDED，边界 [starts_at, ends_at) 正确，进度与独立 SQL 对账误差 0', async () => {
    const created = await call('POST', '/api/admin/seasons', operatorToken, {
      code: boundaryCode,
      name: '边界测试赛季',
      startsAt: '2027-03-01T00:00:00+07:00',
      endsAt: '2027-03-15T00:00:00+07:00',
      tasks: [sampleTask('b_play_1', { metric: 'game_rounds', target: 2, rewardHp: 1, rewardXp: 1 })],
    });
    expect(created.statusCode, created.body).toBe(201);
    const seasonId = created.json().season.id as string;
    const inside = new Date('2027-03-05T12:00:00+07:00');

    // draft 不可领取/不可见
    await expect(claimSeasonTask(ctx.bundle.db, carol.userId, boundaryCode, 'b_play_1', inside)).rejects.toMatchObject({
      statusCode: 403,
      code: 'SEASON_ENDED',
    });

    expect((await call('POST', `/api/admin/seasons/${seasonId}/publish`, operatorToken, {})).statusCode).toBe(200);

    // 未开始（active 但 now < starts_at）展示 upcoming，不可领
    const upcoming = await getCurrentSeason(ctx.bundle.db, carol.userId, new Date('2027-02-28T16:59:59Z'));
    expect(upcoming.season).toMatchObject({ code: boundaryCode, status: 'active', effectiveStatus: 'upcoming' });
    expect(upcoming.tasks[0]).toMatchObject({ claimable: false, completed: false });
    const apiUpcoming = await call('GET', '/api/seasons/current', carol.token);
    expect(apiUpcoming.json().season).toMatchObject({ code: boundaryCode, effectiveStatus: 'upcoming' });

    // 事实时间：+07 自然日边界（UTC 2027-02-28T17:00Z = 2027-03-01 00:00 +07）
    const before = new Date('2027-02-28T16:59:59Z'); // 2027-02-28 23:59:59 +07 → 不计入
    const atStart = new Date('2027-02-28T17:00:00Z'); // 2027-03-01 00:00:00 +07 → 计入
    const beforeEnd = new Date('2027-03-14T16:59:59Z'); // 2027-03-14 23:59:59 +07 → 计入
    const atEnd = new Date('2027-03-14T17:00:00Z'); // 2027-03-15 00:00:00 +07 → 不计入
    await insertRounds(carol.userId, 1, before, 1);
    await insertRounds(carol.userId, 1, atStart, 2);
    await insertRounds(carol.userId, 1, beforeEnd, 3);
    await insertRounds(carol.userId, 1, atEnd, 4);

    const current = await getCurrentSeason(ctx.bundle.db, carol.userId, inside);
    expect(current.season?.effectiveStatus).toBe('active');
    expect(current.tasks[0]).toMatchObject({ progress: 2, completed: true, claimable: true, claimed: false });

    // 与独立 SQL 对账（同一窗口、Asia/Phnom_Penh 零点边界）
    const [sqlCount] = await queryRows<{ n: number }>(
      ctx.bundle.db,
      sql`select count(*)::int as n from game_rounds where user_id = ${carol.userId} and created_at >= ${'2027-03-01T00:00:00+07:00'}::timestamptz and created_at < ${'2027-03-15T00:00:00+07:00'}::timestamptz`,
    );
    expect(sqlCount!.n).toBe(2);
    expect(current.tasks[0]!.progress).toBe(sqlCount!.n);

    // 窗口外（未开始 / 已到 ends_at）→ 403 SEASON_ENDED
    await expect(claimSeasonTask(ctx.bundle.db, carol.userId, boundaryCode, 'b_play_1', before)).rejects.toMatchObject({
      statusCode: 403,
      code: 'SEASON_ENDED',
    });
    await expect(claimSeasonTask(ctx.bundle.db, carol.userId, boundaryCode, 'b_play_1', atEnd)).rejects.toMatchObject({
      statusCode: 403,
      code: 'SEASON_ENDED',
    });

    // starts_at 精确时刻（含）可领取
    const claimedAtStart = await claimSeasonTask(ctx.bundle.db, carol.userId, boundaryCode, 'b_play_1', atStart);
    expect(claimedAtStart.granted).toEqual({ hp: 1, xp: 1 });
    expect(claimedAtStart.task).toMatchObject({ claimed: true, claimable: false, completed: true });
    const ledgerRows = await ctx.bundle.db
      .select()
      .from(pointLedger)
      .where(eq(pointLedger.userId, carol.userId));
    expect(ledgerRows.map((r) => r.idempotencyKey).sort()).toEqual([
      `season:${boundaryCode}:b_play_1:${carol.userId}:HP`,
      `season:${boundaryCode}:b_play_1:${carol.userId}:XP`,
    ]);

    // ends_at - 1s 仍在窗口内
    await insertRounds(dave.userId, 2, beforeEnd, 10);
    const claimedBeforeEnd = await claimSeasonTask(ctx.bundle.db, dave.userId, boundaryCode, 'b_play_1', beforeEnd);
    expect(claimedBeforeEnd.granted).toEqual({ hp: 1, xp: 1 });

    // 结束赛季后，即便传入窗口内时间也 403 SEASON_ENDED；/me 仍可见历史领取
    expect((await call('POST', `/api/admin/seasons/${seasonId}/end`, adminToken, {})).statusCode).toBe(200);
    await expect(claimSeasonTask(ctx.bundle.db, erin.userId, boundaryCode, 'b_play_1', inside)).rejects.toMatchObject({
      statusCode: 403,
      code: 'SEASON_ENDED',
    });
    const me = await call('GET', '/api/seasons/me', carol.token);
    expect(me.statusCode).toBe(200);
    const meBody = me.json() as SeasonsMeResponse;
    const boundaryItem = meBody.items.find((item) => item.code === boundaryCode);
    expect(boundaryItem).toMatchObject({ status: 'ended', claimedCount: 1, claimedHp: 1, claimedXp: 1 });
  });

  it('领取主流程：真实事实派生进度、未知 404、未达标 409、并发仅 1 次成功、7 任务合计 25 HP / 50 XP、/me 与后台真实统计', async () => {
    const now = Date.now();
    const startsAt = new Date(now - 10 * DAY_MS);
    const endsAt = new Date(now + 4 * DAY_MS);
    const created = await call('POST', '/api/admin/seasons', operatorToken, {
      code: mainCode,
      name: '主测试赛季',
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      tasks: mainTasks,
    });
    expect(created.statusCode, created.body).toBe(201);
    const seasonId = created.json().season.id as string;
    expect((await call('POST', `/api/admin/seasons/${seasonId}/publish`, operatorToken, {})).statusCode).toBe(200);

    // 未知赛季 / 未知任务 / 未达标 / 严格请求体
    const unknownSeason = await call('POST', '/api/seasons/no_such_season/claim', alice.token, { taskCode: 's_play_5' });
    expect(unknownSeason.statusCode).toBe(404);
    assertErrorShape(unknownSeason.json(), 'SEASON_NOT_FOUND');
    const unknownTask = await call('POST', `/api/seasons/${mainCode}/claim`, alice.token, { taskCode: 'no_such_task' });
    expect(unknownTask.statusCode).toBe(404);
    assertErrorShape(unknownTask.json(), 'SEASON_TASK_NOT_FOUND');
    const notDone = await call('POST', `/api/seasons/${mainCode}/claim`, alice.token, { taskCode: 's_play_5' });
    expect(notDone.statusCode).toBe(409);
    assertErrorShape(notDone.json(), 'SEASON_TASK_NOT_COMPLETED');
    expect((await call('POST', `/api/seasons/${mainCode}/claim`, alice.token, { taskCode: 's_play_5', extra: 1 })).statusCode).toBe(400);
    expect((await call('POST', `/api/seasons/${mainCode}/claim`, alice.token, {})).statusCode).toBe(400);
    expect((await call('POST', '/api/seasons/UPPER/claim', alice.token, { taskCode: 's_play_5' })).statusCode).toBe(400);

    // alice：5 次真实 API 挑战 + 20 条直接写入的真实 game_rounds（共 25 条位于赛季窗口内）
    for (let i = 0; i < 5; i++) await playOnce(alice);
    await insertRounds(alice.userId, 20, new Date(now - 3600_000), 1000);
    // 每日签到 3 天（窗口内，按 Asia/Phnom_Penh 日期去重）
    for (let d = 3; d >= 1; d--) {
      const day = new Date(now - d * DAY_MS);
      await ctx.bundle.db.insert(userTaskProgress).values({
        userId: alice.userId,
        taskCode: 'daily_signin',
        periodKey: getDailyPeriodKey(day),
        progress: 1,
        target: 1,
        claimedAt: day,
        updatedAt: day,
      });
    }
    // 解谜成功记录
    const [puzzle] = await ctx.bundle.db
      .insert(puzzleDefinitions)
      .values({
        periodKey: getDailyPeriodKey(new Date(now - 3600_000)),
        difficulty: 'normal',
        promptKey: 'puzzles.test',
        paramsJson: {},
        answerHash: HEX64,
        rewardHp: 0,
        rewardXp: 0,
        enabled: true,
        createdAt: new Date(now - 3600_000),
      })
      .returning();
    await ctx.bundle.db.insert(userPuzzleAttempts).values({
      userId: alice.userId,
      puzzleId: puzzle!.id,
      submittedAnswer: HEX64,
      solved: true,
      attemptNo: 1,
      createdAt: new Date(now - 3600_000),
    });
    // 好友对战揭示参与奖励（point_ledger reason = duel_participation）
    await ctx.bundle.db.insert(pointLedger).values({
      userId: alice.userId,
      currency: 'HP',
      delta: 1,
      reason: 'duel_participation',
      refType: 'duel_match',
      refId: 'test-duel-1',
      idempotencyKey: `duel:test-duel-1:${alice.userId}:HP`,
      createdAt: new Date(now - 3600_000),
    });
    // 闯关挑战记录（探索活动任一记录）
    await ctx.bundle.db.insert(userStagePlays).values({
      userId: alice.userId,
      stageNo: 1,
      rulesVersion: 1,
      evaluation: 'parity',
      target: 'even',
      clientSeed: 'test-seed',
      serverSeed: HEX64,
      serverSeedHash: HEX64_HASH,
      nonce: 1,
      roll: 0,
      outcome: 'even',
      hit: true,
      createdAt: new Date(now - 3600_000),
    });

    const currentRes = await call('GET', '/api/seasons/current', alice.token);
    expect(currentRes.statusCode).toBe(200);
    const current = currentRes.json() as SeasonCurrentResponse;
    expect(current.season).toMatchObject({
      code: mainCode,
      status: 'active',
      effectiveStatus: 'active',
      taskCount: 7,
      claimedCount: 0,
      claimedHp: 0,
      claimedXp: 0,
    });
    const byCode = new Map(current.tasks.map((task) => [task.code, task]));
    expect(byCode.get('s_play_5')).toMatchObject({ progress: 5, completed: true, claimable: true });
    expect(byCode.get('s_play_15')).toMatchObject({ progress: 15, completed: true, claimable: true });
    expect(byCode.get('s_play_25')).toMatchObject({ progress: 25, completed: true, claimable: true });
    expect(byCode.get('s_signin_3')).toMatchObject({ progress: 3, completed: true, claimable: true });
    expect(byCode.get('s_puzzle_1')).toMatchObject({ progress: 1, completed: true, claimable: true });
    expect(byCode.get('s_duel_1')).toMatchObject({ progress: 1, completed: true, claimable: true });
    expect(byCode.get('s_explore_1')).toMatchObject({ progress: 1, completed: true, claimable: true });
    expectCleanPayload(current);

    // 与独立 SQL 对账误差 0（赛季窗口内真实事实表）
    const [roundSql] = await queryRows<{ n: number }>(
      ctx.bundle.db,
      sql`select count(*)::int as n from game_rounds where user_id = ${alice.userId} and created_at >= ${startsAt} and created_at < ${endsAt}`,
    );
    const [signinSql] = await queryRows<{ n: number }>(
      ctx.bundle.db,
      sql`select count(distinct period_key)::int as n from user_task_progress where user_id = ${alice.userId} and task_code = 'daily_signin' and claimed_at is not null and claimed_at >= ${startsAt} and claimed_at < ${endsAt}`,
    );
    const [puzzleSql] = await queryRows<{ n: number }>(
      ctx.bundle.db,
      sql`select count(*)::int as n from user_puzzle_attempts where user_id = ${alice.userId} and solved = true and created_at >= ${startsAt} and created_at < ${endsAt}`,
    );
    const [duelSql] = await queryRows<{ n: number }>(
      ctx.bundle.db,
      sql`select count(*)::int as n from point_ledger where user_id = ${alice.userId} and reason = 'duel_participation' and currency = 'HP' and created_at >= ${startsAt} and created_at < ${endsAt}`,
    );
    const [exploreSql] = await queryRows<{ n: number }>(
      ctx.bundle.db,
      sql`select (select count(*) from team_challenge_claims where user_id = ${alice.userId} and claimed_at >= ${startsAt} and claimed_at < ${endsAt}) + (select count(*) from user_stage_plays where user_id = ${alice.userId} and created_at >= ${startsAt} and created_at < ${endsAt}) + (select count(*) from user_chest_openings where user_id = ${alice.userId} and created_at >= ${startsAt} and created_at < ${endsAt}) as n`,
    );
    expect(roundSql!.n).toBe(25);
    expect(signinSql!.n).toBe(3);
    expect(puzzleSql!.n).toBe(1);
    expect(duelSql!.n).toBe(1);
    expect(exploreSql!.n).toBe(1);
    expect(byCode.get('s_play_25')!.progress).toBe(Math.min(25, roundSql!.n));
    expect(byCode.get('s_signin_3')!.progress).toBe(Math.min(3, signinSql!.n));
    expect(byCode.get('s_puzzle_1')!.progress).toBe(Math.min(1, puzzleSql!.n));
    expect(byCode.get('s_duel_1')!.progress).toBe(Math.min(1, duelSql!.n));
    expect(byCode.get('s_explore_1')!.progress).toBe(Math.min(1, exploreSql!.n));

    // 依次领取全部 7 个任务：合计 25 HP / 50 XP（无排名/装饰/付费奖励）
    let totalHp = 0;
    let totalXp = 0;
    for (const task of mainTasks) {
      const res = await call('POST', `/api/seasons/${mainCode}/claim`, alice.token, { taskCode: task.code });
      expect(res.statusCode, `${task.code}: ${res.body}`).toBe(200);
      const body = res.json() as ClaimSeasonResponse;
      expect(body.granted).toEqual({ hp: task.rewardHp, xp: task.rewardXp });
      expect(body.task).toMatchObject({ code: task.code, claimed: true, claimable: false, claimedAt: expect.any(String) });
      expect(body.season.claimedCount).toBeGreaterThan(0);
      expectCleanPayload(body);
      totalHp += body.granted.hp;
      totalXp += body.granted.xp;
    }
    expect(totalHp).toBe(25);
    expect(totalXp).toBe(50);

    const seasonLedger = await ctx.bundle.db
      .select()
      .from(pointLedger)
      .where(eq(pointLedger.userId, alice.userId));
    const rewardRows = seasonLedger.filter((row) => row.reason === 'season_reward');
    expect(rewardRows).toHaveLength(14);
    expect(rewardRows.filter((r) => r.currency === 'HP').reduce((s, r) => s + r.delta, 0)).toBe(25);
    expect(rewardRows.filter((r) => r.currency === 'XP').reduce((s, r) => s + r.delta, 0)).toBe(50);
    for (const row of rewardRows) {
      const task = mainTasks.find((t) => row.idempotencyKey.includes(`:${t.code}:`))!;
      expect(row.idempotencyKey).toBe(`season:${mainCode}:${task.code}:${alice.userId}:${row.currency}`);
      expect(row.refType).toBe('season_task');
      expect(row.refId).toBe(`${mainCode}:${task.code}`);
    }
    const claims = await ctx.bundle.db
      .select()
      .from(userSeasonClaims)
      .where(eq(userSeasonClaims.userId, alice.userId));
    expect(claims).toHaveLength(7);

    // 重复领取 409 SEASON_ALREADY_CLAIMED，不重复入账
    const repeat = await call('POST', `/api/seasons/${mainCode}/claim`, alice.token, { taskCode: 's_play_5' });
    expect(repeat.statusCode).toBe(409);
    assertErrorShape(repeat.json(), 'SEASON_ALREADY_CLAIMED');
    expect(
      (await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, alice.userId))).filter(
        (r) => r.reason === 'season_reward',
      ),
    ).toHaveLength(14);

    // 并发领取：bob 先 5 次真实挑战，8 个并发请求仅 1 次成功，其余 409
    for (let i = 0; i < 5; i++) await playOnce(bob);
    const concurrent = await Promise.all(
      Array.from({ length: 8 }, () => call('POST', `/api/seasons/${mainCode}/claim`, bob.token, { taskCode: 's_play_5' })),
    );
    const statuses = concurrent.map((res) => res.statusCode).sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409, 409, 409, 409, 409, 409, 409]);
    for (const res of concurrent.filter((r) => r.statusCode === 409)) {
      assertErrorShape(res.json(), 'SEASON_ALREADY_CLAIMED');
    }
    const bobSeasonLedger = (
      await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, bob.userId))
    ).filter((r) => r.reason === 'season_reward');
    expect(bobSeasonLedger).toHaveLength(2);
    expect(bobSeasonLedger.map((r) => r.idempotencyKey).sort()).toEqual([
      `season:${mainCode}:s_play_5:${bob.userId}:HP`,
      `season:${mainCode}:s_play_5:${bob.userId}:XP`,
    ]);
    expect(
      (await ctx.bundle.db.select().from(userSeasonClaims).where(eq(userSeasonClaims.userId, bob.userId))).filter(
        (c) => c.seasonId === seasonId,
      ),
    ).toHaveLength(1);

    // /api/seasons/me：我的赛季摘要与已领合计
    const meRes = await call('GET', '/api/seasons/me', alice.token);
    expect(meRes.statusCode).toBe(200);
    const me = meRes.json() as SeasonsMeResponse;
    const mainItem = me.items.find((item) => item.code === mainCode);
    expect(mainItem).toMatchObject({ claimedCount: 7, claimedHp: 25, claimedXp: 50 });
    expect(me.totals).toEqual({ claimedCount: 7, claimedHp: 25, claimedXp: 50 });
    expectCleanPayload(me);

    // 后台真实统计（参与人数 / 领取数 / 已发奖励合计）
    const adminList = await call('GET', '/api/admin/seasons?status=active', operatorToken);
    expect(adminList.statusCode).toBe(200);
    const mainAdmin = (adminList.json() as AdminSeasonsResponse).items.find((item) => item.code === mainCode)!;
    expect(mainAdmin.stats).toEqual({ participantCount: 2, claimCount: 8, grantedHp: 28, grantedXp: 56 });
    expect(mainAdmin.tasks).toHaveLength(7);

    // 关闭 flag 后立即恢复 403（不影响既有数据）
    await setSeasonsFlag(false);
    const disabled = await call('GET', '/api/seasons/current', alice.token);
    expect(disabled.statusCode).toBe(403);
    assertErrorShape(disabled.json(), 'FEATURE_DISABLED');
    await setSeasonsFlag(true);
  });
});
