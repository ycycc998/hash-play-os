import { Writable } from 'node:stream';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  featureFlags,
  queryRows,
  seasonTasks,
  seasons,
  userPrivacySettings,
  userSeasonClaims,
  userStreaks,
} from '@hash-play/database';
import { getDailyPeriodKey } from '@hash-play/point-engine';
import { createApp } from '../apps/api/src/app';
import { loadConfig } from '../apps/api/src/config';
import { SLOW_QUERY_EVENT, timedQuery, type SlowQueryLogger } from '../apps/api/src/lib/dsh';
import {
  TEST_ADMIN_PASSWORD,
  TEST_BOT_TOKEN,
  TEST_DEV_SECRET,
  assertErrorShape,
  authHeader,
  createTestApp,
  loginTelegram,
  testEnv,
  type AuthedUser,
  type TestContext,
} from './helpers';

const DSH_TOKEN = 'dsh-readonly-token-m5b12-0123456789';
const DSH_AUTH = { authorization: `Bearer ${DSH_TOKEN}` };
const V11_KEYS = ['leaderboardOptInCount', 'seasonClaims24h', 'seasonsActive', 'streakActiveUsers24h'];

const DAY_MS = 24 * 60 * 60 * 1000;

describe('V1.1 M5-B12 DSH 只读指标扩展（/api/dsh/status v11.* + 慢查询日志）', () => {
  let ctx: TestContext;
  let u1: AuthedUser;
  let u2: AuthedUser;
  let u3: AuthedUser;
  let u4: AuthedUser;
  let adminToken: string;
  let activeSeasonId: string;

  const call = (headers: Record<string, string> = {}) =>
    ctx.bundle.app.inject({ method: 'GET', url: '/api/dsh/status', headers });

  async function setFlag(enabled: boolean): Promise<void> {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v10.dsh_status'));
  }

  beforeAll(async () => {
    ctx = await createTestApp({ DSH_READONLY_TOKEN: DSH_TOKEN });
    u1 = await loginTelegram(ctx, { id: 620001, username: 'dshv11one', first_name: 'One' });
    u2 = await loginTelegram(ctx, { id: 620002, username: 'dshv11two', first_name: 'Two' });
    u3 = await loginTelegram(ctx, { id: 620003, username: 'dshv11three', first_name: 'Three' });
    u4 = await loginTelegram(ctx, { id: 620004, username: 'dshv11four', first_name: 'Four' });
    const login = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { username: 'admin', password: TEST_ADMIN_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    adminToken = login.json().token;
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('鉴权与门禁语义不变：无/错/用户/管理员 token 401 DSH_UNAUTHORIZED；有效 token 但 flag 关闭 403 DSH_DISABLED', async () => {
    await setFlag(false);
    for (const headers of [
      {},
      { authorization: 'Bearer wrong-token' },
      authHeader(u1.token),
      authHeader(adminToken),
    ]) {
      const res = await call(headers);
      expect(res.statusCode, JSON.stringify(headers)).toBe(401);
      assertErrorShape(res.json(), 'DSH_UNAUTHORIZED');
    }
    const disabled = await call(DSH_AUTH);
    expect(disabled.statusCode).toBe(403);
    assertErrorShape(disabled.json(), 'DSH_DISABLED');
  });

  it('flag 开启且无 v11 数据：v11 字段全为真实 0（seed 赛季为 draft 不计 active），字段类型与白名单正确', async () => {
    await setFlag(true);
    const res = await call(DSH_AUTH);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.v11).toEqual({
      seasonsActive: 0,
      seasonClaims24h: 0,
      streakActiveUsers24h: 0,
      leaderboardOptInCount: 0,
    });
    // 字段白名单：恰好 4 个既定键，均为非负整数
    expect(Object.keys(body.v11).sort()).toEqual(V11_KEYS);
    for (const key of V11_KEYS) {
      expect(Number.isInteger(body.v11[key]), `${key} integer`).toBe(true);
      expect(body.v11[key], `${key} >= 0`).toBeGreaterThanOrEqual(0);
    }
  });

  it('真实数据聚合：v11.seasonsActive / seasonClaims24h / streakActiveUsers24h / leaderboardOptInCount 与独立 SQL 对账一致', async () => {
    const now = new Date();
    const todayKey = getDailyPeriodKey(now);
    const yesterdayKey = getDailyPeriodKey(new Date(now.getTime() - DAY_MS));
    const twoDaysAgoKey = getDailyPeriodKey(new Date(now.getTime() - 2 * DAY_MS));

    // 赛季：把种子 draft 赛季之外的 active 赛季设为当前生效窗口；再建一个 ended 赛季（不计）
    const [activeSeason] = await ctx.bundle.db
      .insert(seasons)
      .values({
        code: 'm5b12_active',
        name: 'M5-B12 active',
        startsAt: new Date(now.getTime() - DAY_MS),
        endsAt: new Date(now.getTime() + 13 * DAY_MS),
        status: 'active',
      })
      .returning();
    activeSeasonId = activeSeason!.id;
    await ctx.bundle.db.insert(seasons).values({
      code: 'm5b12_ended',
      name: 'M5-B12 ended',
      startsAt: new Date(now.getTime() - 30 * DAY_MS),
      endsAt: new Date(now.getTime() - 16 * DAY_MS),
      status: 'ended',
    });
    const [taskA, taskB] = await ctx.bundle.db
      .insert(seasonTasks)
      .values([
        { seasonId: activeSeasonId, code: 'b12_task_a', metric: 'game_rounds', target: 5, rewardHp: 3, rewardXp: 6, sortOrder: 1 },
        { seasonId: activeSeasonId, code: 'b12_task_b', metric: 'game_rounds', target: 5, rewardHp: 3, rewardXp: 6, sortOrder: 2 },
      ])
      .returning();

    // 赛季领取：u1/u2 近 24h 内各 1 条；u3 为 25h 前（不计 24h 窗口）
    await ctx.bundle.db.insert(userSeasonClaims).values([
      { userId: u1.userId, seasonId: activeSeasonId, taskId: taskA!.id, claimedAt: new Date(now.getTime() - 60 * 60 * 1000) },
      { userId: u2.userId, seasonId: activeSeasonId, taskId: taskA!.id, claimedAt: new Date(now.getTime() - 2 * 60 * 60 * 1000) },
      { userId: u3.userId, seasonId: activeSeasonId, taskId: taskB!.id, claimedAt: new Date(now.getTime() - 25 * 60 * 60 * 1000) },
    ]);

    // 连签：u1 今日签到连续 3 天（计）；u2 昨日签到连续 5 天（计，未断签）；u3 今日但 current=0（不计）；u4 两天前（已断，不计）
    await ctx.bundle.db.insert(userStreaks).values([
      { userId: u1.userId, currentStreak: 3, longestStreak: 4, lastClaimDate: todayKey },
      { userId: u2.userId, currentStreak: 5, longestStreak: 5, lastClaimDate: yesterdayKey },
      { userId: u3.userId, currentStreak: 0, longestStreak: 2, lastClaimDate: todayKey },
      { userId: u4.userId, currentStreak: 4, longestStreak: 6, lastClaimDate: twoDaysAgoKey },
    ]);

    // 隐私：u1/u2 开启展示；u3 显式关闭
    await ctx.bundle.db.insert(userPrivacySettings).values([
      { userId: u1.userId, leaderboardOptIn: true },
      { userId: u2.userId, leaderboardOptIn: true },
      { userId: u3.userId, leaderboardOptIn: false },
    ]);

    const res = await call(DSH_AUTH);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.v11).toEqual({
      seasonsActive: 1,
      seasonClaims24h: 2,
      streakActiveUsers24h: 2,
      leaderboardOptInCount: 2,
    });

    // 独立 SQL 对账（与实现不同路径）
    const sinceIso = new Date(now.getTime() - DAY_MS).toISOString();
    const [recon] = await queryRows<{ seasons_active: number; claims_24h: number; streaks_active: number; opt_ins: number }>(
      ctx.bundle.db,
      sql`SELECT
        (SELECT count(*)::int FROM seasons WHERE status = 'active' AND starts_at <= ${now.toISOString()}::timestamptz AND ends_at > ${now.toISOString()}::timestamptz) AS seasons_active,
        (SELECT count(*)::int FROM user_season_claims WHERE claimed_at >= ${sinceIso}::timestamptz) AS claims_24h,
        (SELECT count(*)::int FROM user_streaks WHERE current_streak > 0 AND last_claim_date >= ${yesterdayKey}::date) AS streaks_active,
        (SELECT count(*)::int FROM user_privacy_settings WHERE leaderboard_opt_in = true) AS opt_ins`,
    );
    expect({
      seasonsActive: recon!.seasons_active,
      seasonClaims24h: recon!.claims_24h,
      streakActiveUsers24h: recon!.streaks_active,
      leaderboardOptInCount: recon!.opt_ins,
    }).toEqual(body.v11);

    // active 赛季超出窗口（status 仍 active 但已过期）则不计入 seasonsActive
    await ctx.bundle.db
      .update(seasons)
      .set({ startsAt: new Date(now.getTime() - 20 * DAY_MS), endsAt: new Date(now.getTime() - DAY_MS) })
      .where(eq(seasons.id, activeSeasonId));
    const expired = await call(DSH_AUTH);
    expect(expired.statusCode).toBe(200);
    expect(expired.json().v11.seasonsActive).toBe(0);
  });

  it('零敏感字段：响应为字段白名单，不含 token/密钥/用户 ID/telegramId/username 等 PII', async () => {
    const res = await call(DSH_AUTH);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    // v11 节点仅白名单 4 键；顶层不含新增用户级字段
    expect(Object.keys(body.v11).sort()).toEqual(V11_KEYS);
    const raw = res.body;
    for (const forbidden of [
      DSH_TOKEN,
      TEST_BOT_TOKEN,
      TEST_ADMIN_PASSWORD,
      TEST_DEV_SECRET,
      'telegramId',
      'telegram_id',
      '"userId"',
      'serverSeed',
      'server_seed',
      'passwordHash',
      'pendingSeed',
      'authorization',
      u1.userId,
      u2.userId,
      u3.userId,
      u4.userId,
      'dshv11one',
      'dshv11two',
      'dshv11three',
      'dshv11four',
    ]) {
      expect(raw, `must not contain ${forbidden}`).not.toContain(forbidden);
    }
  });

  it('只读：调用前后 v11 相关业务表行数不变', async () => {
    const snapshot = async () => ({
      seasons: (await ctx.bundle.db.select().from(seasons)).length,
      tasks: (await ctx.bundle.db.select().from(seasonTasks)).length,
      claims: (await ctx.bundle.db.select().from(userSeasonClaims)).length,
      streaks: (await ctx.bundle.db.select().from(userStreaks)).length,
      privacy: (await ctx.bundle.db.select().from(userPrivacySettings)).length,
    });
    const before = await snapshot();
    for (let i = 0; i < 3; i += 1) expect((await call(DSH_AUTH)).statusCode).toBe(200);
    expect(await snapshot()).toEqual(before);
  });
});

describe('V1.1 M5-B12 慢查询日志（timedQuery + Fastify 现有日志机制）', () => {
  it('低于阈值不记录；超过阈值记录慢查询（仅 query/durationMs/thresholdMs）；查询抛错仍记录并原样抛出', async () => {
    const entries: Array<{ obj: Record<string, unknown>; msg?: string }> = [];
    const log: SlowQueryLogger = { warn: (obj, msg) => entries.push({ obj, msg }) };

    await expect(timedQuery('q.fast', async () => 'ok', log, 1000)).resolves.toBe('ok');
    expect(entries).toHaveLength(0);

    await expect(
      timedQuery(
        'q.slow',
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 15));
          return 42;
        },
        log,
        5,
      ),
    ).resolves.toBe(42);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.msg).toBe('slow query detected');
    expect(entries[0]!.obj).toMatchObject({ event: SLOW_QUERY_EVENT, query: 'q.slow', thresholdMs: 5 });
    expect(typeof entries[0]!.obj.durationMs).toBe('number');
    expect(entries[0]!.obj.durationMs as number).toBeGreaterThanOrEqual(5);
    expect(Object.keys(entries[0]!.obj).sort()).toEqual(['durationMs', 'event', 'query', 'thresholdMs']);

    await expect(
      timedQuery(
        'q.fail',
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
          throw new Error('boom');
        },
        log,
        5,
      ),
    ).rejects.toThrow('boom');
    expect(entries).toHaveLength(2);
    expect(entries[1]!.obj).toMatchObject({ event: SLOW_QUERY_EVENT, query: 'q.fail' });
  });

  it('接入 /api/dsh/status：SLOW_QUERY_LOG_MS=0 时经 pino 写出慢查询 warn 日志，且日志不含 token/PII', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(String(chunk));
        callback();
      },
    });
    const bundle = await createApp({
      config: loadConfig(
        testEnv({ DSH_READONLY_TOKEN: DSH_TOKEN, SLOW_QUERY_LOG_MS: '0' }),
      ),
      logger: { level: 'warn', stream },
    });
    try {
      await bundle.app.ready();
      await bundle.db
        .update(featureFlags)
        .set({ enabled: true, updatedAt: new Date() })
        .where(eq(featureFlags.key, 'v10.dsh_status'));
      const res = await bundle.app.inject({
        method: 'GET',
        url: '/api/dsh/status',
        headers: DSH_AUTH,
      });
      expect(res.statusCode, res.body).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 50));
      const slowLines = lines
        .flatMap((chunk) => chunk.split('\n'))
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((entry) => entry.event === SLOW_QUERY_EVENT);
      const queries = slowLines.map((entry) => entry.query);
      expect(queries).toEqual(
        expect.arrayContaining([
          'dsh.flag_gate',
          'dsh.schema_version',
          'dsh.feature_flags',
          'dsh.activity24h',
          'dsh.v11_metrics',
        ]),
      );
      for (const entry of slowLines) {
        expect(entry.msg).toBe('slow query detected');
        expect(typeof entry.durationMs).toBe('number');
        expect(Object.keys(entry).sort()).toEqual(
          expect.arrayContaining(['durationMs', 'event', 'query', 'thresholdMs']),
        );
      }
      const joined = lines.join('');
      expect(joined).not.toContain(DSH_TOKEN);
      expect(joined).not.toContain('authorization');
    } finally {
      await bundle.close();
    }
  });
});
