import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admins,
  auditLogs,
  featureFlags,
  gameRounds,
  pointAccounts,
  pointLedger,
  teamChallengeClaims,
  teamMembers,
} from '@hash-play/database';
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

const FORBIDDEN_KEYS = ['bet', 'odds', 'payout', 'stake', 'wager', 'jackpot', 'deposit', 'withdraw', 'transfer', 'telegramid'];
function expectCleanPayload(body: unknown) {
  const keys = new Set(collectKeys(body).map((k) => k.toLowerCase()));
  for (const key of FORBIDDEN_KEYS) expect(keys.has(key), `unexpected key ${key}`).toBe(false);
}

describe('V1.0 M4-B15 团队挑战 API（v10.team_challenge）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let nextTelegramId = 1350000;
  let playCounter = 0;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `tm${id}`, first_name: `Tm${id}` };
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
      .where(eq(featureFlags.key, 'v10.team_challenge'));
  }

  const createTeam = (token: string, payload: object) => call('POST', '/api/teams', token, payload);
  const joinTeam = (token: string, code: string) => call('POST', `/api/teams/${code}/join`, token);
  const leaveTeam = (token: string, teamId: string) => call('POST', `/api/teams/${teamId}/leave`, token);
  const claim = (token: string, teamId: string, code: string) =>
    call('POST', `/api/teams/${teamId}/challenges/${code}/claim`, token);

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

  /** 通过真实游戏接口完成一次免费挑战（写入 game_rounds 事实表） */
  async function playOnce(user: AuthedUser): Promise<void> {
    const key = `team-round-${playCounter++}`;
    const commitment = await call('GET', '/api/games/commitment', user.token);
    expect(commitment.statusCode, commitment.body).toBe(200);
    const res = await call('POST', '/api/games/parity/play', user.token, { option: 'even', idempotencyKey: key });
    expect(res.statusCode, res.body).toBe(200);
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
      const username = `tm_${role}`;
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

  it('默认关闭：三个新 flag 默认 false，团队全部接口 403 FEATURE_DISABLED；跨身份 401', async () => {
    const features = await call('GET', '/api/admin/features', adminToken);
    expect(features.statusCode).toBe(200);
    for (const key of ['v10.team_challenge', 'v10.hash_stages', 'v10.explore_chest']) {
      expect(features.json().items.find((f: { key: string }) => f.key === key)).toMatchObject({
        enabled: false,
        requiresApproval: false,
      });
    }
    const alice = await loginTelegram(ctx, newUser());
    const fakeId = '00000000-0000-4000-8000-000000000000';
    for (const [method, url, token, payload] of [
      ['POST', '/api/teams', alice.token, { name: 'Squad' }],
      ['GET', '/api/teams/me', alice.token, undefined],
      ['POST', '/api/teams/ABCD1234/join', alice.token, undefined],
      ['POST', `/api/teams/${fakeId}/leave`, alice.token, undefined],
      ['POST', `/api/teams/${fakeId}/challenges/team_rounds_10/claim`, alice.token, undefined],
      ['GET', '/api/admin/team-challenges', adminToken, undefined],
      ['PATCH', '/api/admin/team-challenges/team_rounds_10', adminToken, { enabled: true }],
    ] as const) {
      const res = await call(method, url, token, payload as object | undefined);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(res.json(), 'FEATURE_DISABLED');
    }
    expect((await call('GET', '/api/teams/me')).statusCode).toBe(401);
    expect((await call('POST', '/api/teams', adminToken, { name: 'Squad' })).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/team-challenges', alice.token)).statusCode).toBe(401);
  });

  it('建队/入队/单队防套利/满员/离开与队长转移；队名敏感词与长度校验', async () => {
    await setFlag(true);
    const alice = await loginTelegram(ctx, newUser());
    const bob = await loginTelegram(ctx, newUser());
    const carol = await loginTelegram(ctx, newUser());
    const dave = await loginTelegram(ctx, newUser());

    for (const bad of [
      { name: '' },
      { name: '   ' },
      { name: 'x'.repeat(33) },
      { name: '在线博彩小队' },
      { name: 'bad\nname' },
      { name: 'Squad', bet: 10 },
      { name: 'Squad', maxMembers: 1 },
      { name: 'Squad', maxMembers: 11 },
    ]) {
      const res = await createTeam(alice.token, bad);
      expect(res.statusCode, JSON.stringify(bad)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }

    const created = await createTeam(alice.token, { name: '  Hash Squad  ', maxMembers: 2 });
    expect(created.statusCode, created.body).toBe(201);
    expectCleanPayload(created.json());
    const team = created.json().team;
    expect(team).toMatchObject({
      name: 'Hash Squad',
      ownerId: alice.userId,
      maxMembers: 2,
      memberCount: 1,
      status: 'active',
    });
    expect(team.code).toMatch(/^[A-Z0-9]{8}$/);
    expect(team.members).toHaveLength(1);
    expect(team.members[0]).toMatchObject({ userId: alice.userId, role: 'owner' });
    expect(team.challenges).toHaveLength(2);
    expect(team.challenges[0]).toMatchObject({
      code: 'team_rounds_10',
      progress: 0,
      target: 10,
      completed: false,
      rewardHp: 5,
      rewardXp: 10,
      claimed: false,
    });

    // 已在自己队伍中不能再建队
    const dupCreate = await createTeam(alice.token, { name: 'Second' });
    expect(dupCreate.statusCode).toBe(409);
    assertErrorShape(dupCreate.json(), 'TEAM_ALREADY_IN_TEAM');

    // bob 用小写 code 加入
    const joined = await joinTeam(bob.token, team.code.toLowerCase());
    expect(joined.statusCode, joined.body).toBe(200);
    expectCleanPayload(joined.json());
    expect(joined.json().team.memberCount).toBe(2);
    expect(joined.json().team.members.map((m: { userId: string }) => m.userId)).toEqual([alice.userId, bob.userId]);

    // 重复加入同一队 / 加入其他队
    const again = await joinTeam(bob.token, team.code);
    expect(again.statusCode).toBe(409);
    assertErrorShape(again.json(), 'TEAM_ALREADY_JOINED');

    const daveCreated = await createTeam(dave.token, { name: 'Dave Crew' });
    expect(daveCreated.statusCode, daveCreated.body).toBe(201);
    const daveTeam = daveCreated.json().team;
    const cross = await joinTeam(alice.token, daveTeam.code);
    expect(cross.statusCode).toBe(409);
    assertErrorShape(cross.json(), 'TEAM_ALREADY_IN_TEAM');

    // 数据库层单人单队兜底（绕过服务层也会被唯一索引拒绝）
    await expectDbError(
      ctx.bundle.db.insert(teamMembers).values({ teamId: daveTeam.id, userId: alice.userId }),
      /team_members_user_uq/,
    );

    // 满员
    const full = await joinTeam(carol.token, team.code);
    expect(full.statusCode).toBe(409);
    assertErrorShape(full.json(), 'TEAM_FULL');
    // 未知队伍
    const missing = await joinTeam(carol.token, 'ZZZZZZZZ');
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'TEAM_NOT_FOUND');

    // 队员视角：GET /api/teams/me 含成员显示名，不含 telegramId
    const bobMe = await call('GET', '/api/teams/me', bob.token);
    expect(bobMe.statusCode).toBe(200);
    expectCleanPayload(bobMe.json());
    expect(bobMe.json().team).toMatchObject({ id: team.id, code: team.code, memberCount: 2 });
    expect(bobMe.json().team.members[1]).toMatchObject({ userId: bob.userId, role: 'member' });

    // 队员离开后可加入其他队伍
    const left = await leaveTeam(bob.token, team.id);
    expect(left.statusCode, left.body).toBe(200);
    expect(left.json()).toEqual({ left: true, teamId: team.id, disbanded: false, newOwnerId: null });
    expect((await call('GET', '/api/teams/me', bob.token)).json().team).toBeNull();
    expect((await leaveTeam(bob.token, team.id)).statusCode).toBe(404);
    expect((await joinTeam(bob.token, daveTeam.code)).statusCode).toBe(200);

    // 队长离开：队内仍有成员 → 转让给最早加入的成员
    const daveLeft = await leaveTeam(dave.token, daveTeam.id);
    expect(daveLeft.statusCode, daveLeft.body).toBe(200);
    expect(daveLeft.json()).toEqual({ left: true, teamId: daveTeam.id, disbanded: false, newOwnerId: bob.userId });
    const bobAfter = await call('GET', '/api/teams/me', bob.token);
    expect(bobAfter.json().team).toMatchObject({ ownerId: bob.userId });
    expect(bobAfter.json().team.members[0]).toMatchObject({ userId: bob.userId, role: 'owner' });

    // 队长离开且无其他成员 → 队伍解散（不可再加入）
    const daveCode = daveTeam.code;
    await joinTeam(carol.token, daveCode);
    const bobLeft = await leaveTeam(bob.token, daveTeam.id);
    expect(bobLeft.json()).toMatchObject({ left: true, disbanded: false, newOwnerId: carol.userId });
    const carolLeft = await leaveTeam(carol.token, daveTeam.id);
    expect(carolLeft.json()).toEqual({ left: true, teamId: daveTeam.id, disbanded: true, newOwnerId: null });
    const joinDisbanded = await joinTeam(dave.token, daveCode);
    expect(joinDisbanded.statusCode).toBe(404);
    assertErrorShape(joinDisbanded.json(), 'TEAM_NOT_FOUND');
  });

  it('并发加入仅 1 人成功（行锁 + 满员校验）', async () => {
    const owner = await loginTelegram(ctx, newUser());
    const userA = await loginTelegram(ctx, newUser());
    const userB = await loginTelegram(ctx, newUser());
    const created = await createTeam(owner.token, { name: 'Race Team', maxMembers: 2 });
    expect(created.statusCode, created.body).toBe(201);
    const code = created.json().team.code;
    const results = await Promise.all([joinTeam(userA.token, code), joinTeam(userB.token, code)]);
    const ok = results.filter((res) => res.statusCode === 200);
    const full = results.filter((res) => res.statusCode === 409);
    expect(ok).toHaveLength(1);
    expect(full).toHaveLength(1);
    assertErrorShape(full[0]!.json(), 'TEAM_FULL');
    const winnerId = ok[0]!.json().team.members.find((m: { role: string }) => m.role === 'member').userId;
    expect([userA.userId, userB.userId]).toContain(winnerId);
  });

  it('进度按真实 game_rounds 聚合（入队前不计）；达标领取固定 HP/XP 幂等并写账本', async () => {
    const owner = await loginTelegram(ctx, newUser());
    const member = await loginTelegram(ctx, newUser());
    const second = await loginTelegram(ctx, newUser());
    const outsider = await loginTelegram(ctx, newUser());

    // member 入队前的历史轮次不计入新队伍进度
    for (let i = 0; i < 2; i++) await playOnce(member);

    const created = await createTeam(owner.token, { name: 'Progress Crew' });
    expect(created.statusCode, created.body).toBe(201);
    const team = created.json().team;
    expect((await joinTeam(member.token, team.code)).statusCode).toBe(200);
    expect((await joinTeam(second.token, team.code)).statusCode).toBe(200);

    const initial = await call('GET', '/api/teams/me', owner.token);
    expect(initial.json().team.challenges[0]).toMatchObject({ progress: 0, completed: false });

    // owner 完成 9 次免费挑战 → 进度 9，未达标领取 400
    for (let i = 0; i < 9; i++) await playOnce(owner);
    let view = await call('GET', '/api/teams/me', member.token);
    expect(view.json().team.challenges[0]).toMatchObject({ progress: 9, target: 10, completed: false });
    const early = await claim(owner.token, team.id, 'team_rounds_10');
    expect(early.statusCode).toBe(400);
    assertErrorShape(early.json(), 'TASK_NOT_COMPLETED');

    // member 入队后再完成 1 次 → 进度 10 达标
    await playOnce(member);
    view = await call('GET', '/api/teams/me', owner.token);
    expect(view.json().team.challenges[0]).toMatchObject({ progress: 10, completed: true });
    expect(view.json().team.challenges[1]).toMatchObject({ code: 'team_rounds_30', progress: 10, completed: false });

    // 非队员不可领取
    const nonMember = await claim(outsider.token, team.id, 'team_rounds_10');
    expect(nonMember.statusCode).toBe(404);
    assertErrorShape(nonMember.json(), 'TEAM_NOT_FOUND');

    // owner 领取：固定 +5 HP / +10 XP，写幂等账本
    const claimed = await claim(owner.token, team.id, 'team_rounds_10');
    expect(claimed.statusCode, claimed.body).toBe(200);
    expectCleanPayload(claimed.json());
    expect(claimed.json().granted).toEqual({ hp: 5, xp: 10 });
    expect(claimed.json().team.challenges[0]).toMatchObject({ claimed: true, completed: true });
    expect(typeof claimed.json().team.challenges[0].completedAt).toBe('string');
    expect(claimed.json().points.hp).toBeGreaterThanOrEqual(5);

    const ledger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, owner.userId));
    const teamRows = ledger.filter((row) => row.reason === 'team_challenge_reward');
    expect(teamRows).toHaveLength(2);
    const hpRow = teamRows.find((row) => row.currency === 'HP')!;
    const xpRow = teamRows.find((row) => row.currency === 'XP')!;
    expect(hpRow).toMatchObject({
      delta: 5,
      refType: 'team_challenge',
      refId: team.id,
      idempotencyKey: `team:${team.id}:team_rounds_10:${owner.userId}:HP`,
    });
    expect(xpRow).toMatchObject({
      delta: 10,
      refType: 'team_challenge',
      refId: team.id,
      idempotencyKey: `team:${team.id}:team_rounds_10:${owner.userId}:XP`,
    });

    // 重复领取 409 且不重复发账本
    const repeat = await claim(owner.token, team.id, 'team_rounds_10');
    expect(repeat.statusCode).toBe(409);
    assertErrorShape(repeat.json(), 'TASK_ALREADY_CLAIMED');
    const ledgerAfter = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, owner.userId));
    expect(ledgerAfter.filter((row) => row.reason === 'team_challenge_reward')).toHaveLength(2);

    // 其他成员也可各领取一次；每人仅一次
    const secondClaim = await claim(second.token, team.id, 'team_rounds_10');
    expect(secondClaim.statusCode, secondClaim.body).toBe(200);
    expect(secondClaim.json().granted).toEqual({ hp: 5, xp: 10 });
    const [secondClaimRow] = await ctx.bundle.db
      .select()
      .from(teamChallengeClaims)
      .where(eq(teamChallengeClaims.userId, second.userId));
    expect(secondClaimRow).toMatchObject({ challengeCode: 'team_rounds_10', grantedHp: 5, grantedXp: 10 });

    // 挑战被停用后领取 403 TASK_DISABLED
    expect((await call('PATCH', '/api/admin/team-challenges/team_rounds_10', operatorToken, { enabled: false })).statusCode).toBe(200);
    const disabled = await claim(member.token, team.id, 'team_rounds_10');
    expect(disabled.statusCode).toBe(403);
    assertErrorShape(disabled.json(), 'TASK_DISABLED');
    await call('PATCH', '/api/admin/team-challenges/team_rounds_10', operatorToken, { enabled: true });

    // 未知挑战 404 TASK_NOT_FOUND
    const unknown = await claim(owner.token, team.id, 'missing_challenge');
    expect(unknown.statusCode).toBe(404);
    assertErrorShape(unknown.json(), 'TASK_NOT_FOUND');

    // 真实事实聚合：game_rounds 中该队伍成员的入队后轮次应可独立核对
    const ownerRounds = await ctx.bundle.db.select().from(gameRounds).where(eq(gameRounds.userId, owner.userId));
    expect(ownerRounds).toHaveLength(9);
    const [account] = await ctx.bundle.db.select().from(pointAccounts).where(eq(pointAccounts.userId, owner.userId));
    expect(account).toBeTruthy();
  });

  it('管理端：GET/PATCH 配置写审计；viewer 403 并审计；严格校验', async () => {
    const adminList = await call('GET', '/api/admin/team-challenges', operatorToken);
    expect(adminList.statusCode).toBe(200);
    const item = adminList.json().items.find((c: { code: string }) => c.code === 'team_rounds_10');
    expect(item).toMatchObject({ target: 10, rewardHp: 5, rewardXp: 10, periodKey: 'lifetime' });
    expect(item.claimedCount).toBeGreaterThanOrEqual(2);

    const updated = await call('PATCH', '/api/admin/team-challenges/team_rounds_10', operatorToken, { enabled: false });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().challenge.enabled).toBe(false);
    const audit = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.team_challenge.updated'));
    expect(audit.some((row) => row.targetId === 'team_rounds_10')).toBe(true);
    const meta = audit.find((row) => row.targetId === 'team_rounds_10')!.meta as Record<string, unknown>;
    expect(meta).toMatchObject({ before: { enabled: true }, after: { enabled: false } });

    const denied = await call('PATCH', '/api/admin/team-challenges/team_rounds_10', viewerToken, { enabled: true });
    expect(denied.statusCode).toBe(403);
    assertErrorShape(denied.json(), 'ADMIN_FORBIDDEN');
    const deniedLogs = await ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'admin.team_challenge.write_denied'));
    expect(deniedLogs.some((row) => row.targetId === 'team_rounds_10')).toBe(true);

    const missing = await call('PATCH', '/api/admin/team-challenges/missing_code', operatorToken, { enabled: true });
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'TASK_NOT_FOUND');

    for (const body of [{ enabled: 'true' }, {}, { enabled: true, rewardHp: 999 }, { enabled: true, price: 1 }]) {
      const res = await call('PATCH', '/api/admin/team-challenges/team_rounds_10', operatorToken, body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
    await call('PATCH', '/api/admin/team-challenges/team_rounds_10', operatorToken, { enabled: true });
  });
});
