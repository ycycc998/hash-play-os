import { createHash, createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { admins, auditLogs, gameRounds, gameRuleVersions, userGameState } from '@hash-play/database';
import { ruleDefinition } from '@hash-play/game-engine';
import { authHeader, createTestApp, loginTelegram, makeInitData, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME, type AuthedUser, type TestContext } from './helpers';

describe('M2 游戏 API（真实 PGlite）', () => {
  let ctx: TestContext, alice: AuthedUser, bob: AuthedUser;
  let adminToken: string, viewerToken: string, roundId: string;
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: Record<string, unknown>) => ctx.bundle.app.inject({ method, url, headers: token ? authHeader(token) : {}, ...(payload === undefined ? {} : { payload }) });
  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await loginTelegram(ctx, { id: 700001 }); bob = await loginTelegram(ctx, { id: 700002 });
    const res = await call('POST', '/api/admin/login', undefined, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD });
    adminToken = res.json().token;
    const [admin] = await ctx.bundle.db.select().from(admins);
    await ctx.bundle.db.insert(admins).values({ username: 'gameviewer', passwordHash: admin.passwordHash, role: 'viewer' });
    viewerToken = (await call('POST', '/api/admin/login', undefined, { username: 'gameviewer', password: TEST_ADMIN_PASSWORD })).json().token;
  });
  afterAll(async () => { await ctx.close(); });

  it('三款真实模块、规则/选项/名称 key 与启用状态', async () => {
    const res = await call('GET', '/api/games', alice.token);
    expect(res.statusCode).toBe(200);
    expect(res.json().items.slice(0, 3).map((m: { code: string }) => m.code)).toEqual(['parity', 'high-low', 'lucky-number']);
    expect(res.json().items.slice(3).map((m: { code: string; enabled: boolean }) => ({ code: m.code, enabled: m.enabled }))).toEqual([
      { code: 'hash-color', enabled: false }, { code: 'lucky-wheel', enabled: false }, { code: 'hash-flip', enabled: false }, { code: 'hash-racing', enabled: false },
    ]);
    expect(res.json().items[0]).toMatchObject({ enabled: true, rulesVersion: 1, nameKey: 'games.parity.name', rules: ruleDefinition('parity') });
  });
  it('先取承诺；未取承诺 play 被拒；承诺重复读取不轮换且不泄露 seed', async () => {
    const missing = await call('POST', '/api/games/parity/play', alice.token, { option: 'even' });
    expect(missing.statusCode).toBe(409); expect(missing.json().code).toBe('COMMITMENT_REQUIRED');
    const a = await call('GET', '/api/games/commitment', alice.token);
    expect(a.json().serverSeedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(a.json()).not.toHaveProperty('serverSeed'); expect(a.json().previousRound).toBeNull();
    expect(a.headers['cache-control']).toBe('no-store');
    expect((await call('GET', '/api/games/commitment', alice.token)).json()).toEqual(a.json());
  });
  it('play 消费已公开承诺并揭示；独立 crypto 复算，轮换下一承诺', async () => {
    const pending = (await call('GET', '/api/games/commitment', alice.token)).json();
    const res = await call('POST', '/api/games/parity/play', alice.token, { option: 'even', clientSeed: '客户端:42', idempotencyKey: 'first', commitmentHash: pending.serverSeedHash });
    expect(res.statusCode).toBe(200);
    const { round, nextCommitment } = res.json(); roundId = round.id;
    expect(round.serverSeedHash).toBe(pending.serverSeedHash);
    expect(createHash('sha256').update(round.serverSeed).digest('hex')).toBe(pending.serverSeedHash);
    const roll = parseInt(createHmac('sha256', round.serverSeed).update(`${round.clientSeed}:${round.nonce}`).digest('hex').slice(0, 8), 16) % 10000;
    expect(round.roll).toBe(roll); expect(round.hit).toBe(roll % 2 === 0); expect(round.nonce).toBe(0);
    expect(nextCommitment.serverSeedHash).not.toBe(pending.serverSeedHash);
    const current = (await call('GET', '/api/games/commitment', alice.token)).json();
    expect(current.previousRound).toEqual(round); expect(current.serverSeedHash).toBe(nextCommitment.serverSeedHash);
    const verify = await call('GET', `/api/games/rounds/${round.id}/verify`, alice.token);
    expect(verify.statusCode).toBe(200); expect(verify.json()).toMatchObject({ valid: true, hashMatches: true, rollMatches: true, resultMatches: true, computedRoll: roll });
  });
  it('幂等重试同一轮且不增加 nonce；同 key 不同请求拒绝', async () => {
    const res = await call('POST', '/api/games/parity/play', alice.token, { option: 'even', clientSeed: '客户端:42', idempotencyKey: 'first' });
    expect(res.statusCode).toBe(200); expect(res.json().round.id).toBe(roundId);
    const [state] = await ctx.bundle.db.select().from(userGameState).where(eq(userGameState.userId, alice.userId));
    expect(state.nonce).toBe(1);
    for (const body of [{ option: 'odd', idempotencyKey: 'first' }, { option: 'even', clientSeed: 'other', idempotencyKey: 'first' }]) {
      const bad = await call('POST', '/api/games/parity/play', alice.token, body);
      expect(bad.statusCode).toBe(409); expect(bad.json().code).toBe('IDEMPOTENCY_CONFLICT');
    }
  });
  it('并发同 key 仅一轮；跨游戏共用承诺，nonce 各自计数', async () => {
    const responses = await Promise.all(Array.from({ length: 4 }, () => call('POST', '/api/games/high-low/play', alice.token, { option: 'high', idempotencyKey: 'parallel' })));
    for (const res of responses) expect(res.statusCode, res.body).toBe(200);
    expect(new Set(responses.map(r => r.json().round.id)).size).toBe(1);
    expect(responses[0].json().round.nonce).toBe(0);
    const lucky = await call('POST', '/api/games/lucky-number/play', alice.token, { option: '9' });
    expect(lucky.statusCode).toBe(200); expect(lucky.json().round.clientSeed).toBe(alice.userId);
    const next = await call('POST', '/api/games/parity/play', alice.token, { option: 'odd' });
    expect(next.json().round.nonce).toBe(1); expect(next.json().round.clientSeed).toBe('客户端:42');
  });
  it('非法 option / code / body / 分页 400，过期承诺 409；失败不消费承诺', async () => {
    const pending = (await call('GET', '/api/games/commitment', alice.token)).json();
    for (const [code, body] of [['parity', { option: 'low' }], ['lucky-number', { option: '10' }], ['unknown', { option: 'even' }], ['parity', { option: 'even', roll: 0 }], ['parity', { option: 'even', clientSeed: '' }]] as const) {
      const bad = await call('POST', `/api/games/${code}/play`, alice.token, body);
      expect(bad.statusCode).toBe(400); expect(bad.json().code).toBe('VALIDATION_ERROR');
    }
    const stale = await call('POST', '/api/games/parity/play', alice.token, { option: 'even', commitmentHash: '0'.repeat(64) });
    expect(stale.statusCode).toBe(409); expect(stale.json().code).toBe('COMMITMENT_MISMATCH');
    expect((await call('GET', '/api/games/commitment', alice.token)).json()).toEqual(pending);
    for (const qs of ['page=0', 'pageSize=101', 'game=unknown']) expect((await call('GET', `/api/games/history?${qs}`, alice.token)).statusCode).toBe(400);
  });
  it('用户/管理员 token 隔离；所有用户端接口未登录 401；别人的 round 404', async () => {
    for (const url of ['/api/games', '/api/games/commitment', '/api/games/history', `/api/games/rounds/${roundId}/verify`]) {
      expect((await call('GET', url)).statusCode).toBe(401);
      expect((await call('GET', url, adminToken)).statusCode).toBe(401);
    }
    expect((await call('POST', '/api/games/parity/play', undefined, { option: 'even' })).statusCode).toBe(401);
    expect((await call('GET', `/api/games/rounds/${roundId}/verify`, bob.token)).statusCode).toBe(404);
    expect((await call('GET', '/api/admin/games', alice.token)).statusCode).toBe(401);
  });
  it('历史分页和过滤只返回自己的记录；后台分页真实统计', async () => {
    const res = await call('GET', '/api/games/history?page=2&pageSize=1', alice.token);
    expect(res.statusCode).toBe(200); expect(res.json()).toMatchObject({ total: 4, page: 2, pageSize: 1 }); expect(res.json().items).toHaveLength(1);
    expect((await call('GET', '/api/games/history?game=parity', alice.token)).json().total).toBe(2);
    expect((await call('GET', '/api/games/history', bob.token)).json().total).toBe(0);
    const admin = await call('GET', '/api/admin/games/rounds?pageSize=2', adminToken);
    expect(admin.json().total).toBe(4); expect(admin.json().items).toHaveLength(2); expect(admin.json().items[0].userId).toBe(alice.userId);
    const stats = (await call('GET', '/api/admin/games', viewerToken)).json();
    expect(stats.items[0].rounds).toBe(2); expect(stats.items[0].hits).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(stats)).not.toContain('serverSeed');
  });
  it('管理员禁用/启用反映大厅，禁用 403；幂等重试仍返回旧轮；viewer 禁止写', async () => {
    expect((await call('PATCH', '/api/admin/games/parity', viewerToken, { enabled: false })).statusCode).toBe(403);
    const denied = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.game.write_denied'));
    expect(denied).toHaveLength(1);
    expect(denied[0].meta).toMatchObject({ method: 'PATCH', role: 'viewer' });
    expect((await call('PATCH', '/api/admin/games/parity', adminToken, { enabled: false })).statusCode).toBe(200);
    expect((await call('GET', '/api/games', alice.token)).json().items[0].enabled).toBe(false);
    const res = await call('POST', '/api/games/parity/play', alice.token, { option: 'odd' });
    expect(res.statusCode).toBe(403); expect(res.json().code).toBe('GAME_DISABLED');
    expect((await call('POST', '/api/games/parity/play', alice.token, { option: 'even', idempotencyKey: 'first' })).json().round.id).toBe(roundId);
    expect((await call('PATCH', '/api/admin/games/parity', adminToken, { enabled: true })).statusCode).toBe(200);
  });
  it('规则只追加未启用版本；拒绝自定义算法/选项；viewer 403；旧轮仍使用 v1', async () => {
    const body = { version: 2, rules: ruleDefinition('parity') };
    expect((await call('POST', '/api/admin/games/parity/rule-version', viewerToken, body)).statusCode).toBe(403);
    const created = await call('POST', '/api/admin/games/parity/rule-version', adminToken, body);
    expect(created.statusCode).toBe(201); expect(created.json().active).toBe(false);
    expect((await call('POST', '/api/admin/games/parity/rule-version', adminToken, body)).statusCode).toBe(409);
    expect((await call('POST', '/api/admin/games/parity/rule-version', adminToken, { version: 3, rules: { ...body.rules, derivation: 'custom' } })).statusCode).toBe(400);
    expect((await call('GET', '/api/games', alice.token)).json().items[0].rulesVersion).toBe(1);
    expect((await call('GET', `/api/games/rounds/${roundId}/verify`, alice.token)).json().valid).toBe(true);
    await expect(ctx.bundle.db.update(gameRounds).set({ roll: 42 }).where(eq(gameRounds.id, roundId))).rejects.toThrow();
    await expect(ctx.bundle.db.delete(gameRuleVersions).where(eq(gameRuleVersions.version, 2))).rejects.toThrow();
  });
  it('管理端不接受单次结果/概率/种子写入，无结果控制接口', async () => {
    for (const body of [{ enabled: true, roll: 1 }, { enabled: true, hit: true }, { enabled: true, serverSeed: 'x' }, { enabled: true, userId: alice.userId }]) {
      expect((await call('PATCH', '/api/admin/games/parity', adminToken, body)).statusCode).toBe(400);
    }
    for (const url of [`/api/admin/games/rounds/${roundId}`, '/api/admin/games/parity/result']) expect((await call('PATCH', url, adminToken, { roll: 1 })).statusCode).toBe(404);
  });
  it('老用户从 startapp 的已签名 start_param 返回 rejected 提示字段', async () => {
    const inviter = await loginTelegram(ctx, { id: 700003 });
    await loginTelegram(ctx, { id: 700004 }, { ref: inviter.inviteCode });
    const res = await call('POST', '/api/auth/telegram', undefined, { initData: makeInitData({ id: 700004 }, { extra: { start_param: bob.inviteCode } }) });
    expect(res.statusCode).toBe(200); expect(res.json().inviteBinding).toEqual({ status: 'rejected', reason: 'INVITE_ALREADY_BOUND' });
    expect(res.json().user.invitedBy).toBe(inviter.userId);
  });
});

describe('游戏沿用全局限流', () => {
  it('超过阈值 429 + 统一错误 + Retry-After', async () => {
    const ctx = await createTestApp({ RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_MAX: '2' });
    try {
      for (let i = 0; i < 2; i++) expect((await ctx.bundle.app.inject({ url: '/api/games' })).statusCode).toBe(401);
      const res = await ctx.bundle.app.inject({ url: '/api/games' });
      expect(res.statusCode).toBe(429); expect(res.json()).toMatchObject({ code: 'RATE_LIMITED', requestId: expect.any(String) }); expect(res.headers['retry-after']).toBeDefined();
    } finally { await ctx.close(); }
  });
});
