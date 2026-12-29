import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { migrate, queryRows, pointAccounts, userTaskProgress } from '@hash-play/database';
import { claimTask, getPointsMe, listUserTasks } from '../../apps/api/src/services/points';
import { admins, auditLogs, pointLedger, taskDefinitions } from '@hash-play/database';
import {
  assertErrorShape,
  authHeader,
  createTestApp as createBaseTestApp,
  loginTelegram,
  TEST_ADMIN_PASSWORD,
  TEST_ADMIN_USERNAME,
  type AuthedUser,
  type TestContext,
} from '../helpers';

describe('M3 积分、账本、任务与等级 API（独立 PostgreSQL 17）', () => {
  let ctx: TestContext;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let adminToken: string;
  let viewerToken: string;
  let assertionCount = 0;
  afterEach(() => { assertionCount += expect.getState().assertionCalls; });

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

  async function playOne(token: string, option = 'even', idempotencyKey?: string) {
    const c = await call('GET', '/api/games/commitment', token);
    const res = await call('POST', '/api/games/parity/play', token, {
      option,
      commitmentHash: c.json().serverSeedHash,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  }

  beforeAll(async () => {
    const databaseUrl = process.env.A07_DATABASE_URL;
    if (!databaseUrl) throw new Error('A07_DATABASE_URL is required; no fallback database is allowed');
    const target = new URL(databaseUrl);
    if (target.hostname !== '127.0.0.1' || target.port !== '55437' || target.pathname !== '/hashplay_a07_acceptance') {
      throw new Error('A07 requires the dedicated local acceptance database on port 55437');
    }
    ctx = await createBaseTestApp({ DATABASE_URL: databaseUrl, PORT: '4010' });
    expect(ctx.bundle.driver).toBe('postgres');
    await ctx.bundle.app.listen({ host: '127.0.0.1', port: 4010 });
    alice = await loginTelegram(ctx, { id: 800001, first_name: 'Alice' });
    bob = await loginTelegram(ctx, { id: 800002, first_name: 'Bob' }, { ref: alice.inviteCode });

    const adminLogin = await call('POST', '/api/admin/login', undefined, {
      username: TEST_ADMIN_USERNAME,
      password: TEST_ADMIN_PASSWORD,
    });
    adminToken = adminLogin.json().token;

    const [adminRow] = await ctx.bundle.db.select().from(admins);
    await ctx.bundle.db
      .insert(admins)
      .values({ username: 'pointsviewer', passwordHash: adminRow!.passwordHash, role: 'viewer' });
    const viewerLogin = await call('POST', '/api/admin/login', undefined, {
      username: 'pointsviewer',
      password: TEST_ADMIN_PASSWORD,
    });
    viewerToken = viewerLogin.json().token;
  });

  afterAll(async () => {
    await ctx?.close();
    console.log(`A07 test assertions: ${assertionCount}`);
  });

  it('0002_points.sql 迁移幂等重复执行不出错、不重复种子', async () => {
    const sqlPath = join(process.cwd(), 'database', 'migrations', '0002_points.sql');
    const migrationSql = readFileSync(sqlPath, 'utf8');
    // Repeat actual SQL twice through node-postgres, then verify the migration runner is a no-op.
    const raw = (ctx.bundle.db as unknown as { $client: { query: (s: string) => Promise<{ rows: Record<string, unknown>[] }> } }).$client;
    await raw.query(migrationSql);
    await raw.query(migrationSql);
    expect(await migrate(raw)).toEqual({ applied: [] });
    const defs = await ctx.bundle.db.select().from(taskDefinitions);
    expect(defs).toHaveLength(5);
  });

  it('未登录 401；用户/管理员 token 隔离；不存在的跨用户与红线接口 404', async () => {
    for (const url of ['/api/points/me', '/api/points/history', '/api/tasks']) {
      expect((await call('GET', url)).statusCode).toBe(401);
      expect((await call('GET', url, adminToken)).statusCode).toBe(401);
    }
    expect((await call('POST', '/api/tasks/daily_signin/claim')).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/points/overview', alice.token)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/points/ledger', alice.token)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/tasks', alice.token)).statusCode).toBe(401);
    expect((await call('GET', `/api/points/users/${alice.userId}`, bob.token)).statusCode).toBe(404);
    expect((await call('GET', `/api/points/history?userId=${alice.userId}`, bob.token)).statusCode).toBe(400);

    // 红线检查：绝不存在提现/兑换/转赠/返佣接口
    for (const path of [
      '/api/points/withdraw',
      '/api/points/exchange',
      '/api/points/transfer',
      '/api/wallet',
      '/api/admin/withdrawals',
      '/api/referral/commission',
    ]) {
      expect((await call('POST', path, alice.token, {})).statusCode).toBe(404);
      expect((await call('GET', path, alice.token)).statusCode).toBe(404);
    }
  });

  it('/api/points/me 初始为 0，/api/tasks 返回 5 个真实任务且反映邀请绑定进度', async () => {
    const me = await call('GET', '/api/points/me', alice.token);
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({
      hp: 0,
      xp: 0,
      level: 1,
      nextLevelXp: 100,
      progressPercent: 0,
      todayEarned: { hp: 0, xp: 0 },
    });

    const aliceTasks = await call('GET', '/api/tasks', alice.token);
    expect(aliceTasks.statusCode).toBe(200);
    expect(aliceTasks.json().timezone).toBe('Asia/Phnom_Penh');
    const items = aliceTasks.json().items as Array<{ code: string; claimable: boolean; progress: number; target: number }>;
    expect(items.map((t) => t.code)).toEqual([
      'newbie_bind_invite',
      'newbie_first_game',
      'newbie_set_nickname',
      'daily_signin',
      'daily_play_3',
    ]);
    expect(items.find((t) => t.code === 'daily_signin')?.claimable).toBe(true);
    expect(items.find((t) => t.code === 'newbie_bind_invite')?.claimable).toBe(false);

    // bob 注册时绑定了 alice 的邀请码，newbie_bind_invite 应可直接领取
    const bobTasks = await call('GET', '/api/tasks', bob.token);
    const bobBind = bobTasks.json().items.find((t: { code: string }) => t.code === 'newbie_bind_invite');
    expect(bobBind).toMatchObject({ progress: 1, target: 1, claimable: true, claimed: false });
  });

  it('未达标领取返回 400；未知任务 404；每日签到领取写入账本；重复领取 409 幂等', async () => {
    const notDone = await call('POST', '/api/tasks/newbie_first_game/claim', alice.token);
    expect(notDone.statusCode).toBe(400);
    assertErrorShape(notDone.json(), 'TASK_NOT_COMPLETED');

    const unknown = await call('POST', '/api/tasks/no_such_task/claim', alice.token);
    expect(unknown.statusCode).toBe(404);
    assertErrorShape(unknown.json(), 'TASK_NOT_FOUND');

    const claim = await call('POST', '/api/tasks/daily_signin/claim', alice.token);
    expect(claim.statusCode).toBe(200);
    expect(claim.json().granted).toEqual({ hp: 2, xp: 10 });
    expect(claim.json().points).toMatchObject({ hp: 2, xp: 10, level: 1, progressPercent: 10, todayEarned: { hp: 2, xp: 10 } });
    expect(claim.json().task).toMatchObject({ code: 'daily_signin', claimed: true, claimable: false, claimedCountToday: 1 });

    // 重复领取幂等拒绝
    const dup = await call('POST', '/api/tasks/daily_signin/claim', alice.token);
    expect(dup.statusCode).toBe(409);
    assertErrorShape(dup.json(), 'TASK_ALREADY_CLAIMED');

    const meAfter = (await call('GET', '/api/points/me', alice.token)).json();
    expect(meAfter.hp).toBe(2);
    expect(meAfter.xp).toBe(10);
  });

  it('绑定邀请与设置昵称推进新手任务并可正常领取', async () => {
    const bindClaim = await call('POST', '/api/tasks/newbie_bind_invite/claim', bob.token);
    expect(bindClaim.statusCode).toBe(200);
    expect(bindClaim.json().granted).toEqual({ hp: 10, xp: 20 });
    expect(bindClaim.json().points).toMatchObject({ hp: 10, xp: 20, level: 1 });

    const nickRes = await call('PATCH', '/api/me/settings', alice.token, { nickname: 'AlicePro' });
    expect(nickRes.statusCode).toBe(200);
    const nickClaim = await call('POST', '/api/tasks/newbie_set_nickname/claim', alice.token);
    expect(nickClaim.statusCode).toBe(200);
    expect(nickClaim.json().granted).toEqual({ hp: 3, xp: 10 });
    // alice: 2+3=5 HP, 10+10=20 XP
    expect(nickClaim.json().points).toMatchObject({ hp: 5, xp: 20 });
  });

  it('挑战完成后自动推进任务进度，并按固定额度发放 game_complete（每日上限 5 次，幂等重试不重复发）', async () => {
    // 第一次挑战（带 idempotencyKey）
    await playOne(alice.token, 'even', 'round-idem-1');
    // 重试同一次挑战：不应重复加进度或发积分
    await playOne(alice.token, 'even', 'round-idem-1');

    let me = (await call('GET', '/api/points/me', alice.token)).json();
    // 5 + 1 = 6 HP, 20 + 2 = 22 XP
    expect(me.hp).toBe(6);
    expect(me.xp).toBe(22);

    // 再玩 2 次（共 3 次），daily_play_3 可领取
    await playOne(alice.token, 'odd');
    await playOne(alice.token, 'even');

    const tasks = (await call('GET', '/api/tasks', alice.token)).json().items;
    expect(tasks.find((t: { code: string }) => t.code === 'newbie_first_game')).toMatchObject({
      progress: 1,
      claimable: true,
    });
    expect(tasks.find((t: { code: string }) => t.code === 'daily_play_3')).toMatchObject({
      progress: 3,
      claimable: true,
    });

    // 再玩 3 次（共 6 次），game_complete 奖励仅前 5 次发放（5 HP / 10 XP）
    await playOne(alice.token, 'even');
    await playOne(alice.token, 'odd');
    await playOne(alice.token, 'even');

    me = (await call('GET', '/api/points/me', alice.token)).json();
    // 5 (tasks) + 5 (capped game_complete) = 10 HP; 20 (tasks) + 10 (capped) = 30 XP
    expect(me.hp).toBe(10);
    expect(me.xp).toBe(30);

    // 领取 newbie_first_game (+5 HP, +15 XP) 和 daily_play_3 (+3 HP, +15 XP)
    const c1 = await call('POST', '/api/tasks/newbie_first_game/claim', alice.token);
    expect(c1.statusCode).toBe(200);
    const c2 = await call('POST', '/api/tasks/daily_play_3/claim', alice.token);
    expect(c2.statusCode).toBe(200);
    expect(c2.json().points).toMatchObject({ hp: 18, xp: 60, level: 1, progressPercent: 60 });
  });

  it('账本分页与跨用户隔离；账本只追加（直接 UPDATE/DELETE 抛错）', async () => {
    const p1 = await call('GET', '/api/points/history?page=1&pageSize=3', alice.token);
    expect(p1.statusCode).toBe(200);
    const p1Body = p1.json();
    expect(p1Body.page).toBe(1);
    expect(p1Body.pageSize).toBe(3);
    expect(p1Body.items).toHaveLength(3);
    expect(p1Body.total).toBeGreaterThanOrEqual(14);

    // bob 的账本只有自己的 2 条（newbie_bind_invite HP + XP）
    const bobHist = (await call('GET', '/api/points/history', bob.token)).json();
    expect(bobHist.total).toBe(2);

    // 非法分页 400
    expect((await call('GET', '/api/points/history?page=0', alice.token)).statusCode).toBe(400);
    expect((await call('GET', '/api/points/history?pageSize=101', alice.token)).statusCode).toBe(400);

    // 数据库层触发器：禁止 UPDATE / DELETE
    const anyId = p1Body.items[0].id as string;
    await expect(ctx.bundle.db.update(pointLedger).set({ delta: 999 }).where(eq(pointLedger.id, anyId))).rejects.toThrow();
    await expect(ctx.bundle.db.delete(pointLedger).where(eq(pointLedger.id, anyId))).rejects.toThrow();
  });

  it('管理后台 overview / ledger 过滤 / adjust 校验与审计 / tasks 启停 / viewer 403', async () => {
    const overview = await call('GET', '/api/admin/points/overview', viewerToken);
    expect(overview.statusCode).toBe(200);
    expect(overview.json()).toMatchObject({
      accountCount: 2,
      totalHpGranted: 28,
      totalXpGranted: 80,
      totalHpBalance: 28,
      totalXp: 80,
      todayHpGranted: 28,
      todayXpGranted: 80,
    });

    const filtered = await call(
      'GET',
      `/api/admin/points/ledger?userId=${bob.userId}&currency=HP&page=1&pageSize=10`,
      adminToken,
    );
    expect(filtered.statusCode).toBe(200);
    expect(filtered.json().total).toBe(1);
    expect(filtered.json().items[0]).toMatchObject({ userId: bob.userId, currency: 'HP', delta: 10 });

    // viewer 尝试 adjust 与 PATCH task 均 403 并写拒绝审计
    const denyAdj = await call('POST', '/api/admin/points/adjust', viewerToken, {
      userId: bob.userId,
      currency: 'HP',
      delta: 5,
      reason: 'viewer attempt',
    });
    expect(denyAdj.statusCode).toBe(403);
    assertErrorShape(denyAdj.json(), 'ADMIN_FORBIDDEN');

    const denyTask = await call('PATCH', '/api/admin/tasks/daily_signin', viewerToken, { enabled: false });
    expect(denyTask.statusCode).toBe(403);
    assertErrorShape(denyTask.json(), 'ADMIN_FORBIDDEN');

    const deniedLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.points.write_denied'));
    expect(deniedLogs.length).toBe(2);

    // 禁止把 HP 扣成负数
    const negHp = await call('POST', '/api/admin/points/adjust', adminToken, {
      userId: bob.userId,
      currency: 'HP',
      delta: -11,
      reason: 'too large deduction',
    });
    expect(negHp.statusCode).toBe(400);
    assertErrorShape(negHp.json(), 'INSUFFICIENT_POINTS');

    // 禁止扣减 XP
    const negXp = await call('POST', '/api/admin/points/adjust', adminToken, {
      userId: bob.userId,
      currency: 'XP',
      delta: -1,
      reason: 'xp decrease',
    });
    expect(negXp.statusCode).toBe(400);
    assertErrorShape(negXp.json(), 'XP_DECREASE_NOT_ALLOWED');

    // 正常 adjust（XP +85 -> bob 20 + 85 = 105 XP -> L2）
    const adjXp = await call('POST', '/api/admin/points/adjust', adminToken, {
      userId: bob.userId,
      currency: 'XP',
      delta: 85,
      reason: 'beta feedback bonus',
      idempotencyKey: 'adj-bob-xp-1',
    });
    expect(adjXp.statusCode).toBe(200);
    expect(adjXp.json().account).toEqual({ userId: bob.userId, hp: 10, xp: 105, level: 2 });

    // 重复 idempotencyKey 409
    const dupAdj = await call('POST', '/api/admin/points/adjust', adminToken, {
      userId: bob.userId,
      currency: 'XP',
      delta: 85,
      reason: 'beta feedback bonus',
      idempotencyKey: 'adj-bob-xp-1',
    });
    expect(dupAdj.statusCode).toBe(409);
    assertErrorShape(dupAdj.json(), 'IDEMPOTENCY_CONFLICT');

    // 正常扣减 HP（10 - 3 = 7）
    const adjHp = await call('POST', '/api/admin/points/adjust', adminToken, {
      userId: bob.userId,
      currency: 'HP',
      delta: -3,
      reason: 'manual correction',
    });
    expect(adjHp.statusCode).toBe(200);
    expect(adjHp.json().account.hp).toBe(7);

    // 审计日志已记录两次成功 adjust
    const adjLogs = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.points.adjusted'));
    expect(adjLogs).toHaveLength(2);

    // 管理员启停任务 + 审计
    const adminTasks = await call('GET', '/api/admin/tasks', adminToken);
    expect(adminTasks.statusCode).toBe(200);
    expect(adminTasks.json().items.find((t: { code: string }) => t.code === 'daily_signin').claimCount).toBe(1);

    const disable = await call('PATCH', '/api/admin/tasks/daily_signin', adminToken, { enabled: false });
    expect(disable.statusCode).toBe(200);
    expect(disable.json().task.enabled).toBe(false);

    const claimDisabled = await call('POST', '/api/tasks/daily_signin/claim', bob.token);
    expect(claimDisabled.statusCode).toBe(403);
    assertErrorShape(claimDisabled.json(), 'TASK_DISABLED');

    const reenable = await call('PATCH', '/api/admin/tasks/daily_signin', adminToken, { enabled: true });
    expect(reenable.statusCode).toBe(200);
    expect(reenable.json().task.enabled).toBe(true);

    const taskLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.task.enabled_changed'));
    expect(taskLogs).toHaveLength(2);
  });

  it('真实 TCP 4010 健康检查，驱动与 PostgreSQL 17 版本匹配', async () => {
    const health = await fetch('http://127.0.0.1:4010/api/health');
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ database: 'ok' });
    const [server] = await queryRows<{ version: string; database: string }>(ctx.bundle.db,
      sql`SELECT current_setting('server_version') AS version, current_database() AS database`);
    expect(server.version).toMatch(/^17\./);
    expect(server.database).toBe('hashplay_a07_acceptance');
    console.log('A07 PostgreSQL version:', server.version, 'driver:', ctx.bundle.driver);
  });

  it('12 个并发签到仅一次成功，账户/两币账本/领取标记一致', async () => {
    const user = await loginTelegram(ctx, { id: 810001 });
    const results = await Promise.all(Array.from({ length: 12 }, () => call('POST', '/api/tasks/daily_signin/claim', user.token)));
    expect(results.filter(r => r.statusCode === 200)).toHaveLength(1);
    expect(results.filter(r => r.statusCode === 409 && r.json().code === 'TASK_ALREADY_CLAIMED')).toHaveLength(11);
    expect((await call('GET', '/api/points/me', user.token)).json()).toMatchObject({ hp: 2, xp: 10 });
    expect((await call('GET', '/api/points/history', user.token)).json().total).toBe(2);
    const claims = await ctx.bundle.db.select().from(userTaskProgress).where(eq(userTaskProgress.userId, user.userId));
    expect(claims.filter(x => x.claimedAt !== null)).toHaveLength(1);
  });

  it('并发扣减不穿透 HP，重复调整 key 仅一次成功且无丢失更新', async () => {
    const user = await loginTelegram(ctx, { id: 810002 });
    await call('POST', '/api/tasks/daily_signin/claim', user.token);
    const deductions = await Promise.all(['a', 'b'].map(key => call('POST', '/api/admin/points/adjust', adminToken, {
      userId: user.userId, currency: 'HP', delta: -2, reason: 'A07 deduction', idempotencyKey: `a07-debit-${key}`,
    })));
    expect(deductions.map(r => r.statusCode).sort()).toEqual([200, 400]);
    expect(deductions.find(r => r.statusCode === 400)!.json().code).toBe('INSUFFICIENT_POINTS');
    const grants = await Promise.all(Array.from({ length: 8 }, () => call('POST', '/api/admin/points/adjust', adminToken, {
      userId: user.userId, currency: 'HP', delta: 5, reason: 'A07 retry', idempotencyKey: 'a07-grant-once',
    })));
    expect(grants.filter(r => r.statusCode === 200)).toHaveLength(1);
    expect(grants.filter(r => r.statusCode === 409 && r.json().code === 'IDEMPOTENCY_CONFLICT')).toHaveLength(7);
    expect((await call('GET', '/api/points/me', user.token)).json()).toMatchObject({ hp: 5, xp: 10 });
    expect((await call('GET', '/api/points/history', user.token)).json().total).toBe(4);
  });

  it('XP 写入故障使 HP/XP/进度整笔回滚，去掉故障后可重新领取', async () => {
    const user = await loginTelegram(ctx, { id: 810003 });
    const db = ctx.bundle.db;
    // Only this disposable database gets a temporary trigger, removed even if assertions fail.
    await db.execute(sql`CREATE FUNCTION a07_fail_xp() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.currency = 'XP' THEN RAISE EXCEPTION 'a07_injected_failure'; END IF; RETURN NEW; END; $$`);
    await db.execute(sql`CREATE TRIGGER a07_fail_xp BEFORE INSERT ON point_ledger FOR EACH ROW EXECUTE FUNCTION a07_fail_xp()`);
    try {
      const failed = await call('POST', '/api/tasks/daily_signin/claim', user.token);
      expect(failed.statusCode).toBe(500);
      expect((await call('GET', '/api/points/me', user.token)).json()).toMatchObject({ hp: 0, xp: 0 });
      expect((await call('GET', '/api/points/history', user.token)).json().total).toBe(0);
      expect(await db.select().from(userTaskProgress).where(eq(userTaskProgress.userId, user.userId))).toHaveLength(0);
      expect(await db.select().from(pointAccounts).where(eq(pointAccounts.userId, user.userId))).toHaveLength(0);
    } finally {
      await db.execute(sql`DROP TRIGGER a07_fail_xp ON point_ledger`);
      await db.execute(sql`DROP FUNCTION a07_fail_xp()`);
    }
    expect((await call('POST', '/api/tasks/daily_signin/claim', user.token)).statusCode).toBe(200);
  });

  it('UTC+7 日界切换签到周期，前一日不可重领，新一日仅计新奖励', async () => {
    const user = await loginTelegram(ctx, { id: 810004 });
    const before = new Date('2026-12-28T16:59:59.999Z');
    const after = new Date('2026-12-28T17:00:00.000Z');
    expect((await claimTask(ctx.bundle.db, user.userId, 'daily_signin', before)).task.periodKey).toBe('2026-12-28');
    await expect(claimTask(ctx.bundle.db, user.userId, 'daily_signin', before)).rejects.toMatchObject({ code: 'TASK_ALREADY_CLAIMED' });
    expect(await getPointsMe(ctx.bundle.db, user.userId, before)).toMatchObject({ todayEarned: { hp: 2, xp: 10 } });
    const next = await listUserTasks(ctx.bundle.db, user.userId, after);
    expect(next.items.find(x => x.code === 'daily_signin')).toMatchObject({ periodKey: '2026-12-29', claimable: true, claimed: false });
    expect((await claimTask(ctx.bundle.db, user.userId, 'daily_signin', after)).points).toMatchObject({ hp: 4, xp: 20, todayEarned: { hp: 2, xp: 10 } });
  });

  it('PostgreSQL 约束拒绝负账户、非法账本和零值调整，失败不改变账户', async () => {
    const user = await loginTelegram(ctx, { id: 810005 });
    expect((await call('POST', '/api/tasks/daily_signin/claim', user.token)).statusCode).toBe(200);
    await expect(ctx.bundle.db.update(pointAccounts).set({ hpBalance: -1 }).where(eq(pointAccounts.userId, user.userId))).rejects.toThrow();
    await expect(ctx.bundle.db.update(pointAccounts).set({ xp: -1 }).where(eq(pointAccounts.userId, user.userId))).rejects.toThrow();
    for (const [currency, delta] of [['XP', -1], ['HP', 0], ['USD', 1]] as const) {
      await expect(ctx.bundle.db.insert(pointLedger).values({ userId: user.userId, currency, delta, reason: 'A07 invalid', idempotencyKey: `a07-invalid-${currency}-${delta}` })).rejects.toThrow();
    }
    for (const delta of [0, 1.5]) {
      expect((await call('POST', '/api/admin/points/adjust', adminToken, { userId: user.userId, currency: 'HP', delta, reason: 'A07 invalid' })).statusCode).toBe(400);
    }
    expect((await call('GET', '/api/points/me', user.token)).json()).toMatchObject({ hp: 2, xp: 10 });
  });


  it('8 个相同 key 的并发挑战返回同一轮，仅发一次奖励和一次进度', async () => {
    const user = await loginTelegram(ctx, { id: 810006 });
    const commitment = (await call('GET', '/api/games/commitment', user.token)).json();
    const results = await Promise.all(Array.from({ length: 8 }, () => call('POST', '/api/games/parity/play', user.token, {
      option: 'even', commitmentHash: commitment.serverSeedHash, idempotencyKey: 'a07-round-once',
    })));
    expect(results.map(r => r.statusCode)).toEqual(Array(8).fill(200));
    expect(new Set(results.map(r => r.json().round.id)).size).toBe(1);
    expect((await call('GET', '/api/games/history', user.token)).json().total).toBe(1);
    expect((await call('GET', '/api/points/me', user.token)).json()).toMatchObject({ hp: 1, xp: 2 });
    expect((await call('GET', '/api/points/history', user.token)).json().total).toBe(2);
    const tasks = (await call('GET', '/api/tasks', user.token)).json().items;
    expect(tasks.find((x: { code: string }) => x.code === 'daily_play_3').progress).toBe(1);
  });

  it('静态数据集账本分页不重不漏，与数据库降序一致，后台过滤总数准确', async () => {
    const expected = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, alice.userId));
    const ids: string[] = [];
    for (let page = 1; page <= Math.ceil(expected.length / 3); page++) {
      const response = (await call('GET', `/api/points/history?page=${page}&pageSize=3`, alice.token)).json();
      expect(response.total).toBe(expected.length);
      ids.push(...response.items.map((x: { id: string }) => x.id));
    }
    expect(new Set(ids).size).toBe(expected.length);
    const ordered = await queryRows<{ id: string }>(ctx.bundle.db, sql`SELECT id FROM point_ledger WHERE user_id = ${alice.userId} ORDER BY created_at DESC, id DESC`);
    expect(ids).toEqual(ordered.map(x => x.id));
    const hp = expected.filter(x => x.currency === 'HP');
    const filtered = (await call('GET', `/api/admin/points/ledger?userId=${alice.userId}&currency=HP&pageSize=100`, adminToken)).json();
    expect(filtered.total).toBe(hp.length);
    expect(filtered.items.every((x: { userId: string; currency: string }) => x.userId === alice.userId && x.currency === 'HP')).toBe(true);
  });

  it('最终全库账户等于账本净变动且全局概览统计一致', async () => {
    const mismatches = await queryRows(ctx.bundle.db, sql`
      SELECT a.user_id FROM point_accounts a LEFT JOIN point_ledger l ON l.user_id = a.user_id
      GROUP BY a.user_id, a.hp_balance, a.xp
      HAVING a.hp_balance <> COALESCE(SUM(l.delta) FILTER (WHERE l.currency='HP'),0)
          OR a.xp <> COALESCE(SUM(l.delta) FILTER (WHERE l.currency='XP'),0)`);
    expect(mismatches).toEqual([]);
    const [totals] = await queryRows<{ hp: string; xp: string; hpGranted: string; xpGranted: string }>(ctx.bundle.db, sql`
      SELECT COALESCE(SUM(delta) FILTER (WHERE currency='HP'),0) AS hp,
             COALESCE(SUM(delta) FILTER (WHERE currency='XP'),0) AS xp,
             COALESCE(SUM(delta) FILTER (WHERE currency='HP' AND delta>0),0) AS "hpGranted",
             COALESCE(SUM(delta) FILTER (WHERE currency='XP' AND delta>0),0) AS "xpGranted"
      FROM point_ledger`);
    expect((await call('GET', '/api/admin/points/overview', adminToken)).json()).toMatchObject({
      totalHpBalance: Number(totals.hp), totalXp: Number(totals.xp),
      totalHpGranted: Number(totals.hpGranted), totalXpGranted: Number(totals.xpGranted),
    });
  });

});
