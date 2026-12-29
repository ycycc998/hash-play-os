import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admins,
  events,
  featureFlags,
  gameRounds,
  inviteBindings,
  pointAccounts,
  pointLedger,
  queryRows,
  userTaskProgress,
  users,
} from '@hash-play/database';
import {
  TEST_ADMIN_PASSWORD,
  TEST_ADMIN_USERNAME,
  assertErrorShape,
  authHeader,
  createTestApp,
  loginTelegram,
  type TestContext,
} from './helpers';

const FROM = '2026-03-01';
const TO = '2026-03-03';

describe('V0.5 M4-B10 渠道分析与运营统计（v05.analytics）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let viewerToken: string;
  let userToken: string;

  const call = (url: string, token?: string) =>
    ctx.bundle.app.inject({ method: 'GET', url, headers: token ? authHeader(token) : {} });

  async function setAnalyticsFlag(enabled: boolean): Promise<void> {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v05.analytics'));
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
    await ctx.bundle.db
      .insert(admins)
      .values({ username: 'analytics_viewer', role: 'viewer', passwordHash: root!.passwordHash })
      .onConflictDoNothing();
    const viewerLogin = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { username: 'analytics_viewer', password: TEST_ADMIN_PASSWORD },
    });
    expect(viewerLogin.statusCode).toBe(200);
    viewerToken = viewerLogin.json().token;
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('flag 关闭：两个分析接口均 403 FEATURE_DISABLED', async () => {
    await setAnalyticsFlag(false);
    for (const url of ['/api/admin/analytics/channels', '/api/admin/analytics/overview']) {
      const res = await call(url, adminToken);
      expect(res.statusCode).toBe(403);
      assertErrorShape(res.json(), 'FEATURE_DISABLED');
    }
  });

  it('未登录 / 普通用户访问 → 401；viewer 可读', async () => {
    await setAnalyticsFlag(true);
    const probe = await loginTelegram(ctx, { id: 370001, username: 'ana_user', first_name: 'Ana' });
    userToken = probe.token;

    for (const url of ['/api/admin/analytics/channels', '/api/admin/analytics/overview']) {
      expect((await call(url)).statusCode).toBe(401);
      expect((await call(url, userToken)).statusCode).toBe(401);
      const viewer = await call(url, viewerToken);
      expect(viewer.statusCode).toBe(200);
    }
  });

  it('空库：全部指标返回 0 / 零值数组，无伪造数据；标注 UTC+7 时区', async () => {
    await setAnalyticsFlag(true);
    // 先清掉上面 401 用例创建的用户，确保真正的空业务库
    await ctx.bundle.db.delete(users);

    const channels = await call(`/api/admin/analytics/channels?from=${FROM}&to=${TO}`, adminToken);
    expect(channels.statusCode).toBe(200);
    const c = channels.json();
    expect(c).toMatchObject({
      from: FROM,
      to: TO,
      days: 3,
      granularity: 'day',
      timezone: 'Asia/Phnom_Penh',
      utcOffsetMinutes: 420,
    });
    expect(c.series).toHaveLength(3);
    for (const day of c.series) {
      expect(day).toMatchObject({ newUsers: 0, bindings: 0, activations: 0, conversionRate: 0 });
      expect(day.channels.every((ch: { newUsers: number; bindings: number; activations: number }) =>
        ch.newUsers === 0 && ch.bindings === 0 && ch.activations === 0,
      )).toBe(true);
    }
    expect(c.funnel.every((f: { newUsers: number; bindings: number; activations: number }) =>
      f.newUsers === 0 && f.bindings === 0 && f.activations === 0,
    )).toBe(true);
    expect(c.totals).toEqual({ newUsers: 0, bindings: 0, activations: 0, conversionRate: 0 });
    expect(c.retention).toEqual({
      day1: { cohortUsers: 0, retainedUsers: 0, rate: 0 },
      day7: { cohortUsers: 0, retainedUsers: 0, rate: 0 },
    });

    const overview = await call(`/api/admin/analytics/overview?from=${FROM}&to=${TO}`, adminToken);
    expect(overview.statusCode).toBe(200);
    const o = overview.json();
    expect(o).toMatchObject({
      from: FROM,
      to: TO,
      days: 3,
      timezone: 'Asia/Phnom_Penh',
      utcOffsetMinutes: 420,
      newUsers: 0,
      bindings: 0,
      activeUsers: 0,
      dauAverage: 0,
      wau: 0,
      gameRounds: 0,
      gamePlayers: 0,
      taskClaimsInRange: 0,
    });
    expect(o.gamesByCode).toEqual([]);
    expect(o.dauSeries).toEqual([
      { date: '2026-03-01', activeUsers: 0 },
      { date: '2026-03-02', activeUsers: 0 },
      { date: '2026-03-03', activeUsers: 0 },
    ]);
    expect(o.hp).toEqual({
      grantedTotal: 0,
      grantedInRange: 0,
      spentInRange: 0,
      netInRange: 0,
      circulatingBalance: 0,
      activeUsers: 0,
      inflationRatio: 0,
      balancePerActive: 0,
    });
    expect(o.retention.day1).toEqual({ cohortUsers: 0, retainedUsers: 0, rate: 0 });
  });

  it('范围与参数校验：跨度 > 90 天 / 倒置 / 非法格式 / 非法 granularity → 400；恰好 90 天允许', async () => {
    await setAnalyticsFlag(true);
    for (const path of ['channels', 'overview']) {
      const tooLong = await call(`/api/admin/analytics/${path}?from=2026-01-01&to=2026-04-01`, adminToken);
      expect(tooLong.statusCode, path).toBe(400);
      assertErrorShape(tooLong.json(), 'VALIDATION_ERROR');

      const reversed = await call(`/api/admin/analytics/${path}?from=2026-03-05&to=2026-03-01`, adminToken);
      expect(reversed.statusCode, path).toBe(400);

      const badFormat = await call(`/api/admin/analytics/${path}?from=2026/03/01`, adminToken);
      expect(badFormat.statusCode, path).toBe(400);

      const badDate = await call(`/api/admin/analytics/${path}?from=2026-02-30&to=2026-03-01`, adminToken);
      expect(badDate.statusCode, path).toBe(400);
    }
    const badGranularity = await call(`/api/admin/analytics/channels?from=${FROM}&to=${TO}&granularity=week`, adminToken);
    expect(badGranularity.statusCode).toBe(400);
    assertErrorShape(badGranularity.json(), 'VALIDATION_ERROR');

    // 2026-01-01..2026-03-31 = 90 天（UTC+7 自然日，两端包含）
    const exact = await call('/api/admin/analytics/channels?from=2026-01-01&to=2026-03-31', adminToken);
    expect(exact.statusCode).toBe(200);
    expect(exact.json().days).toBe(90);
  });

  describe('真实数据：与库内原始 SQL 对账误差为 0', () => {
    let uIds: Record<string, string> = {};

    const insUser = async (
      key: string,
      telegramId: number,
      inviteCode: string,
      createdAt: string,
      lastSeenAt: string,
    ) => {
      const [row] = await ctx.bundle.db
        .insert(users)
        .values({
          telegramId,
          firstName: key,
          inviteCode,
          createdAt: new Date(createdAt),
          lastSeenAt: new Date(lastSeenAt),
        })
        .returning();
      uIds[key] = row!.id;
      return row!;
    };

    beforeAll(async () => {
      await setAnalyticsFlag(true);
      // 区间外邀请人 & 只在 WAU 窗口内活跃的用户
      const inviter = await insUser('U0', 380001, 'AN000001', '2026-02-20T01:00:00Z', '2026-02-20T02:00:00Z');
      await insUser('G', 380002, 'AN000002', '2026-02-20T03:00:00Z', '2026-02-26T00:00:00Z');

      const A = await insUser('A', 380003, 'AN000003', '2026-03-01T02:00:00Z', '2026-03-02T02:00:00Z');
      const B = await insUser('B', 380004, 'AN000004', '2026-03-01T10:00:00Z', '2026-03-01T10:00:00Z');
      const C = await insUser('C', 380005, 'AN000005', '2026-03-02T02:00:00Z', '2026-03-03T05:00:00Z');
      // D 的 UTC 日期是 03-02，但 UTC+7 自然日是 03-03（验证时区口径）
      const D = await insUser('D', 380006, 'AN000006', '2026-03-02T20:00:00Z', '2026-03-02T20:00:00Z');
      // E 在 D+7 有事件，但区间内不活跃
      const E = await insUser('E', 380007, 'AN000007', '2026-03-03T10:00:00Z', '2026-03-10T10:00:00Z');
      // F 的 UTC 日期是 03-01，UTC+7 自然日是 03-02，D+0 有事件
      const F = await insUser('F', 380008, 'AN000008', '2026-03-01T20:00:00Z', '2026-03-01T20:00:00Z');

      await ctx.bundle.db.insert(inviteBindings).values([
        {
          inviteeId: A.id,
          inviterId: inviter.id,
          inviteCode: inviter.inviteCode,
          channel: 'telegram',
          createdAt: new Date('2026-03-01T03:00:00Z'),
        },
        {
          inviteeId: B.id,
          inviterId: inviter.id,
          inviteCode: inviter.inviteCode,
          channel: 'telegram',
          createdAt: new Date('2026-03-01T10:30:00Z'),
        },
        {
          inviteeId: C.id,
          inviterId: inviter.id,
          inviteCode: inviter.inviteCode,
          channel: 'share_link',
          createdAt: new Date('2026-03-02T03:00:00Z'),
        },
        {
          inviteeId: F.id,
          inviterId: inviter.id,
          inviteCode: inviter.inviteCode,
          channel: 'telegram',
          createdAt: new Date('2026-03-02T00:30:00Z'),
        },
        {
          inviteeId: E.id,
          inviterId: inviter.id,
          inviteCode: inviter.inviteCode,
          channel: 'direct',
          createdAt: new Date('2026-03-03T10:05:00Z'),
        },
      ]);

      const baseRound = {
        rulesVersion: 1,
        option: 'even',
        hit: true,
        clientSeed: 'c',
        serverSeed: 's',
        serverSeedHash: 'h',
        idempotencyKey: null as string | null,
      };
      await ctx.bundle.db.insert(gameRounds).values([
        { ...baseRound, userId: A.id, gameCode: 'parity', roll: 100, nonce: 0, createdAt: new Date('2026-03-01T04:00:00Z'), revealedAt: new Date('2026-03-01T04:00:00Z') },
        { ...baseRound, userId: A.id, gameCode: 'parity', roll: 200, nonce: 1, createdAt: new Date('2026-03-02T02:00:00Z'), revealedAt: new Date('2026-03-02T02:00:00Z') },
        { ...baseRound, userId: C.id, gameCode: 'lucky-number', option: '0', roll: 300, nonce: 0, createdAt: new Date('2026-03-03T05:00:00Z'), revealedAt: new Date('2026-03-03T05:00:00Z') },
      ]);

      await ctx.bundle.db.insert(events).values([
        { userId: D.id, name: 'auth_success', payload: {}, createdAt: new Date('2026-03-03T10:00:00Z') },
        { userId: F.id, name: 'auth_success', payload: {}, createdAt: new Date('2026-03-02T10:00:00Z') },
        { userId: E.id, name: 'auth_success', payload: {}, createdAt: new Date('2026-03-10T10:00:00Z') },
      ]);

      await ctx.bundle.db.insert(pointLedger).values([
        { userId: A.id, currency: 'HP', delta: 5, reason: 'game_complete', idempotencyKey: 'h0', createdAt: new Date('2026-02-28T05:00:00Z') },
        { userId: A.id, currency: 'HP', delta: 10, reason: 'game_complete', idempotencyKey: 'h1', createdAt: new Date('2026-03-01T05:00:00Z') },
        { userId: A.id, currency: 'HP', delta: -12, reason: 'reward_redeem', idempotencyKey: 'h3', createdAt: new Date('2026-03-02T06:00:00Z') },
        { userId: B.id, currency: 'HP', delta: 20, reason: 'game_complete', idempotencyKey: 'h2', createdAt: new Date('2026-03-02T05:00:00Z') },
        { userId: C.id, currency: 'XP', delta: 6, reason: 'game_complete', idempotencyKey: 'x1', createdAt: new Date('2026-03-02T05:00:00Z') },
        { userId: D.id, currency: 'HP', delta: 7, reason: 'game_complete', idempotencyKey: 'h4', createdAt: new Date('2026-03-03T05:00:00Z') },
      ]);

      await ctx.bundle.db.insert(pointAccounts).values([
        { userId: A.id, hpBalance: 3, xp: 300, level: 2 },
        { userId: B.id, hpBalance: 20, xp: 10, level: 1 },
        { userId: C.id, hpBalance: 4, xp: 1000, level: 5 },
      ]);

      await ctx.bundle.db.insert(userTaskProgress).values([
        { userId: A.id, taskCode: 'daily_signin', periodKey: '2026-03-01', claimedAt: new Date('2026-03-01T02:00:00Z'), updatedAt: new Date('2026-03-01T02:00:00Z') },
        { userId: B.id, taskCode: 'daily_signin', periodKey: '2026-03-02', claimedAt: new Date('2026-03-02T02:00:00Z'), updatedAt: new Date('2026-03-02T02:00:00Z') },
        { userId: C.id, taskCode: 'newbie_first_game', periodKey: 'lifetime', claimedAt: new Date('2026-02-01T00:00:00Z'), updatedAt: new Date('2026-02-01T00:00:00Z') },
      ]);
    });

    it('channels：按 UTC+7 自然日趋势、渠道漏斗、7 日留存与原始 SQL 逐项一致', async () => {
      const res = await call(`/api/admin/analytics/channels?from=${FROM}&to=${TO}&granularity=day`, adminToken);
      expect(res.statusCode).toBe(200);
      const body = res.json();

      // 期望值（手工按 UTC+7 推算）
      const byDate = (date: string) => body.series.find((s: { date: string }) => s.date === date);
      expect(byDate('2026-03-01')).toMatchObject({ newUsers: 2, bindings: 2, activations: 1, conversionRate: 50 });
      expect(byDate('2026-03-02')).toMatchObject({ newUsers: 2, bindings: 2, activations: 1, conversionRate: 50 });
      expect(byDate('2026-03-03')).toMatchObject({ newUsers: 2, bindings: 1, activations: 0, conversionRate: 0 });
      // D 的 UTC 日期 03-02 应落在 03-03 且渠道为 unattributed；F 落在 03-02 telegram
      expect(
        byDate('2026-03-03').channels.find((c: { channel: string }) => c.channel === 'unattributed'),
      ).toMatchObject({ newUsers: 1, bindings: 0, activations: 0 });
      expect(
        byDate('2026-03-02').channels.find((c: { channel: string }) => c.channel === 'telegram'),
      ).toMatchObject({ newUsers: 1, bindings: 1, activations: 0 });

      const funnel = (channel: string) =>
        body.funnel.find((f: { channel: string }) => f.channel === channel);
      expect(funnel('telegram')).toMatchObject({ newUsers: 3, bindings: 3, activations: 1, conversionRate: 33.33 });
      expect(funnel('share_link')).toMatchObject({ newUsers: 1, bindings: 1, activations: 1, conversionRate: 100 });
      expect(funnel('direct')).toMatchObject({ newUsers: 1, bindings: 1, activations: 0, conversionRate: 0 });
      expect(funnel('unknown')).toMatchObject({ newUsers: 0, bindings: 0, activations: 0, conversionRate: 0 });
      expect(funnel('unattributed')).toMatchObject({ newUsers: 1, bindings: 0, activations: 0, conversionRate: 0 });
      expect(body.totals).toEqual({ newUsers: 6, bindings: 5, activations: 2, conversionRate: 40 });
      expect(body.retention).toEqual({
        day1: { cohortUsers: 6, retainedUsers: 2, rate: 33.33 },
        day7: { cohortUsers: 6, retainedUsers: 1, rate: 16.67 },
      });

      // ---- 原始 SQL 对账（不使用服务代码）----
      const startUtc = new Date('2026-02-28T17:00:00.000Z');
      const endUtc = new Date('2026-03-03T17:00:00.000Z');

      const bindingRaw = await queryRows<{ day: string; channel: string; n: number }>(
        ctx.bundle.db,
        sql`select to_char(created_at + interval '7 hours', 'YYYY-MM-DD') as day, channel, count(*)::int as n
            from invite_bindings where created_at >= ${startUtc} and created_at < ${endUtc}
            group by 1, 2`,
      );
      const newUserRaw = await queryRows<{ day: string; channel: string; n: number }>(
        ctx.bundle.db,
        sql`select to_char(u.created_at + interval '7 hours', 'YYYY-MM-DD') as day,
                   coalesce(ib.channel, 'unattributed') as channel, count(*)::int as n
            from users u left join invite_bindings ib on ib.invitee_id = u.id
            where u.created_at >= ${startUtc} and u.created_at < ${endUtc}
            group by 1, 2`,
      );
      const activationRaw = await queryRows<{ day: string; channel: string; n: number }>(
        ctx.bundle.db,
        sql`select to_char(ib.created_at + interval '7 hours', 'YYYY-MM-DD') as day, ib.channel,
                   count(*) filter (where exists (select 1 from game_rounds gr where gr.user_id = ib.invitee_id))::int as n
            from invite_bindings ib
            where ib.created_at >= ${startUtc} and ib.created_at < ${endUtc}
            group by 1, 2`,
      );
      for (const day of body.series) {
        for (const ch of day.channels) {
          const find = (rows: Array<{ day: string; channel: string; n: number }>) =>
            Number(rows.find((r) => r.day === day.date && r.channel === ch.channel)?.n ?? 0);
          expect(ch.newUsers).toBe(find(newUserRaw));
          expect(ch.bindings).toBe(find(bindingRaw));
          expect(ch.activations).toBe(find(activationRaw));
        }
      }

      const activityEnd = new Date(endUtc.getTime() + 8 * 24 * 60 * 60 * 1000);
      const [retRaw] = await queryRows<{ cohort: number; d1: number; d7: number }>(
        ctx.bundle.db,
        sql`with cohort as (
              select id, (created_at + interval '7 hours')::date as cohort_day
              from users where created_at >= ${startUtc} and created_at < ${endUtc}
            ),
            activity as (
              select user_id, (created_at + interval '7 hours')::date as act_day
              from events where user_id is not null and created_at >= ${startUtc} and created_at < ${activityEnd}
              union
              select user_id, (created_at + interval '7 hours')::date as act_day
              from game_rounds where created_at >= ${startUtc} and created_at < ${activityEnd}
            )
            select
              (select count(*)::int from cohort) as cohort,
              (select count(*)::int from cohort c where exists (select 1 from activity a where a.user_id = c.id and a.act_day = c.cohort_day + 1)) as d1,
              (select count(*)::int from cohort c where exists (select 1 from activity a where a.user_id = c.id and a.act_day = c.cohort_day + 7)) as d7`,
      );
      expect(body.retention.day1).toMatchObject({ cohortUsers: retRaw!.cohort, retainedUsers: retRaw!.d1 });
      expect(body.retention.day7).toMatchObject({ cohortUsers: retRaw!.cohort, retainedUsers: retRaw!.d7 });

      // 响应不含完整 telegramId
      expect(JSON.stringify(body)).not.toContain('380003');
    });

    it('overview：DAU/WAU/留存/新增/绑定/游戏局数/HP 通胀比与原始 SQL 一致', async () => {
      const res = await call(`/api/admin/analytics/overview?from=${FROM}&to=${TO}`, adminToken);
      expect(res.statusCode).toBe(200);
      const body = res.json();

      // 手工期望值
      expect(body.dauSeries).toEqual([
        { date: '2026-03-01', activeUsers: 2 }, // A, B
        { date: '2026-03-02', activeUsers: 2 }, // A, F
        { date: '2026-03-03', activeUsers: 2 }, // C, D
      ]);
      expect(body).toMatchObject({
        newUsers: 6,
        bindings: 5,
        activeUsers: 5,
        dauAverage: 2,
        wau: 6,
        gameRounds: 3,
        gamePlayers: 2,
        taskClaimsInRange: 2,
        timezone: 'Asia/Phnom_Penh',
        utcOffsetMinutes: 420,
      });
      expect(body.gamesByCode).toEqual([
        { gameCode: 'parity', rounds: 2 },
        { gameCode: 'lucky-number', rounds: 1 },
      ]);
      expect(body.retention).toEqual({
        day1: { cohortUsers: 6, retainedUsers: 2, rate: 33.33 },
        day7: { cohortUsers: 6, retainedUsers: 1, rate: 16.67 },
      });
      expect(body.hp).toEqual({
        grantedTotal: 42,
        grantedInRange: 37,
        spentInRange: 12,
        netInRange: 25,
        circulatingBalance: 27,
        activeUsers: 5,
        inflationRatio: 8.4,
        balancePerActive: 5.4,
      });

      // ---- 原始 SQL 对账 ----
      const startUtc = new Date('2026-02-28T17:00:00.000Z');
      const endUtc = new Date('2026-03-03T17:00:00.000Z');
      const dauRaw = await queryRows<{ day: string; active: number }>(
        ctx.bundle.db,
        sql`select to_char(act_day, 'YYYY-MM-DD') as day, count(distinct user_id)::int as active
            from (
              select user_id, (created_at + interval '7 hours')::date as act_day from events
                where user_id is not null and created_at >= ${startUtc} and created_at < ${endUtc}
              union
              select user_id, (created_at + interval '7 hours')::date as act_day from game_rounds
                where created_at >= ${startUtc} and created_at < ${endUtc}
              union
              select id as user_id, (last_seen_at + interval '7 hours')::date as act_day from users
                where last_seen_at >= ${startUtc} and last_seen_at < ${endUtc}
            ) x group by act_day`,
      );
      for (const point of body.dauSeries) {
        expect(point.activeUsers).toBe(Number(dauRaw.find((r) => r.day === point.date)?.active ?? 0));
      }

      const [activeRaw] = await queryRows<{ active: number }>(
        ctx.bundle.db,
        sql`select count(distinct user_id)::int as active from (
              select user_id from events where user_id is not null and created_at >= ${startUtc} and created_at < ${endUtc}
              union select user_id from game_rounds where created_at >= ${startUtc} and created_at < ${endUtc}
              union select id as user_id from users where last_seen_at >= ${startUtc} and last_seen_at < ${endUtc}
            ) x`,
      );
      expect(body.activeUsers).toBe(Number(activeRaw!.active));

      const wauStart = new Date(endUtc.getTime() - 7 * 24 * 60 * 60 * 1000);
      const [wauRaw] = await queryRows<{ active: number }>(
        ctx.bundle.db,
        sql`select count(distinct user_id)::int as active from (
              select user_id from events where user_id is not null and created_at >= ${wauStart} and created_at < ${endUtc}
              union select user_id from game_rounds where created_at >= ${wauStart} and created_at < ${endUtc}
              union select id as user_id from users where last_seen_at >= ${wauStart} and last_seen_at < ${endUtc}
            ) x`,
      );
      expect(body.wau).toBe(Number(wauRaw!.active));

      const [raw] = await queryRows<{
        new_users: number;
        bindings: number;
        rounds: number;
        players: number;
        claims: number;
        granted_total: string;
        granted_range: string;
        spent_range: string;
        balance: string;
      }>(
        ctx.bundle.db,
        sql`select
          (select count(*)::int from users where created_at >= ${startUtc} and created_at < ${endUtc}) as new_users,
          (select count(*)::int from invite_bindings where created_at >= ${startUtc} and created_at < ${endUtc}) as bindings,
          (select count(*)::int from game_rounds where created_at >= ${startUtc} and created_at < ${endUtc}) as rounds,
          (select count(distinct user_id)::int from game_rounds where created_at >= ${startUtc} and created_at < ${endUtc}) as players,
          (select count(*)::int from user_task_progress where claimed_at >= ${startUtc} and claimed_at < ${endUtc}) as claims,
          (select coalesce(sum(delta), 0)::bigint from point_ledger where currency = 'HP' and delta > 0) as granted_total,
          (select coalesce(sum(delta), 0)::bigint from point_ledger where currency = 'HP' and delta > 0 and created_at >= ${startUtc} and created_at < ${endUtc}) as granted_range,
          (select coalesce(sum(-delta), 0)::bigint from point_ledger where currency = 'HP' and delta < 0 and created_at >= ${startUtc} and created_at < ${endUtc}) as spent_range,
          (select coalesce(sum(hp_balance), 0)::bigint from point_accounts) as balance`,
      );
      expect(body.newUsers).toBe(raw!.new_users);
      expect(body.bindings).toBe(raw!.bindings);
      expect(body.gameRounds).toBe(raw!.rounds);
      expect(body.gamePlayers).toBe(raw!.players);
      expect(body.taskClaimsInRange).toBe(raw!.claims);
      expect(body.hp.grantedTotal).toBe(Number(raw!.granted_total));
      expect(body.hp.grantedInRange).toBe(Number(raw!.granted_range));
      expect(body.hp.spentInRange).toBe(Number(raw!.spent_range));
      expect(body.hp.netInRange).toBe(Number(raw!.granted_range) - Number(raw!.spent_range));
      expect(body.hp.circulatingBalance).toBe(Number(raw!.balance));
      const expectedRatio =
        body.hp.activeUsers > 0 ? Math.round((Number(raw!.granted_total) / body.hp.activeUsers) * 100) / 100 : 0;
      expect(body.hp.inflationRatio).toBe(expectedRatio);

      // 响应不含完整 telegramId
      expect(JSON.stringify(body)).not.toContain('380003');
    });

    it('时间窗过滤：查询过去区间返回 0，不混入今日数据', async () => {
      const res = await call('/api/admin/analytics/overview?from=2025-01-01&to=2025-01-07', adminToken);
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.days).toBe(7);
      expect(body.newUsers).toBe(0);
      expect(body.bindings).toBe(0);
      expect(body.activeUsers).toBe(0);
      expect(body.gameRounds).toBe(0);
      expect(body.hp.grantedInRange).toBe(0);
      expect(body.hp.spentInRange).toBe(0);
      expect(body.hp.grantedTotal).toBe(42); // 累计发放为全时段真实值
      expect(body.hp.inflationRatio).toBe(0); // 无活跃用户时为 0

      const channels = await call('/api/admin/analytics/channels?from=2025-01-01&to=2025-01-07', adminToken);
      expect(channels.statusCode).toBe(200);
      expect(channels.json().totals).toEqual({ newUsers: 0, bindings: 0, activations: 0, conversionRate: 0 });
      expect(channels.json().retention.day1).toEqual({ cohortUsers: 0, retainedUsers: 0, rate: 0 });
    });

    it('analysis 接口为只读：写方法不存在', async () => {
      for (const url of ['/api/admin/analytics/channels', '/api/admin/analytics/overview']) {
        const post = await ctx.bundle.app.inject({
          method: 'POST',
          url,
          headers: authHeader(adminToken),
          payload: {},
        });
        expect([400, 404, 405]).toContain(post.statusCode);
      }
    });
  });
});
