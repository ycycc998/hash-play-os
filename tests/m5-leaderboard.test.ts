import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  auditLogs,
  featureFlags,
  inviteBindings,
  pointLedger,
  queryRows,
  teamMembers,
  teams,
  userPrivacySettings,
  users,
} from '@hash-play/database';
import type { LeaderboardResponse, PrivacySettingsResponse } from '@hash-play/shared-types';
import {
  LEADERBOARD_CACHE_TTL_MS,
  clearLeaderboardCache,
  getLeaderboardWeekPeriod,
} from '../apps/api/src/services/leaderboard';
import {
  assertErrorShape,
  authHeader,
  createTestApp,
  loginTelegram,
  type AuthedUser,
  type TestContext,
} from './helpers';

const HOUR = 60 * 60 * 1000;
const FORBIDDEN_TEXT = /提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/;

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

function expectNoSensitiveFields(body: unknown, bannedSubstrings: string[] = []) {
  const keys = new Set(collectKeys(body).map((k) => k.toLowerCase()));
  for (const key of [
    'telegramid',
    'telegram_id',
    'username',
    'firstname',
    'first_name',
    'lastname',
    'last_name',
    'nickname',
    'bet',
    'odds',
    'payout',
    'stake',
    'wager',
    'jackpot',
    'deposit',
    'withdraw',
    'transfer',
  ]) {
    expect(keys.has(key), `unexpected key ${key}`).toBe(false);
  }
  const text = JSON.stringify(body);
  expect(text).not.toMatch(FORBIDDEN_TEXT);
  for (const banned of bannedSubstrings) {
    expect(text.includes(banned), `response must not include ${banned}`).toBe(false);
  }
}

describe('V1.1 M5.2 真实榜单与隐私设置（M5-B05 / M5-B06，v11.leaderboard）', () => {
  let ctx: TestContext;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let carol: AuthedUser;
  let dave: AuthedUser;
  let erin: AuthedUser;
  let frank: AuthedUser;
  let gina: AuthedUser;
  let henry: AuthedUser;
  let iris: AuthedUser;
  let jack: AuthedUser;
  let kate: AuthedUser;
  let liam: AuthedUser;
  let period: { start: Date; end: Date };
  let ledgerSeq = 0;

  const call = (
    method: 'GET' | 'PATCH' | 'POST',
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

  async function setLeaderboardFlag(enabled: boolean) {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v11.leaderboard'));
    clearLeaderboardCache();
  }

  async function setOptIn(token: string, userId: string, enabled: boolean) {
    const res = await call('PATCH', '/api/me/privacy', token, { leaderboardOptIn: enabled });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ leaderboardOptIn: enabled });
    const [row] = await ctx.bundle.db
      .select()
      .from(userPrivacySettings)
      .where(eq(userPrivacySettings.userId, userId));
    expect(row?.leaderboardOptIn).toBe(enabled);
  }

  async function addLedger(
    userId: string,
    delta: number,
    at: Date,
    opts: { currency?: 'HP' | 'XP'; reason?: string; key?: string } = {},
  ) {
    ledgerSeq += 1;
    await ctx.bundle.db.insert(pointLedger).values({
      userId,
      currency: opts.currency ?? 'XP',
      delta,
      reason: opts.reason ?? 'game_complete',
      idempotencyKey: opts.key ?? `seed:${ledgerSeq}`,
      createdAt: at,
    });
  }

  async function getLeaderboardHttp(token: string, scope: string) {
    return call('GET', `/api/leaderboard?scope=${scope}`, token);
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    let nextTelegramId = 1530001;
    const next = (name: string) => {
      const id = nextTelegramId++;
      return { id, username: `u_${name}${id}`, first_name: `User${id}` };
    };
    alice = await loginTelegram(ctx, next('al'));
    bob = await loginTelegram(ctx, next('bo'), { ref: alice.inviteCode });
    carol = await loginTelegram(ctx, next('ca'), { ref: alice.inviteCode });
    dave = await loginTelegram(ctx, next('da'), { ref: carol.inviteCode });
    erin = await loginTelegram(ctx, next('er'));
    frank = await loginTelegram(ctx, next('fr'));
    gina = await loginTelegram(ctx, next('gi'), { ref: alice.inviteCode });
    henry = await loginTelegram(ctx, next('he'), { ref: alice.inviteCode });
    iris = await loginTelegram(ctx, next('ir'), { ref: alice.inviteCode });
    jack = await loginTelegram(ctx, next('ja'), { ref: alice.inviteCode });
    kate = await loginTelegram(ctx, next('ka'), { ref: alice.inviteCode });
    liam = await loginTelegram(ctx, next('li'));

    // 展示名：bob 设置 nickname（优先展示 nickname）；gina 无 nickname / 无姓名为「玩家」
    await ctx.bundle.db.update(users).set({ nickname: 'BobNick' }).where(eq(users.id, bob.userId));
    await ctx.bundle.db
      .update(users)
      .set({ nickname: null, firstName: '', lastName: null })
      .where(eq(users.id, gina.userId));

    // 队伍：team1 = alice(owner) + erin；team2 = frank；bob / carol 等未入队
    const [team1] = await ctx.bundle.db
      .insert(teams)
      .values({ code: 'TEAMALIC', name: 'Alice Team', ownerId: alice.userId })
      .returning();
    await ctx.bundle.db.insert(teamMembers).values([
      { teamId: team1!.id, userId: alice.userId, role: 'owner' },
      { teamId: team1!.id, userId: erin.userId, role: 'member' },
    ]);
    const [team2] = await ctx.bundle.db
      .insert(teams)
      .values({ code: 'TEAMFRAN', name: 'Frank Team', ownerId: frank.userId })
      .returning();
    await ctx.bundle.db
      .insert(teamMembers)
      .values({ teamId: team2!.id, userId: frank.userId, role: 'owner' });

    period = getLeaderboardWeekPeriod(new Date());
    const s = period.start.getTime();

    // alice：有效 20 + 10 = 30；admin_adjust 500 不计；上周 70 不计；HP 不计
    await addLedger(alice.userId, 20, new Date(s + 1 * HOUR), { reason: 'game_complete' });
    await addLedger(alice.userId, 10, new Date(s + 2 * HOUR), { reason: 'daily_play_3' });
    await addLedger(alice.userId, 500, new Date(s + 3 * HOUR), { reason: 'admin_adjust' });
    await addLedger(alice.userId, 70, new Date(s - 1), { reason: 'game_complete' });
    await addLedger(alice.userId, 5, new Date(s + 1 * HOUR), { currency: 'HP', reason: 'game_complete' });
    // bob：30 + 20 = 50（最早入账 s+4h）；下周（period.end）40 不计
    await addLedger(bob.userId, 30, new Date(s + 4 * HOUR));
    await addLedger(bob.userId, 20, new Date(s + 5 * HOUR));
    await addLedger(bob.userId, 40, period.end);
    // carol：100（未 opt-in，他人不可见）
    await addLedger(carol.userId, 100, new Date(s + 1 * HOUR));
    // dave：40（carol 的好友，opt-in 后仅出现在 carol 的好友榜）
    await addLedger(dave.userId, 40, new Date(s + 1 * HOUR));
    // erin：50（alice 队友，最早入账 s+30m）
    await addLedger(erin.userId, 50, new Date(s + 30 * 60 * 1000));
    // frank：80（alice 范围外）
    await addLedger(frank.userId, 80, new Date(s + 1 * HOUR));
    // henry：边界值：period.start（含）+ period.end-1ms（含）= 20；start-1ms 与 end 不计
    await addLedger(henry.userId, 10, period.start);
    await addLedger(henry.userId, 10, new Date(period.end.getTime() - 1));
    await addLedger(henry.userId, 99, new Date(period.start.getTime() - 1));
    await addLedger(henry.userId, 99, period.end);
    // iris：20（最早入账 s+1h，晚于 henry 的 period.start → 并列时排 henry 之后）
    await addLedger(iris.userId, 20, new Date(s + 1 * HOUR));
    // jack / kate：各 10，最早入账时间完全相同 → 按 userId 升序打破并列
    await addLedger(jack.userId, 10, new Date(s + 3 * HOUR));
    await addLedger(kate.userId, 10, new Date(s + 3 * HOUR));
    // gina：0 分（仍出现在榜单中，展示名「玩家」）
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(() => {
    clearLeaderboardCache();
  });

  it('周榜周期纯函数：Asia/Phnom_Penh 周一 00:00（UTC+7）切周', () => {
    // 2027-01-01（周五）17:00 +07
    const fri = getLeaderboardWeekPeriod(new Date('2027-01-01T10:00:00.000Z'));
    expect(fri.start.toISOString()).toBe('2026-12-27T17:00:00.000Z');
    expect(fri.end.toISOString()).toBe('2027-01-03T17:00:00.000Z');
    // 周日 23:59:59 +07 仍属同一周
    const sun = getLeaderboardWeekPeriod(new Date('2027-01-03T16:59:59.999Z'));
    expect(sun.start.toISOString()).toBe('2026-12-27T17:00:00.000Z');
    expect(sun.end.toISOString()).toBe('2027-01-03T17:00:00.000Z');
    // 周一 00:00:00 +07 进入下一周
    const mon = getLeaderboardWeekPeriod(new Date('2027-01-03T17:00:00.000Z'));
    expect(mon.start.toISOString()).toBe('2027-01-03T17:00:00.000Z');
    expect(mon.end.toISOString()).toBe('2027-01-10T17:00:00.000Z');
    expect(LEADERBOARD_CACHE_TTL_MS).toBe(60_000);
  });

  it('默认关闭：flag 关时榜单与隐私接口 403 FEATURE_DISABLED；未登录 401；不写隐私/审计', async () => {
    for (const [method, url] of [
      ['GET', '/api/leaderboard?scope=friends'],
      ['GET', '/api/leaderboard?scope=team'],
      ['GET', '/api/me/privacy'],
      ['PATCH', '/api/me/privacy'],
    ] as const) {
      const unauth = await call(method, url, undefined, method === 'PATCH' ? { leaderboardOptIn: true } : undefined);
      expect(unauth.statusCode, `${method} ${url} unauth`).toBe(401);
      assertErrorShape(unauth.json(), 'UNAUTHORIZED');
      const disabled = await call(method, url, alice.token, method === 'PATCH' ? { leaderboardOptIn: true } : undefined);
      expect(disabled.statusCode, `${method} ${url} disabled`).toBe(403);
      assertErrorShape(disabled.json(), 'FEATURE_DISABLED');
    }
    expect(await ctx.bundle.db.select().from(userPrivacySettings)).toEqual([]);
    expect(
      (await ctx.bundle.db.select().from(auditLogs)).filter((row) => row.action === 'privacy_updated'),
    ).toEqual([]);
  });

  it('开启后：隐私默认 false；PATCH 严格校验（多余字段/非法类型 400 PRIVACY_UPDATE_INVALID）；写 privacy_updated 审计（无敏感信息）', async () => {
    await setLeaderboardFlag(true);

    const initial = await call('GET', '/api/me/privacy', alice.token);
    expect(initial.statusCode, initial.body).toBe(200);
    expect(initial.headers['cache-control']).toBe('no-store');
    expect(initial.json()).toEqual({ leaderboardOptIn: false } satisfies PrivacySettingsResponse);
    expectNoSensitiveFields(initial.json());

    for (const payload of [
      {},
      { leaderboardOptIn: true, extra: 1 },
      { leaderboardOptIn: 'true' },
      { leaderboardOptIn: 1 },
      { leaderboardOptIn: null },
      { optIn: true },
    ]) {
      const bad = await call('PATCH', '/api/me/privacy', alice.token, payload);
      expect(bad.statusCode, JSON.stringify(payload)).toBe(400);
      assertErrorShape(bad.json(), 'PRIVACY_UPDATE_INVALID');
    }
    const unauth = await call('PATCH', '/api/me/privacy', undefined, { leaderboardOptIn: true });
    expect(unauth.statusCode).toBe(401);
    expect(await ctx.bundle.db.select().from(userPrivacySettings)).toEqual([]);

    const updated = await call('PATCH', '/api/me/privacy', alice.token, { leaderboardOptIn: true });
    expect(updated.statusCode, updated.body).toBe(200);
    expect(updated.headers['cache-control']).toBe('no-store');
    expect(updated.json()).toEqual({ leaderboardOptIn: true });
    expect((await call('GET', '/api/me/privacy', alice.token)).json()).toEqual({ leaderboardOptIn: true });

    const audits = (await ctx.bundle.db.select().from(auditLogs)).filter((row) => row.action === 'privacy_updated');
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorType: 'user',
      actorId: alice.userId,
      action: 'privacy_updated',
      meta: { leaderboardOptIn: true },
    });
    const serialized = JSON.stringify(audits[0]);
    expect(serialized).not.toContain('u_al1530001');
    expect(serialized).not.toContain('1530001');
    expect(serialized).not.toMatch(FORBIDDEN_TEXT);

    await setOptIn(alice.token, alice.userId, false);
    expect((await call('GET', '/api/me/privacy', alice.token)).json()).toEqual({ leaderboardOptIn: false });
    expect(
      (await ctx.bundle.db.select().from(auditLogs)).filter((row) => row.action === 'privacy_updated'),
    ).toHaveLength(2);
  });

  it('未知/缺失 scope 400 LEADERBOARD_SCOPE_INVALID；未登录 401；未 opt-in 时本人始终可见自己', async () => {
    await setLeaderboardFlag(true);
    expect((await call('GET', '/api/leaderboard?scope=friends')).statusCode).toBe(401);
    for (const qs of ['', '?scope=global', '?scope=', '?scope=friends&extra=1', '?scope=friends&scope=team']) {
      const res = await call('GET', `/api/leaderboard${qs}`, alice.token);
      expect(res.statusCode, qs).toBe(400);
      assertErrorShape(res.json(), 'LEADERBOARD_SCOPE_INVALID');
    }

    // alice 当前未 opt-in：好友榜/团队榜仅见自己，me.optIn=false，不发任何奖励
    const ledgerBefore = await ctx.bundle.db.select().from(pointLedger);
    const friends = await getLeaderboardHttp(alice.token, 'friends');
    expect(friends.statusCode, friends.body).toBe(200);
    expect(friends.headers['cache-control']).toBe('no-store');
    const body = friends.json() as LeaderboardResponse;
    expect(body.scope).toBe('friends');
    expect(body.timezone).toBe('Asia/Phnom_Penh');
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      rank: 1,
      userId: alice.userId,
      displayName: `User1530001`,
      score: 30,
      isMe: true,
    });
    expect(body.me).toEqual({ rank: 1, score: 30, optIn: false });
    expect(body.total).toBe(1);
    expectNoSensitiveFields(body, ['u_al1530001']);

    const team = await getLeaderboardHttp(alice.token, 'team');
    expect(team.statusCode, team.body).toBe(200);
    expect((team.json() as LeaderboardResponse).items).toEqual([
      { rank: 1, userId: alice.userId, displayName: 'User1530001', score: 30, isMe: true },
    ]);
    expect((team.json() as LeaderboardResponse).me).toEqual({ rank: 1, score: 30, optIn: false });
    const ledgerAfter = await ctx.bundle.db.select().from(pointLedger);
    expect(ledgerAfter.length).toBe(ledgerBefore.length);
  });

  it('好友榜：仅好友+我、仅 opt-in 可见、admin_adjust 不计、边界与并列规则确定，并与独立 SQL 对账误差 0', async () => {
    await setLeaderboardFlag(true);
    await setOptIn(alice.token, alice.userId, true);
    await setOptIn(bob.token, bob.userId, true);
    await setOptIn(dave.token, dave.userId, true);
    await setOptIn(erin.token, erin.userId, true);
    await setOptIn(frank.token, frank.userId, true);
    await setOptIn(gina.token, gina.userId, true);
    await setOptIn(henry.token, henry.userId, true);
    await setOptIn(iris.token, iris.userId, true);
    await setOptIn(jack.token, jack.userId, true);
    await setOptIn(kate.token, kate.userId, true);
    // carol 保持默认未 opt-in

    const res = await getLeaderboardHttp(alice.token, 'friends');
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as LeaderboardResponse;

    // 周期与当前周一致（Asia/Phnom_Penh 周一 00:00）
    const currentPeriod = getLeaderboardWeekPeriod(new Date());
    expect(body.periodStart).toBe(currentPeriod.start.toISOString());
    expect(body.periodEnd).toBe(currentPeriod.end.toISOString());

    const nameOf = new Map([
      [jack.userId, 'User1530010'],
      [kate.userId, 'User1530011'],
    ]);
    const [jackId, kateId] = [jack.userId, kate.userId].sort();
    expect(body.items.map((item) => [item.rank, item.userId, item.displayName, item.score, item.isMe])).toEqual([
      [1, bob.userId, 'BobNick', 50, false],
      [2, alice.userId, 'User1530001', 30, true],
      [3, henry.userId, 'User1530008', 20, false],
      [4, iris.userId, 'User1530009', 20, false],
      [5, jackId, nameOf.get(jackId), 10, false],
      [6, kateId, nameOf.get(kateId), 10, false],
      [7, gina.userId, '玩家', 0, false],
    ]);
    expect(body.me).toEqual({ rank: 2, score: 30, optIn: true });
    expect(body.total).toBe(7);

    // 未 opt-in 的 carol、非好友 dave / 队友 erin / 范围外 frank 均不得出现
    const ids = body.items.map((item) => item.userId);
    expect(ids).not.toContain(carol.userId);
    expect(ids).not.toContain(dave.userId);
    expect(ids).not.toContain(erin.userId);
    expect(ids).not.toContain(frank.userId);
    // 零敏感字段：不含 telegramId / username / 昵称原始字段
    expectNoSensitiveFields(body, ['u_al1530001', 'u_bo1530002', 'u_ca1530003', 'u_da1530004', 'u_er1530005']);
    expect(JSON.stringify(body)).not.toContain('u_bo1530002');

    // 与独立原始 SQL 对账（独立写出的聚合口径；误差 0）
    const visibleIds = [
      alice.userId,
      bob.userId,
      gina.userId,
      henry.userId,
      iris.userId,
      jack.userId,
      kate.userId,
    ];
    const sqlRows = await queryRows<{ user_id: string; score: number }>(
      ctx.bundle.db,
      sql`SELECT user_id, SUM(delta)::int AS score
          FROM point_ledger
          WHERE currency = 'XP' AND delta > 0 AND reason <> 'admin_adjust'
            AND created_at >= ${body.periodStart}::timestamptz AND created_at < ${body.periodEnd}::timestamptz
            AND user_id IN (${sql.join(visibleIds.map((id) => sql`${id}::uuid`), sql`, `)})
          GROUP BY user_id`,
    );
    const sqlScore = new Map(sqlRows.map((row) => [row.user_id, Number(row.score)]));
    for (const item of body.items) {
      expect(item.score, `score of ${item.displayName}`).toBe(sqlScore.get(item.userId) ?? 0);
    }
    expect(sqlScore.get(alice.userId)).toBe(30); // admin_adjust 500 与上周 70 均未计入
    expect(sqlScore.get(bob.userId)).toBe(50);
    expect(sqlScore.get(henry.userId)).toBe(20); // 边界 period.start / end-1ms 计入

    // 原始 SQL 直接统计 admin_adjust / 越界条目确认被排除
    const [adjustRow] = await queryRows<{ n: number }>(
      ctx.bundle.db,
      sql`SELECT count(*)::int AS n FROM point_ledger WHERE user_id = ${alice.userId} AND reason = 'admin_adjust'`,
    );
    expect(adjustRow?.n).toBe(1);
  });

  it('团队榜：同队成员+我；无团队时仅自己；他人不可见未 opt-in 用户；carol 见自己但他人不可见', async () => {
    await setLeaderboardFlag(true);
    const aliceTeam = await getLeaderboardHttp(alice.token, 'team');
    expect(aliceTeam.statusCode, aliceTeam.body).toBe(200);
    const teamBody = aliceTeam.json() as LeaderboardResponse;
    expect(teamBody.scope).toBe('team');
    expect(teamBody.items).toEqual([
      { rank: 1, userId: erin.userId, displayName: 'User1530005', score: 50, isMe: false },
      { rank: 2, userId: alice.userId, displayName: 'User1530001', score: 30, isMe: true },
    ]);
    expect(teamBody.me).toEqual({ rank: 2, score: 30, optIn: true });
    expect(teamBody.total).toBe(2);
    expectNoSensitiveFields(teamBody, ['u_er1530005', 'u_al1530001']);

    // 无团队（bob）：仅自己，结构完整
    const bobTeam = await getLeaderboardHttp(bob.token, 'team');
    expect(bobTeam.statusCode).toBe(200);
    const bobTeamBody = bobTeam.json() as LeaderboardResponse;
    expect(bobTeamBody.items).toEqual([
      { rank: 1, userId: bob.userId, displayName: 'BobNick', score: 50, isMe: true },
    ]);
    expect(bobTeamBody.me).toEqual({ rank: 1, score: 50, optIn: true });
    expect(bobTeamBody.total).toBe(1);

    // frank 只看到自己队伍（team2）中的自己
    const frankTeam = (await getLeaderboardHttp(frank.token, 'team')).json() as LeaderboardResponse;
    expect(frankTeam.items).toEqual([
      { rank: 1, userId: frank.userId, displayName: 'User1530006', score: 80, isMe: true },
    ]);

    // carol 未 opt-in：本人始终可见自己（含分数），好友榜仅自己 + 已 opt-in 的 dave
    const carolFriends = await getLeaderboardHttp(carol.token, 'friends');
    expect(carolFriends.statusCode, carolFriends.body).toBe(200);
    const carolBody = carolFriends.json() as LeaderboardResponse;
    expect(carolBody.items).toEqual([
      { rank: 1, userId: carol.userId, displayName: 'User1530003', score: 100, isMe: true },
      { rank: 2, userId: dave.userId, displayName: 'User1530004', score: 40, isMe: false },
    ]);
    expect(carolBody.me).toEqual({ rank: 1, score: 100, optIn: false });
    expect(carolBody.total).toBe(2);

    // 反向：bob 的好友榜（无好友）仅自己；carol 不出现在 alice 的榜单
    const bobFriends = (await getLeaderboardHttp(bob.token, 'friends')).json() as LeaderboardResponse;
    expect(bobFriends.items).toEqual([
      { rank: 1, userId: bob.userId, displayName: 'BobNick', score: 50, isMe: true },
    ]);
    expect(bobFriends.total).toBe(1);
    const aliceFriends = (await getLeaderboardHttp(alice.token, 'friends')).json() as LeaderboardResponse;
    expect(aliceFriends.items.map((item) => item.userId)).not.toContain(carol.userId);
  });

  it('隐私切换即时生效：opt-in 打开/关闭后，他人榜单立即包含/隐藏（缓存清空，无需等 60s）', async () => {
    await setLeaderboardFlag(true);
    // 先请求一次以填充缓存
    const before = (await getLeaderboardHttp(alice.token, 'friends')).json() as LeaderboardResponse;
    expect(before.items.map((i) => i.userId)).toContain(bob.userId);
    expect(before.items.map((i) => i.userId)).not.toContain(carol.userId);

    // bob 关闭展示 → alice 的好友榜立即不再包含 bob
    await setOptIn(bob.token, bob.userId, false);
    const afterOff = (await getLeaderboardHttp(alice.token, 'friends')).json() as LeaderboardResponse;
    expect(afterOff.items.map((i) => i.userId)).not.toContain(bob.userId);
    expect(afterOff.total).toBe(before.total - 1);
    // alice 的排名随可见集合前移（bob 隐藏后 alice 从第 2 升至第 1）
    expect(afterOff.me).toEqual({ rank: 1, score: 30, optIn: true });
    // bob 自己仍可见
    const bobSelf = (await getLeaderboardHttp(bob.token, 'friends')).json() as LeaderboardResponse;
    expect(bobSelf.items).toEqual([
      { rank: 1, userId: bob.userId, displayName: 'BobNick', score: 50, isMe: true },
    ]);
    expect(bobSelf.me).toEqual({ rank: 1, score: 50, optIn: false });

    // carol 开启展示 → alice 的好友榜立即包含 carol（100 分，第 1 名）
    await setOptIn(carol.token, carol.userId, true);
    const withCarol = (await getLeaderboardHttp(alice.token, 'friends')).json() as LeaderboardResponse;
    expect(withCarol.items[0]).toMatchObject({ rank: 1, userId: carol.userId, score: 100, isMe: false });
    expect(withCarol.me).toMatchObject({ rank: 2, score: 30, optIn: true });

    // 恢复原状
    await setOptIn(carol.token, carol.userId, false);
    await setOptIn(bob.token, bob.userId, true);
    const restored = (await getLeaderboardHttp(alice.token, 'friends')).json() as LeaderboardResponse;
    expect(restored.me).toEqual({ rank: 2, score: 30, optIn: true });
    expect(restored.items.map((i) => i.userId)).toContain(bob.userId);
    expect(restored.items.map((i) => i.userId)).not.toContain(carol.userId);
  });

  it('Top50 截断 + 50 名外给我 me.rank；total 为可见真实人数', async () => {
    await setLeaderboardFlag(true);
    clearLeaderboardCache();
    // 批量插入 52 个已 opt-in 的 alice 好友，每人 100 XP（高于既有全部）
    await ctx.bundle.db.execute(sql`
      INSERT INTO users (telegram_id, username, first_name, invite_code)
      SELECT 1600000 + g, 'bulk' || g, 'Bulk' || g, 'BULK' || lpad(g::text, 4, '0')
      FROM generate_series(1, 52) AS g
    `);
    await ctx.bundle.db.execute(sql`
      INSERT INTO invite_bindings (invitee_id, inviter_id, invite_code)
      SELECT id, ${alice.userId}::uuid, 'BULK0001' FROM users WHERE username LIKE 'bulk%'
    `);
    await ctx.bundle.db.execute(sql`
      INSERT INTO user_privacy_settings (user_id, leaderboard_opt_in)
      SELECT id, true FROM users WHERE username LIKE 'bulk%'
    `);
    await ctx.bundle.db.execute(sql`
      INSERT INTO point_ledger (user_id, currency, delta, reason, idempotency_key, created_at)
      SELECT id, 'XP', 100, 'game_complete', 'bulk:' || id, ${period.start.toISOString()}::timestamptz
      FROM users WHERE username LIKE 'bulk%'
    `);

    const res = await getLeaderboardHttp(alice.token, 'friends');
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as LeaderboardResponse;
    expect(body.items).toHaveLength(50);
    expect(body.items.every((item) => item.isMe === false)).toBe(true);
    expect(body.items.every((item) => item.score === 100)).toBe(true);
    expect(body.items.map((item) => item.rank)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    // 可见人数 = 原 7 人 + 52 人 = 59；alice 在 52 个 100 分 + bob 50 之后 → 第 54 名
    expect(body.total).toBe(59);
    expect(body.me).toEqual({ rank: 54, score: 30, optIn: true });
    expectNoSensitiveFields(body, ['bulk1', 'u_al1530001']);
    // 排序稳定：同分按 userId 升序
    const ids = body.items.map((item) => item.userId);
    expect(ids).toEqual([...ids].sort());
  });

  it('60s 进程内短缓存：同一用户同 scope 命中缓存；清空缓存后反映新入账', async () => {
    await setLeaderboardFlag(true);
    // 新好友 liam：opt-in 且本周 200 XP（进入 Top50）
    await ctx.bundle.db
      .insert(inviteBindings)
      .values({ inviteeId: liam.userId, inviterId: alice.userId, inviteCode: alice.inviteCode });
    await setOptIn(liam.token, liam.userId, true);
    await addLedger(liam.userId, 200, new Date(), { reason: 'task_reward' });
    clearLeaderboardCache();
    const first = (await getLeaderboardHttp(alice.token, 'friends')).json() as LeaderboardResponse;
    expect(first.items[0]).toMatchObject({ rank: 1, userId: liam.userId, score: 200, isMe: false });

    // 直接在库内追加入账（不经过隐私更新，不触发缓存清空）
    await addLedger(liam.userId, 7, new Date(), { reason: 'task_reward' });
    const cached = (await getLeaderboardHttp(alice.token, 'friends')).json() as LeaderboardResponse;
    expect(cached.items[0]).toMatchObject({ rank: 1, userId: liam.userId, score: 200 }); // 命中 60s 缓存

    // 清空缓存（等价 60s TTL 到期）后反映真实新分数 207
    clearLeaderboardCache();
    const fresh = (await getLeaderboardHttp(alice.token, 'friends')).json() as LeaderboardResponse;
    expect(fresh.items[0]).toMatchObject({ rank: 1, userId: liam.userId, score: 207 });
    expect(fresh.me.score).toBe(30);
  });

  it('再次关闭 flag：榜单与隐私恢复 403 FEATURE_DISABLED', async () => {
    await setLeaderboardFlag(false);
    const res = await getLeaderboardHttp(alice.token, 'friends');
    expect(res.statusCode).toBe(403);
    assertErrorShape(res.json(), 'FEATURE_DISABLED');
    const privacy = await call('GET', '/api/me/privacy', alice.token);
    expect(privacy.statusCode).toBe(403);
    assertErrorShape(privacy.json(), 'FEATURE_DISABLED');
  });
});
