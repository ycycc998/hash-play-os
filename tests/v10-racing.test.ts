import { createHash, createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admins,
  auditLogs,
  featureFlags,
  gameModules,
  gameRounds,
  pointAccounts,
  pointLedger,
  users,
} from '@hash-play/database';
import {
  RACING_STEPS,
  RACING_TRACKS,
  deriveRacingTrace,
  deriveRoll,
  evaluate,
  ruleDefinition,
} from '@hash-play/game-engine';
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

/** 独立 Node crypto 复算（不调用 game-engine 的 deriveRacingTrace）。 */
function independentTrace(serverSeed: string, clientSeed: string, nonce: number) {
  const roll = parseInt(createHmac('sha256', serverSeed).update(`${clientSeed}:${nonce}`).digest('hex').slice(0, 8), 16) % 10000;
  const tracks = ['track_1', 'track_2', 'track_3', 'track_4', 'track_5'];
  const winnerIndex = roll % tracks.length;
  const raw = tracks.map((track, trackIndex) => {
    const frames: number[] = [];
    let total = 0;
    for (let step = 0; step < 12; step++) {
      const digest = createHmac('sha256', serverSeed)
        .update(`${clientSeed}:${nonce}:racing:${step}:${trackIndex}`, 'utf8')
        .digest();
      total += digest[0]! % 10;
      frames.push(total);
    }
    if (trackIndex === winnerIndex) {
      total += 1000;
      frames[frames.length - 1] = total;
    }
    return { track, trackIndex, score: total, frames };
  });
  const ordered = [...raw].sort((a, b) => b.score - a.score || a.trackIndex - b.trackIndex);
  return {
    roll,
    winner: ordered[0]!.track,
    ranking: ordered.map((item) => item.track),
    tracks: ordered.map((item, idx) => ({
      track: item.track,
      rank: idx + 1,
      score: item.score,
      frames: item.frames,
    })),
  };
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

const FORBIDDEN_KEYS = ['bet', 'odds', 'payout', 'stake', 'wager', 'jackpot', 'pool', 'deposit', 'withdraw'];
function expectNoWageringFields(body: unknown) {
  const keys = new Set(collectKeys(body).map((k) => k.toLowerCase()));
  for (const key of FORBIDDEN_KEYS) expect(keys.has(key), `unexpected key ${key}`).toBe(false);
}

describe('V1.0 M4-B13 哈希赛车引擎（纯函数，可独立复算）', () => {
  it('同一组 (serverSeed, clientSeed, nonce) 确定性复算与独立 Node crypto 完全一致', () => {
    const samples = [
      { serverSeed: 'a'.repeat(64), clientSeed: 'client-a', nonce: 0 },
      { serverSeed: '0123456789abcdef'.repeat(4), clientSeed: '客户端:42', nonce: 7 },
      { serverSeed: createHash('sha256').update('seed').digest('hex'), clientSeed: 'x', nonce: 123 },
    ];
    for (const sample of samples) {
      const trace = deriveRacingTrace(sample.serverSeed, sample.clientSeed, sample.nonce);
      const expected = independentTrace(sample.serverSeed, sample.clientSeed, sample.nonce);
      expect(trace.trackCount).toBe(5);
      expect(trace.steps).toBe(RACING_STEPS);
      expect(trace.winner).toBe(expected.winner);
      expect(trace.ranking).toEqual(expected.ranking);
      expect(trace.tracks).toEqual(expected.tracks);
      expect(trace).toEqual(deriveRacingTrace(sample.serverSeed, sample.clientSeed, sample.nonce));
    }
  });

  it('冠军严格第一：名次按 score 降序、赛道序号升序稳定排序；帧长与单调性正确', () => {
    for (let nonce = 0; nonce < 50; nonce++) {
      const serverSeed = createHash('sha256').update(`racing-seed-${nonce}`).digest('hex');
      const trace = deriveRacingTrace(serverSeed, 'stable', nonce);
      const roll = deriveRoll(serverSeed, 'stable', nonce);
      expect(trace.winner).toBe(RACING_TRACKS[roll % 5]);
      expect(trace.ranking).toHaveLength(5);
      expect(new Set(trace.ranking).size).toBe(5);
      expect(trace.tracks.map((t) => t.rank)).toEqual([1, 2, 3, 4, 5]);
      expect(trace.tracks.map((t) => t.track)).toEqual(trace.ranking);
      for (let i = 1; i < trace.tracks.length; i++) {
        const prev = trace.tracks[i - 1]!;
        const cur = trace.tracks[i]!;
        expect(prev.score > cur.score || (prev.score === cur.score && RACING_TRACKS.indexOf(prev.track) < RACING_TRACKS.indexOf(cur.track))).toBe(true);
      }
      expect(trace.tracks[0]!.score).toBeGreaterThan(trace.tracks[1]!.score);
      for (const track of trace.tracks) {
        expect(track.frames).toHaveLength(RACING_STEPS);
        expect(track.frames.at(-1)).toBe(track.score);
        for (let i = 0; i < track.frames.length; i++) {
          expect(Number.isInteger(track.frames[i])).toBe(true);
          if (i > 0) expect(track.frames[i]!).toBeGreaterThanOrEqual(track.frames[i - 1]!);
        }
      }
      const result = evaluate('hash-racing', trace.winner, roll);
      expect(result).toEqual({ outcome: trace.winner, hit: true });
      expect(evaluate('hash-racing', trace.ranking[1]!, roll).hit).toBe(false);
    }
  });

  it('规则对象：五条赛道选项，隔离修改不影响后续调用', () => {
    const rules = ruleDefinition('hash-racing');
    expect(rules.options).toEqual([...RACING_TRACKS]);
    expect(rules.derivation).toBe('hmac-sha256-first8-mod10000-v1');
    expect(rules.summaryKey).toBe('games.hash-racing.rules');
    rules.options.push('tampered');
    expect(ruleDefinition('hash-racing').options).toEqual([...RACING_TRACKS]);
    expect(() => evaluate('hash-racing', 'track_6', 1)).toThrow();
  });
});

describe('V1.0 M4-B13 哈希赛车 API（flag v10.games.racing + 模块双层门禁）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let carol: AuthedUser;
  let nextTelegramId = 1310000;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `rc${id}`, first_name: `Rc${id}` };
  };
  const call = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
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

  async function setFlag(key: string, enabled: boolean) {
    await ctx.bundle.db.update(featureFlags).set({ enabled, updatedAt: new Date() }).where(eq(featureFlags.key, key));
  }
  async function setModule(enabled: boolean) {
    await ctx.bundle.db.update(gameModules).set({ enabled, updatedAt: new Date() }).where(eq(gameModules.code, 'hash-racing'));
  }
  async function commitment(token: string) {
    const res = await call('GET', '/api/games/commitment', token);
    expect(res.statusCode).toBe(200);
    return res.json() as { serverSeedHash: string; createdAt: string };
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
      const username = `rc_${role}`;
      await ctx.bundle.db
        .insert(admins)
        .values({ username, role, passwordHash: root!.passwordHash })
        .onConflictDoNothing();
      const res = await call('POST', '/api/admin/login', undefined, { username, password: TEST_ADMIN_PASSWORD });
      expect(res.statusCode).toBe(200);
      if (role === 'operator') operatorToken = res.json().token;
      else viewerToken = res.json().token;
    }
    alice = await loginTelegram(ctx, newUser());
    bob = await loginTelegram(ctx, newUser());
    carol = await loginTelegram(ctx, newUser());
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('默认关闭：新 flag 为 false、模块为 false、play/trace 403 FEATURE_DISABLED', async () => {
    const features = await call('GET', '/api/admin/features', adminToken);
    expect(features.statusCode).toBe(200);
    for (const key of ['v10.games.racing', 'v10.games.puzzle']) {
      expect(features.json().items.find((f: { key: string }) => f.key === key)).toMatchObject({ enabled: false });
    }
    const modules = await call('GET', '/api/games', alice.token);
    expect(modules.json().items.find((m: { code: string }) => m.code === 'hash-racing')).toMatchObject({ enabled: false });
    const play = await call('POST', '/api/games/hash-racing/play', alice.token, { option: 'track_1' });
    expect(play.statusCode).toBe(403);
    assertErrorShape(play.json(), 'FEATURE_DISABLED');
    const trace = await call('GET', '/api/games/racing/rounds/00000000-0000-4000-8000-000000000000/trace', alice.token);
    expect(trace.statusCode).toBe(403);
    assertErrorShape(trace.json(), 'FEATURE_DISABLED');
    expect((await call('GET', '/api/games/racing/rounds/00000000-0000-4000-8000-000000000000/trace')).statusCode).toBe(401);
  });

  it('flag 开 + 模块关：403 GAME_DISABLED（承诺不被消费）', async () => {
    await setFlag('v10.games.racing', true);
    await setModule(false);
    const pending = await commitment(alice.token);
    const play = await call('POST', '/api/games/hash-racing/play', alice.token, {
      option: 'track_2',
      commitmentHash: pending.serverSeedHash,
    });
    expect(play.statusCode).toBe(403);
    assertErrorShape(play.json(), 'GAME_DISABLED');
    expect((await commitment(alice.token)).serverSeedHash).toBe(pending.serverSeedHash);
  });

  it('双层开启后可玩：play 揭示与独立 crypto 复算一致，无投注/赔率/奖池字段', async () => {
    await setModule(true);
    const pending = await commitment(alice.token);
    const res = await call('POST', '/api/games/hash-racing/play', alice.token, {
      option: 'track_3',
      clientSeed: 'alice-racing',
      idempotencyKey: 'race-1',
      commitmentHash: pending.serverSeedHash,
    });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expectNoWageringFields(body);
    const { round, nextCommitment } = body;
    expect(round).toMatchObject({
      gameCode: 'hash-racing',
      rulesVersion: 1,
      option: 'track_3',
      clientSeed: 'alice-racing',
      serverSeedHash: pending.serverSeedHash,
      nonce: 0,
      status: 'revealed',
    });
    expect(round.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(createHash('sha256').update(round.serverSeed).digest('hex')).toBe(pending.serverSeedHash);
    const expected = independentTrace(round.serverSeed, round.clientSeed, round.nonce);
    expect(round.roll).toBe(expected.roll);
    expect(round.outcome).toBe(expected.winner);
    expect(round.hit).toBe(round.option === round.outcome);
    expect(nextCommitment.serverSeedHash).not.toBe(pending.serverSeedHash);

    const verify = await call('GET', `/api/games/rounds/${round.id}/verify`, alice.token);
    expect(verify.statusCode).toBe(200);
    expect(verify.json()).toMatchObject({
      valid: true,
      hashMatches: true,
      rollMatches: true,
      resultMatches: true,
      computedRoll: expected.roll,
    });
    expectNoWageringFields(verify.json());
  });

  it('轨迹接口：RacingTraceResponse 与独立复算逐帧一致；他人/非赛车/非法 id 分别 404/404/400', async () => {
    const pending = await commitment(alice.token);
    const play = await call('POST', '/api/games/hash-racing/play', alice.token, {
      option: 'track_1',
      clientSeed: 'alice-racing',
      commitmentHash: pending.serverSeedHash,
    });
    expect(play.statusCode).toBe(200);
    const round = play.json().round;
    const traceRes = await call('GET', `/api/games/racing/rounds/${round.id}/trace`, alice.token);
    expect(traceRes.statusCode).toBe(200);
    const body = traceRes.json();
    expectNoWageringFields(body);
    expect(body.valid).toBe(true);
    expect(body.round).toEqual(round);
    expect(body.trace).toMatchObject({ trackCount: 5, steps: RACING_STEPS, winner: round.outcome });
    const expected = independentTrace(round.serverSeed, round.clientSeed, round.nonce);
    expect(body.trace.winner).toBe(expected.winner);
    expect(body.trace.ranking).toEqual(expected.ranking);
    expect(body.trace.tracks).toEqual(expected.tracks);
    expect(body.trace.tracks[0].frames.at(-1)).toBe(body.trace.tracks[0].score);

    // 他人不可见
    const other = await call('GET', `/api/games/racing/rounds/${round.id}/trace`, bob.token);
    expect(other.statusCode).toBe(404);
    assertErrorShape(other.json(), 'NOT_FOUND');
    // 非赛车轮次不可通过赛车轨迹接口读取
    const parityCommit = await commitment(alice.token);
    const parity = await call('POST', '/api/games/parity/play', alice.token, {
      option: 'even',
      commitmentHash: parityCommit.serverSeedHash,
    });
    expect(parity.statusCode).toBe(200);
    const notRacing = await call('GET', `/api/games/racing/rounds/${parity.json().round.id}/trace`, alice.token);
    expect(notRacing.statusCode).toBe(404);
    // 非法 UUID / 未登录 / 管理员 token 跨身份
    expect((await call('GET', '/api/games/racing/rounds/not-a-uuid/trace', alice.token)).statusCode).toBe(400);
    expect((await call('GET', '/api/games/racing/rounds/not-a-uuid/trace')).statusCode).toBe(401);
    expect((await call('GET', `/api/games/racing/rounds/${round.id}/trace`, adminToken)).statusCode).toBe(401);
  });

  it('幂等重试返回同一轮且不增加 nonce；同 key 不同请求 409 IDEMPOTENCY_CONFLICT', async () => {
    const retry = await call('POST', '/api/games/hash-racing/play', alice.token, {
      option: 'track_3',
      clientSeed: 'alice-racing',
      idempotencyKey: 'race-1',
    });
    expect(retry.statusCode).toBe(200);
    const history = await call('GET', '/api/games/history?game=hash-racing&pageSize=50', alice.token);
    expect(history.statusCode).toBe(200);
    const race1 = history.json().items.find((r: { idempotencyKey?: string; clientSeed: string; option: string }) => r.clientSeed === 'alice-racing' && r.option === 'track_3');
    expect(race1).toBeTruthy();
    expect(retry.json().round.id).toBe(race1.id);
    const afterRetry = await call('GET', '/api/games/history?game=hash-racing&pageSize=50', alice.token);
    expect(afterRetry.json().total).toBe(history.json().total);

    for (const body of [
      { option: 'track_4', clientSeed: 'alice-racing', idempotencyKey: 'race-1' },
      { option: 'track_3', clientSeed: 'other-seed', idempotencyKey: 'race-1' },
    ]) {
      const bad = await call('POST', '/api/games/hash-racing/play', alice.token, body);
      expect(bad.statusCode).toBe(409);
      assertErrorShape(bad.json(), 'IDEMPOTENCY_CONFLICT');
    }
    // 非法选项 / 多余字段 400
    for (const body of [{ option: 'track_6' }, { option: 'even' }, { option: 'track_1', odds: 2 }]) {
      const bad = await call('POST', '/api/games/hash-racing/play', alice.token, body);
      expect(bad.statusCode).toBe(400);
      assertErrorShape(bad.json(), 'VALIDATION_ERROR');
    }
  });

  it('篡改后的轮次 verify 与 trace 均返回 valid=false；未篡改轮次仍 true', async () => {
    // 直接插入伪造轮次（game_rounds 禁止 UPDATE/DELETE，但插入可用于构造篡改样本）
    const serverSeed = 'a'.repeat(64);
    const serverSeedHash = createHash('sha256').update(serverSeed).digest('hex');
    const clientSeed = 'tamper';
    const goodRoll = deriveRoll(serverSeed, clientSeed, 900);
    const [forgedRoll] = await ctx.bundle.db
      .insert(gameRounds)
      .values({
        userId: alice.userId,
        gameCode: 'hash-racing',
        rulesVersion: 1,
        option: 'track_1',
        roll: (goodRoll + 1) % 10000,
        hit: false,
        clientSeed,
        serverSeed,
        serverSeedHash,
        nonce: 900,
        idempotencyKey: null,
      })
      .returning();
    const verifyForged = await call('GET', `/api/games/rounds/${forgedRoll!.id}/verify`, alice.token);
    expect(verifyForged.statusCode).toBe(200);
    expect(verifyForged.json()).toMatchObject({ hashMatches: true, rollMatches: false, valid: false });
    const traceForged = await call('GET', `/api/games/racing/rounds/${forgedRoll!.id}/trace`, alice.token);
    expect(traceForged.statusCode).toBe(200);
    expect(traceForged.json().valid).toBe(false);

    // 承诺哈希被篡改（roll 正确但 serverSeedHash 不匹配）
    const [forgedHash] = await ctx.bundle.db
      .insert(gameRounds)
      .values({
        userId: alice.userId,
        gameCode: 'hash-racing',
        rulesVersion: 1,
        option: 'track_1',
        roll: deriveRoll(serverSeed, clientSeed, 901),
        hit: false,
        clientSeed,
        serverSeed,
        serverSeedHash: 'b'.repeat(64),
        nonce: 901,
        idempotencyKey: null,
      })
      .returning();
    const verifyHash = await call('GET', `/api/games/rounds/${forgedHash!.id}/verify`, alice.token);
    expect(verifyHash.json()).toMatchObject({ hashMatches: false, rollMatches: true, valid: false });
    const traceHash = await call('GET', `/api/games/racing/rounds/${forgedHash!.id}/trace`, alice.token);
    expect(traceHash.json().valid).toBe(false);

    // 真实轮次仍通过
    const history = await call('GET', '/api/games/history?game=hash-racing&pageSize=50', alice.token);
    const real = history.json().items.find((r: { nonce: number; clientSeed: string }) => r.clientSeed === 'alice-racing' && r.nonce === 0);
    const traceReal = await call('GET', `/api/games/racing/rounds/${real.id}/trace`, alice.token);
    expect(traceReal.json().valid).toBe(true);
    // 触发器仍禁止更新既有轮次
    await expect(ctx.bundle.db.update(gameRounds).set({ roll: 1 }).where(eq(gameRounds.id, real.id))).rejects.toThrow();
  });

  it('game_complete 奖励沿用跨游戏每日 5 次上限（赛车计入）', async () => {
    await setFlag('v10.games.racing', true);
    await setModule(true);
    for (let i = 0; i < 6; i++) {
      const pending = await commitment(carol.token);
      const res = await call('POST', '/api/games/hash-racing/play', carol.token, {
        option: RACING_TRACKS[i % RACING_TRACKS.length]!,
        commitmentHash: pending.serverSeedHash,
      });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().round.gameCode).toBe('hash-racing');
    }
    const ledger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, carol.userId));
    const hp = ledger.filter((row) => row.reason === 'game_complete' && row.currency === 'HP');
    const xp = ledger.filter((row) => row.reason === 'game_complete' && row.currency === 'XP');
    expect(hp).toHaveLength(5);
    expect(xp).toHaveLength(5);
    expect(hp.every((row) => row.delta === 1)).toBe(true);
    expect(xp.every((row) => row.delta === 2)).toBe(true);
    const [account] = await ctx.bundle.db.select().from(pointAccounts).where(eq(pointAccounts.userId, carol.userId));
    expect(account).toMatchObject({ hpBalance: 5, xp: 10 });
    // 第 6 轮仍生成轮次但不发奖
    const rounds = await ctx.bundle.db.select().from(gameRounds).where(eq(gameRounds.userId, carol.userId));
    expect(rounds).toHaveLength(6);
    expect(ledger.filter((row) => row.reason === 'game_complete')).toHaveLength(10);

    // 管理端可切换模块；viewer 写被拒并审计；operators 可写
    const denied = await call('PATCH', '/api/admin/games/hash-racing', viewerToken, { enabled: false });
    expect(denied.statusCode).toBe(403);
    assertErrorShape(denied.json(), 'ADMIN_FORBIDDEN');
    const deniedAudits = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.game.write_denied'));
    expect(deniedAudits.some((row) => row.meta && (row.meta as Record<string, unknown>).role === 'viewer')).toBe(true);
    const disabled = await call('PATCH', '/api/admin/games/hash-racing', operatorToken, { enabled: false });
    expect(disabled.statusCode).toBe(200);
    expect(disabled.json().game).toMatchObject({ code: 'hash-racing', enabled: false });
    // 模块关闭后新场次 403 GAME_DISABLED，历史与轨迹仍可读
    const playDisabled = await call('POST', '/api/games/hash-racing/play', alice.token, { option: 'track_1' });
    expect(playDisabled.statusCode).toBe(403);
    assertErrorShape(playDisabled.json(), 'GAME_DISABLED');
    const history = await call('GET', '/api/games/history?game=hash-racing&pageSize=50', alice.token);
    expect(history.statusCode).toBe(200);
    const realRound = history.json().items.find((r: { clientSeed: string }) => r.clientSeed === 'alice-racing');
    expect(realRound).toBeTruthy();
    const trace = await call('GET', `/api/games/racing/rounds/${realRound.id}/trace`, alice.token);
    expect(trace.statusCode).toBe(200);
    expect(trace.json().valid).toBe(true);
    // 恢复模块状态，避免影响后续用例
    expect((await call('PATCH', '/api/admin/games/hash-racing', adminToken, { enabled: true })).statusCode).toBe(200);
  });
});
