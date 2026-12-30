import { createHash, createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  duelMatches,
  featureFlags,
  notifications,
  pointAccounts,
  pointLedger,
} from '@hash-play/database';
import { commitment, deriveDuelRolls } from '@hash-play/game-engine';
import {
  DUEL_PAIR_DAILY_LIMIT,
  DUEL_REWARD_HP,
  DUEL_REWARD_XP,
} from '@hash-play/shared-types';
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

/** 独立 Node crypto 复算（不调用 game-engine 的 deriveDuelRolls）。 */
function independentDuelRolls(serverSeed: string, creatorSeed: string, opponentSeed: string) {
  const roll = (a: string, b: string) =>
    parseInt(createHmac('sha256', serverSeed).update(`${a}:${b}:0`, 'utf8').digest('hex').slice(0, 8), 16) % 10000;
  const creatorRoll = roll(creatorSeed, opponentSeed);
  const opponentRoll = roll(opponentSeed, creatorSeed);
  const outcome = creatorRoll > opponentRoll ? 'creator' : opponentRoll > creatorRoll ? 'opponent' : 'draw';
  return { creatorRoll, opponentRoll, outcome };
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

const FORBIDDEN_KEYS = ['bet', 'odds', 'payout', 'stake', 'wager', 'jackpot', 'pool', 'deposit', 'withdraw', 'transfer'];
function expectNoWageringFields(body: unknown) {
  const keys = new Set(collectKeys(body).map((k) => k.toLowerCase()));
  for (const key of FORBIDDEN_KEYS) expect(keys.has(key), `unexpected key ${key}`).toBe(false);
}

describe('V1.0 M4-B14 好友对战引擎（纯函数，可独立复算）', () => {
  it('deriveDuelRolls 与独立 Node crypto 完全一致且顺序确定', () => {
    const samples = [
      { serverSeed: 'a'.repeat(64), creatorSeed: 'creator', opponentSeed: 'opponent' },
      { serverSeed: createHash('sha256').update('duel-seed').digest('hex'), creatorSeed: '客户端:甲', opponentSeed: '客户端:乙' },
    ];
    for (const sample of samples) {
      const result = deriveDuelRolls(sample.serverSeed, sample.creatorSeed, sample.opponentSeed);
      const expected = independentDuelRolls(sample.serverSeed, sample.creatorSeed, sample.opponentSeed);
      expect(result).toEqual({ ...expected, nonce: 0 });
      expect(result).toEqual(deriveDuelRolls(sample.serverSeed, sample.creatorSeed, sample.opponentSeed, 0));
      // 交换双方 seed 后结果不同（各自 roll 用不同拼接顺序）
      const swapped = deriveDuelRolls(sample.serverSeed, sample.opponentSeed, sample.creatorSeed);
      expect(swapped.creatorRoll).toBe(result.opponentRoll);
      expect(swapped.opponentRoll).toBe(result.creatorRoll);
    }
  });

  it('平分判定为 draw；roll 范围 0–9999', () => {
    const serverSeed = 'd'.repeat(64);
    let tie: ReturnType<typeof deriveDuelRolls> | null = null;
    for (let i = 0; i < 50000 && !tie; i++) {
      const r = deriveDuelRolls(serverSeed, `c${i}`, `o${i}`);
      if (r.outcome === 'draw') tie = r;
    }
    expect(tie).toBeTruthy();
    expect(tie!.creatorRoll).toBe(tie!.opponentRoll);
    for (let i = 0; i < 50; i++) {
      const r = deriveDuelRolls(serverSeed, `x${i}`, `y${i}`);
      expect(r.creatorRoll).toBeGreaterThanOrEqual(0);
      expect(r.creatorRoll).toBeLessThanOrEqual(9999);
      expect(r.opponentRoll).toBeGreaterThanOrEqual(0);
      expect(r.opponentRoll).toBeLessThanOrEqual(9999);
    }
  });
});

describe('V1.0 M4-B14 好友对战 API（v10.games.duel）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let carol: AuthedUser;
  let nextTelegramId = 1330000;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `du${id}`, first_name: `Du${id}` };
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
      .where(eq(featureFlags.key, 'v10.games.duel'));
  }
  const createDuel = (token: string, payload?: object) => call('POST', '/api/duels', token, payload);
  const joinDuel = (token: string, code: string, payload?: object) => call('POST', `/api/duels/${code}/join`, token, payload);
  const revealDuel = (token: string, code: string) => call('POST', `/api/duels/${code}/reveal`, token);
  const cancelDuel = (token: string, code: string) => call('POST', `/api/duels/${code}/cancel`, token);

  beforeAll(async () => {
    ctx = await createTestApp();
    const login = await call('POST', '/api/admin/login', undefined, {
      username: TEST_ADMIN_USERNAME,
      password: TEST_ADMIN_PASSWORD,
    });
    expect(login.statusCode).toBe(200);
    adminToken = login.json().token;
    alice = await loginTelegram(ctx, newUser());
    bob = await loginTelegram(ctx, newUser());
    carol = await loginTelegram(ctx, newUser());
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('默认关闭：flag 默认 false，全部对战接口 403 FEATURE_DISABLED；未登录 401', async () => {
    const features = await call('GET', '/api/admin/features', adminToken);
    expect(features.statusCode).toBe(200);
    expect(features.json().items).toHaveLength(16);
    expect(features.json().items.find((f: { key: string }) => f.key === 'v10.games.duel')).toMatchObject({ enabled: false });

    const fakeId = '00000000-0000-4000-8000-000000000000';
    for (const [method, url, payload] of [
      ['POST', '/api/duels', {}],
      ['POST', '/api/duels/ABCD1234/join', {}],
      ['POST', '/api/duels/ABCD1234/cancel', undefined],
      ['POST', '/api/duels/ABCD1234/reveal', undefined],
      ['GET', `/api/duels/${fakeId}`, undefined],
      ['GET', '/api/duels/me', undefined],
    ] as const) {
      const res = await call(method, url, alice.token, payload as object | undefined);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(res.json(), 'FEATURE_DISABLED');
      expect((await call(method, url, adminToken, payload as object | undefined)).statusCode).toBe(401);
    }
    expect((await call('POST', '/api/duels', undefined, {})).statusCode).toBe(401);
    expect((await call('GET', '/api/duels/me')).statusCode).toBe(401);
  });

  it('主流程：建房不泄 seed；禁自战；仅 1 人可加入；双 seed 揭示可独立复算；固定参与 HP/XP 无扣除', async () => {
    await setFlag(true);
    const created = await createDuel(alice.token, { seed: 'alice-seed' });
    expect(created.statusCode, created.body).toBe(201);
    expectNoWageringFields(created.json());
    const duel = created.json().duel;
    expect(duel).toMatchObject({
      gameCode: 'duel',
      status: 'waiting',
      creatorId: alice.userId,
      opponentId: null,
      creatorRoll: null,
      opponentRoll: null,
      winnerId: null,
      outcome: null,
      revealedAt: null,
    });
    expect(duel.code).toMatch(/^[A-Z0-9]{8}$/);
    expect(duel.serverSeedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(new Date(duel.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(duel).not.toHaveProperty('serverSeed');
    expect(duel).not.toHaveProperty('creatorSeed');
    expect(duel).not.toHaveProperty('opponentSeed');

    // 禁止加入自己创建的房间
    const self = await joinDuel(alice.token, duel.code);
    expect(self.statusCode).toBe(400);
    assertErrorShape(self.json(), 'DUEL_SELF_NOT_ALLOWED');

    // bob 加入后 ready，仍未泄露 serverSeed/seed
    const joined = await joinDuel(bob.token, duel.code.toLowerCase(), { seed: 'bob-seed' });
    expect(joined.statusCode, joined.body).toBe(200);
    expect(joined.json().duel).toMatchObject({
      id: duel.id,
      status: 'ready',
      creatorId: alice.userId,
      opponentId: bob.userId,
      serverSeedHash: duel.serverSeedHash,
    });
    expect(joined.json().duel).not.toHaveProperty('serverSeed');
    expect(joined.json().duel).not.toHaveProperty('creatorSeed');
    expect(joined.json().duel).not.toHaveProperty('opponentSeed');
    // 重复加入幂等
    const rejoined = await joinDuel(bob.token, duel.code);
    expect(rejoined.statusCode).toBe(200);
    expect(rejoined.json().duel.status).toBe('ready');
    // 第三人已满
    const full = await joinDuel(carol.token, duel.code);
    expect(full.statusCode).toBe(409);
    assertErrorShape(full.json(), 'DUEL_FULL');
    // 非参与者不可查看
    const stranger = await call('GET', `/api/duels/${duel.id}`, carol.token);
    expect(stranger.statusCode).toBe(404);
    assertErrorShape(stranger.json(), 'DUEL_NOT_FOUND');
    // ready 状态尚未揭示
    const early = await call('GET', `/api/duels/${duel.id}`, alice.token);
    expect(early.statusCode).toBe(200);
    expect(early.json().duel.status).toBe('ready');
    expect(early.json().duel).not.toHaveProperty('serverSeed');

    // 揭示：双 seed + serverSeed 公开，可独立复算
    const revealed = await revealDuel(alice.token, duel.code);
    expect(revealed.statusCode, revealed.body).toBe(200);
    expectNoWageringFields(revealed.json());
    const r = revealed.json();
    const rd = r.duel;
    expect(rd.status).toBe('revealed');
    expect(rd.serverSeed).toMatch(/^[a-f0-9]{64}$/);
    expect(createHash('sha256').update(rd.serverSeed).digest('hex')).toBe(rd.serverSeedHash);
    expect(rd.creatorSeed).toBe('alice-seed');
    expect(rd.opponentSeed).toBe('bob-seed');
    const expected = independentDuelRolls(rd.serverSeed, 'alice-seed', 'bob-seed');
    expect(rd.creatorRoll).toBe(expected.creatorRoll);
    expect(rd.opponentRoll).toBe(expected.opponentRoll);
    expect(rd.outcome).toBe(expected.outcome);
    expect(rd.winnerId).toBe(expected.outcome === 'creator' ? alice.userId : expected.outcome === 'opponent' ? bob.userId : null);
    expect(typeof rd.revealedAt).toBe('string');
    expect(r.verification).toEqual({
      computedCreatorRoll: expected.creatorRoll,
      computedOpponentRoll: expected.opponentRoll,
      hashMatches: true,
      rollsMatch: true,
      winnerMatches: true,
      valid: true,
    });
    expect(r.rewarded).toBe(true);
    expect(r.granted).toEqual({ hp: DUEL_REWARD_HP, xp: DUEL_REWARD_XP });

    // 对手也可读取已揭示结果并可幂等重复揭示
    const viewByBob = await call('GET', `/api/duels/${duel.id}`, bob.token);
    expect(viewByBob.statusCode).toBe(200);
    expect(viewByBob.json().duel).toMatchObject({ status: 'revealed', serverSeed: rd.serverSeed, creatorRoll: expected.creatorRoll, opponentRoll: expected.opponentRoll });
    const again = await revealDuel(bob.token, duel.code);
    expect(again.statusCode).toBe(200);
    expect(again.json().duel).toEqual(rd);
    expect(again.json().verification.valid).toBe(true);
    expect(again.json().rewarded).toBe(true);
    expect(again.json().granted).toEqual({ hp: DUEL_REWARD_HP, xp: DUEL_REWARD_XP });

    // 固定参与奖励：双方相同、仅正向 HP/XP、无 HP 扣除或输赢转移
    for (const user of [alice, bob]) {
      const ledger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, user.userId));
      const duelRows = ledger.filter((row) => row.refType === 'duel' && row.refId === duel.id);
      expect(duelRows).toHaveLength(2);
      const hp = duelRows.find((row) => row.currency === 'HP')!;
      const xp = duelRows.find((row) => row.currency === 'XP')!;
      expect(hp).toMatchObject({
        delta: DUEL_REWARD_HP,
        reason: 'duel_participation',
        idempotencyKey: `duel:${duel.id}:${user.userId}:HP`,
      });
      expect(xp).toMatchObject({
        delta: DUEL_REWARD_XP,
        reason: 'duel_participation',
        idempotencyKey: `duel:${duel.id}:${user.userId}:XP`,
      });
      expect(ledger.every((row) => row.delta > 0)).toBe(true);
      const [account] = await ctx.bundle.db.select().from(pointAccounts).where(eq(pointAccounts.userId, user.userId));
      expect(account).toMatchObject({ hpBalance: DUEL_REWARD_HP, xp: DUEL_REWARD_XP });
    }

    // 列表：双方可见，无关用户不见
    for (const user of [alice, bob]) {
      const me = await call('GET', '/api/duels/me', user.token);
      expect(me.statusCode).toBe(200);
      expectNoWageringFields(me.json());
      expect(me.json().items.some((item: { id: string }) => item.id === duel.id)).toBe(true);
    }
    const carolMe = await call('GET', '/api/duels/me', carol.token);
    expect(carolMe.statusCode).toBe(200);
    expect(carolMe.json().items.some((item: { id: string }) => item.id === duel.id)).toBe(false);
    // 已揭示后不可取消
    const cancelRevealed = await cancelDuel(alice.token, duel.code);
    expect(cancelRevealed.statusCode).toBe(409);
    assertErrorShape(cancelRevealed.json(), 'DUEL_INVALID_STATE');

    // 通知：加入通知创建者；揭示通知双方（duel_invite）
    const aliceNotifs = await ctx.bundle.db.select().from(notifications).where(eq(notifications.userId, alice.userId));
    const bobNotifs = await ctx.bundle.db.select().from(notifications).where(eq(notifications.userId, bob.userId));
    expect(aliceNotifs.filter((n) => n.type === 'duel_invite' && (n.data as { duelId?: string }).duelId === duel.id).length).toBeGreaterThanOrEqual(2);
    expect(bobNotifs.filter((n) => n.type === 'duel_invite' && (n.data as { duelId?: string }).duelId === duel.id).length).toBeGreaterThanOrEqual(1);

    // 揭示结果在数据库层不可篡改（种子/结果/终态）
    await expect(
      ctx.bundle.db.update(duelMatches).set({ creatorRoll: (rd.creatorRoll + 1) % 10000 }).where(eq(duelMatches.id, duel.id)),
    ).rejects.toThrow();
    await expect(
      ctx.bundle.db.update(duelMatches).set({ serverSeed: 'f'.repeat(64) }).where(eq(duelMatches.id, duel.id)),
    ).rejects.toThrow();
    await expect(
      ctx.bundle.db.update(duelMatches).set({ status: 'waiting' }).where(eq(duelMatches.id, duel.id)),
    ).rejects.toThrow();
  });

  it('并发加入仅 1 人成功（FOR UPDATE）；默认 seed 自动生成', async () => {
    const dave = await loginTelegram(ctx, newUser());
    const erin = await loginTelegram(ctx, newUser());
    const frank = await loginTelegram(ctx, newUser());
    const created = await createDuel(dave.token); // 不传 seed
    expect(created.statusCode, created.body).toBe(201);
    const code = created.json().duel.code;

    const results = await Promise.all([joinDuel(erin.token, code), joinDuel(frank.token, code)]);
    const ok = results.filter((res) => res.statusCode === 200);
    const full = results.filter((res) => res.statusCode === 409);
    expect(ok).toHaveLength(1);
    expect(full).toHaveLength(1);
    assertErrorShape(full[0]!.json(), 'DUEL_FULL');

    const view = await call('GET', `/api/duels/${created.json().duel.id}`, dave.token);
    expect(view.json().duel.status).toBe('ready');
    const winnerId = view.json().duel.opponentId;
    expect([erin.userId, frank.userId]).toContain(winnerId);

    const revealed = await revealDuel(dave.token, code);
    expect(revealed.statusCode, revealed.body).toBe(200);
    const duel = revealed.json().duel;
    expect(duel.creatorSeed.length).toBeGreaterThanOrEqual(16);
    expect(duel.opponentSeed.length).toBeGreaterThanOrEqual(16);
    const expected = independentDuelRolls(duel.serverSeed, duel.creatorSeed, duel.opponentSeed);
    expect(duel.creatorRoll).toBe(expected.creatorRoll);
    expect(duel.opponentRoll).toBe(expected.opponentRoll);
    expect(revealed.json().verification.valid).toBe(true);

    const loser = winnerId === erin.userId ? frank : erin;
    const loserLedger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, loser.userId));
    expect(loserLedger).toHaveLength(0);
    const winnerLedger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, winnerId));
    expect(winnerLedger.filter((row) => row.refId === duel.id)).toHaveLength(2);
  });

  it('取消：仅创建者可取消且仅 waiting/ready；取消后不可加入或揭示', async () => {
    const grace = await loginTelegram(ctx, newUser());
    const heidi = await loginTelegram(ctx, newUser());
    const created = await createDuel(grace.token);
    const code = created.json().duel.code;

    const notCreator = await cancelDuel(heidi.token, code);
    expect(notCreator.statusCode).toBe(403);
    assertErrorShape(notCreator.json(), 'FORBIDDEN');
    const nonParticipantReveal = await revealDuel(heidi.token, code);
    expect(nonParticipantReveal.statusCode).toBe(404);
    assertErrorShape(nonParticipantReveal.json(), 'DUEL_NOT_FOUND');

    const cancelled = await cancelDuel(grace.token, code);
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json().duel.status).toBe('cancelled');

    const joinCancelled = await joinDuel(heidi.token, code);
    expect(joinCancelled.statusCode).toBe(409);
    assertErrorShape(joinCancelled.json(), 'DUEL_INVALID_STATE');
    const revealCancelled = await revealDuel(grace.token, code);
    expect(revealCancelled.statusCode).toBe(409);
    assertErrorShape(revealCancelled.json(), 'DUEL_INVALID_STATE');
    expect((await cancelDuel(grace.token, code)).statusCode).toBe(409);

    // ready 状态创建者仍可取消
    const grace2 = await loginTelegram(ctx, newUser());
    const heidi2 = await loginTelegram(ctx, newUser());
    const created2 = await createDuel(grace2.token);
    const code2 = created2.json().duel.code;
    expect((await joinDuel(heidi2.token, code2)).statusCode).toBe(200);
    const cancelledReady = await cancelDuel(grace2.token, code2);
    expect(cancelledReady.statusCode).toBe(200);
    expect(cancelledReady.json().duel.status).toBe('cancelled');
    expect((await revealDuel(heidi2.token, code2)).statusCode).toBe(409);
    const ledger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, grace2.userId));
    expect(ledger).toHaveLength(0);
  });

  it('超时自动失效：waiting/ready 过期后不可加入/揭示/取消且不发奖', async () => {
    const kate = await loginTelegram(ctx, newUser());
    const liam = await loginTelegram(ctx, newUser());

    const waiting = await createDuel(kate.token);
    const waitingId = waiting.json().duel.id;
    const waitingCode = waiting.json().duel.code;
    await ctx.bundle.db
      .update(duelMatches)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(duelMatches.id, waitingId));
    const waitingView = await call('GET', `/api/duels/${waitingId}`, kate.token);
    expect(waitingView.statusCode).toBe(200);
    expect(waitingView.json().duel.status).toBe('expired');
    const joinExpired = await joinDuel(liam.token, waitingCode);
    expect(joinExpired.statusCode).toBe(409);
    assertErrorShape(joinExpired.json(), 'DUEL_INVALID_STATE');
    const [rowAfterJoin] = await ctx.bundle.db.select().from(duelMatches).where(eq(duelMatches.id, waitingId));
    expect(rowAfterJoin!.status).toBe('expired');
    expect((await cancelDuel(kate.token, waitingCode)).statusCode).toBe(409);

    const ready = await createDuel(kate.token);
    const readyId = ready.json().duel.id;
    const readyCode = ready.json().duel.code;
    expect((await joinDuel(liam.token, readyCode)).statusCode).toBe(200);
    await ctx.bundle.db
      .update(duelMatches)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(duelMatches.id, readyId));
    const revealExpired = await revealDuel(kate.token, readyCode);
    expect(revealExpired.statusCode).toBe(409);
    assertErrorShape(revealExpired.json(), 'DUEL_INVALID_STATE');
    const [rowAfterReveal] = await ctx.bundle.db.select().from(duelMatches).where(eq(duelMatches.id, readyId));
    expect(rowAfterReveal!.status).toBe('expired');
    const ledger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.refId, readyId));
    expect(ledger).toHaveLength(0);
    const me = await call('GET', '/api/duels/me', kate.token);
    expect(me.json().items.find((item: { id: string }) => item.id === waitingId).status).toBe('expired');
    expect(me.json().items.find((item: { id: string }) => item.id === readyId).status).toBe('expired');
  });

  it('同对手每日有效战绩上限：第 4 局加入被拒，其他对手不受影响', async () => {
    const mia = await loginTelegram(ctx, newUser());
    const noah = await loginTelegram(ctx, newUser());
    const olivia = await loginTelegram(ctx, newUser());
    expect(DUEL_PAIR_DAILY_LIMIT).toBe(3);

    for (let i = 0; i < DUEL_PAIR_DAILY_LIMIT; i++) {
      const created = await createDuel(mia.token);
      expect(created.statusCode, created.body).toBe(201);
      const code = created.json().duel.code;
      expect((await joinDuel(noah.token, code)).statusCode).toBe(200);
      const revealed = await revealDuel(mia.token, code);
      expect(revealed.statusCode, revealed.body).toBe(200);
      expect(revealed.json().rewarded).toBe(true);
      expect(revealed.json().granted).toEqual({ hp: DUEL_REWARD_HP, xp: DUEL_REWARD_XP });
    }
    for (const user of [mia, noah]) {
      const rows = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, user.userId));
      expect(rows.filter((row) => row.reason === 'duel_participation' && row.currency === 'HP')).toHaveLength(DUEL_PAIR_DAILY_LIMIT);
      const [account] = await ctx.bundle.db.select().from(pointAccounts).where(eq(pointAccounts.userId, user.userId));
      expect(account).toMatchObject({ hpBalance: DUEL_PAIR_DAILY_LIMIT * DUEL_REWARD_HP, xp: DUEL_PAIR_DAILY_LIMIT * DUEL_REWARD_XP });
    }

    // 第 4 局：mia 建房，noah 加入被拒（同 pair 当日已达上限）
    const fourth = await createDuel(mia.token);
    const fourthCode = fourth.json().duel.code;
    const blocked = await joinDuel(noah.token, fourthCode);
    expect(blocked.statusCode).toBe(409);
    assertErrorShape(blocked.json(), 'DUEL_INVALID_STATE');
    // 反向（noah 建房 mia 加入）同样被拒
    const reverse = await createDuel(noah.token);
    const reverseBlocked = await joinDuel(mia.token, reverse.json().duel.code);
    expect(reverseBlocked.statusCode).toBe(409);
    assertErrorShape(reverseBlocked.json(), 'DUEL_INVALID_STATE');

    // 换对手不受影响
    const other = await createDuel(mia.token);
    const otherCode = other.json().duel.code;
    expect((await joinDuel(olivia.token, otherCode)).statusCode).toBe(200);
    const otherReveal = await revealDuel(olivia.token, otherCode);
    expect(otherReveal.statusCode).toBe(200);
    expect(otherReveal.json().rewarded).toBe(true);
    expect((await joinDuel(noah.token, fourthCode)).statusCode).toBe(409);
  });

  it('输入校验与权限：strict 拒绝赌注字段、非法 code/uuid、未知房间 404、跨身份 401', async () => {
    const user = await loginTelegram(ctx, newUser());
    for (const body of [
      { seed: '' },
      { seed: 'x'.repeat(129) },
      { bet: 10 },
      { seed: 'ok', odds: 2 },
      { stake: 5 },
    ]) {
      const res = await createDuel(user.token, body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
    for (const body of [{ seed: '' }, { bet: 1 }, { seed: 'ok', extra: true }]) {
      const res = await joinDuel(user.token, 'ABCD1234', body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
    for (const [method, url] of [
      ['POST', '/api/duels/ZZZZZZZZ/join'],
      ['POST', '/api/duels/ZZZZZZZZ/cancel'],
      ['POST', '/api/duels/ZZZZZZZZ/reveal'],
      ['GET', '/api/duels/00000000-0000-4000-8000-000000000000'],
    ] as const) {
      const res = await call(method, url, user.token);
      expect(res.statusCode, `${method} ${url}`).toBe(404);
      assertErrorShape(res.json(), 'DUEL_NOT_FOUND');
    }
    for (const url of ['/api/duels/ab', '/api/duels/bad-code/join', '/api/duels/not-a-uuid']) {
      const method = url.includes('/join') ? 'POST' : 'GET';
      const res = await call(method, url, user.token);
      expect(res.statusCode, `${method} ${url}`).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
    // admin token 不可访问用户接口
    expect((await call('POST', '/api/duels', adminToken, {})).statusCode).toBe(401);
    expect((await call('GET', '/api/duels/me', adminToken)).statusCode).toBe(401);
  });
});
