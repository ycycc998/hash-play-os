import { createHash, createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admins,
  auditLogs,
  featureFlags,
  pointLedger,
  userStagePlays,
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

/** 独立 Node crypto 复算（不调用 game-engine 的 deriveRoll）。 */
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

const FORBIDDEN_KEYS = ['bet', 'odds', 'payout', 'stake', 'wager', 'jackpot', 'pool', 'deposit', 'withdraw', 'transfer'];
function expectNoWageringFields(body: unknown) {
  const keys = new Set(collectKeys(body).map((k) => k.toLowerCase()));
  for (const key of FORBIDDEN_KEYS) expect(keys.has(key), `unexpected key ${key}`).toBe(false);
}

describe('V1.0 M4-B15 哈希闯关 API（v10.hash_stages）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let nextTelegramId = 1360000;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `sg${id}`, first_name: `Sg${id}` };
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
      .where(eq(featureFlags.key, 'v10.hash_stages'));
  }

  const play = (token: string, no: number | string, payload?: object) =>
    call('POST', `/api/stages/${no}/play`, token, payload ?? {});
  const claim = (token: string, no: number) => call('POST', `/api/stages/${no}/claim`, token);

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
      const username = `sg_${role}`;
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

  it('默认关闭：flag 默认 false，用户与管理端全部闯关接口 403 FEATURE_DISABLED；跨身份 401', async () => {
    const features = await call('GET', '/api/admin/features', adminToken);
    expect(features.json().items.find((f: { key: string }) => f.key === 'v10.hash_stages')).toMatchObject({ enabled: false });
    const alice = await loginTelegram(ctx, newUser());
    const fakeId = '00000000-0000-4000-8000-000000000000';
    for (const [method, url, token, payload] of [
      ['GET', '/api/stages', alice.token, undefined],
      ['POST', '/api/stages/1/play', alice.token, {}],
      ['POST', '/api/stages/1/claim', alice.token, undefined],
      ['GET', `/api/stages/plays/${fakeId}/verify`, alice.token, undefined],
      ['GET', '/api/admin/stages', adminToken, undefined],
      ['PATCH', '/api/admin/stages/1', adminToken, { enabled: true }],
    ] as const) {
      const res = await call(method, url, token, payload as object | undefined);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(res.json(), 'FEATURE_DISABLED');
    }
    expect((await call('GET', '/api/stages')).statusCode).toBe(401);
    expect((await call('POST', '/api/stages/1/play', adminToken, {})).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/stages', alice.token)).statusCode).toBe(401);
  });

  it('关卡列表：5 个种子关顺序解锁、固定奖励；未通关前关 403 STAGE_LOCKED；未知关卡 404', async () => {
    await setFlag(true);
    const alice = await loginTelegram(ctx, newUser());
    const list = await call('GET', '/api/stages', alice.token);
    expect(list.statusCode, list.body).toBe(200);
    expectNoWageringFields(list.json());
    const items = list.json().items;
    expect(items.map((s: { stageNo: number }) => s.stageNo)).toEqual([1, 2, 3, 4, 5]);
    expect(items.map((s: { rewardHp: number; rewardXp: number }) => [s.rewardHp, s.rewardXp])).toEqual([
      [2, 5],
      [3, 6],
      [4, 8],
      [5, 10],
      [6, 12],
    ]);
    expect(items[0]).toMatchObject({
      code: 'stage_01_parity_even',
      unlocked: true,
      cleared: false,
      claimed: false,
      playsToday: 0,
      dailyPlayLimit: 3,
      playsRemainingToday: 3,
      rulesVersion: 1,
    });
    expect(items[0].rule).toMatchObject({
      derivation: 'hmac-sha256-first8-mod10000-v1',
      evaluation: 'parity',
      target: 'even',
      options: ['even', 'odd'],
      dailyPlayLimit: 3,
    });
    for (const stage of items.slice(1)) {
      expect(stage.unlocked).toBe(false);
      expect(stage.cleared).toBe(false);
    }

    const locked = await play(alice.token, 2);
    expect(locked.statusCode).toBe(403);
    assertErrorShape(locked.json(), 'STAGE_LOCKED');
    const lockedFar = await play(alice.token, 5);
    expect(lockedFar.statusCode).toBe(403);
    assertErrorShape(lockedFar.json(), 'STAGE_LOCKED');

    const missing = await play(alice.token, 99);
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'STAGE_NOT_FOUND');
    const missingClaim = await claim(alice.token, 99);
    expect(missingClaim.statusCode).toBe(404);
    assertErrorShape(missingClaim.json(), 'STAGE_NOT_FOUND');

    for (const badNo of ['0', 'abc', '10000']) {
      const res = await play(alice.token, badNo);
      expect(res.statusCode, badNo).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
    for (const bad of [{ bet: 1 }, { clientSeed: '' }, { idempotencyKey: 'x'.repeat(129) }, { extra: true }]) {
      const res = await play(alice.token, 1, bad);
      expect(res.statusCode, JSON.stringify(bad)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }

    // 未通关领取 400
    const notCleared = await claim(alice.token, 1);
    expect(notCleared.statusCode).toBe(400);
    assertErrorShape(notCleared.json(), 'TASK_NOT_COMPLETED');
  });

  it('挑战承诺-揭示与独立复算、幂等重试、verify 兼容；记录只追加', async () => {
    const bob = await loginTelegram(ctx, newUser());
    const carol = await loginTelegram(ctx, newUser());
    const body = { clientSeed: 'stage-client-seed', idempotencyKey: 'stage-idem-1' };
    const res = await play(bob.token, 1, body);
    expect(res.statusCode, res.body).toBe(200);
    expectNoWageringFields(res.json());
    expect(res.json().replayed).toBe(false);
    const item = res.json().play;
    expect(item).toMatchObject({
      stageNo: 1,
      rulesVersion: 1,
      evaluation: 'parity',
      target: 'even',
      clientSeed: 'stage-client-seed',
      nonce: 0,
    });
    expect(item.serverSeed).toMatch(/^[a-f0-9]{64}$/);
    expect(item.serverSeedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(createHash('sha256').update(item.serverSeed).digest('hex')).toBe(item.serverSeedHash);
    const expectedRoll = independentRoll(item.serverSeed, item.clientSeed, item.nonce);
    expect(item.roll).toBe(expectedRoll);
    const expectedOutcome = expectedRoll % 2 === 0 ? 'even' : 'odd';
    expect(item.outcome).toBe(expectedOutcome);
    expect(item.hit).toBe(expectedOutcome === 'even');
    expect(res.json().stage).toMatchObject({ playsToday: 1, playsRemainingToday: 2 });

    // 幂等重试返回原记录，不新增尝试
    const replay = await play(bob.token, 1, body);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json().replayed).toBe(true);
    expect(replay.json().play.id).toBe(item.id);
    expect(replay.json().stage.playsToday).toBe(1);
    const rows = await ctx.bundle.db
      .select()
      .from(userStagePlays)
      .where(eq(userStagePlays.userId, bob.userId));
    expect(rows).toHaveLength(1);

    // 同 key 不同关卡 / 不同 clientSeed → 409 IDEMPOTENCY_CONFLICT
    const otherStage = await play(bob.token, 2, body);
    expect(otherStage.statusCode).toBe(409);
    assertErrorShape(otherStage.json(), 'IDEMPOTENCY_CONFLICT');
    const otherSeed = await play(bob.token, 1, { clientSeed: 'different', idempotencyKey: 'stage-idem-1' });
    expect(otherSeed.statusCode).toBe(409);
    assertErrorShape(otherSeed.json(), 'IDEMPOTENCY_CONFLICT');

    // verify 兼容：服务端复算与独立 HMAC 一致
    const verify = await call('GET', `/api/stages/plays/${item.id}/verify`, bob.token);
    expect(verify.statusCode, verify.body).toBe(200);
    expect(verify.json()).toMatchObject({
      computedRoll: expectedRoll,
      hashMatches: true,
      rollMatches: true,
      outcomeMatches: true,
      hitMatches: true,
      valid: true,
    });
    expect(verify.json().play.id).toBe(item.id);
    // 他人不可验证；非法 uuid 400
    const otherVerify = await call('GET', `/api/stages/plays/${item.id}/verify`, carol.token);
    expect(otherVerify.statusCode).toBe(404);
    assertErrorShape(otherVerify.json(), 'NOT_FOUND');
    expect((await call('GET', '/api/stages/plays/not-a-uuid/verify', bob.token)).statusCode).toBe(400);

    // 挑战记录只追加（禁止 UPDATE/DELETE）
    await expectDbError(
      ctx.bundle.db.update(userStagePlays).set({ roll: (item.roll + 1) % 10000 }).where(eq(userStagePlays.id, item.id)),
      /user_stage_plays_immutable/,
    );
    await expectDbError(
      ctx.bundle.db.delete(userStagePlays).where(eq(userStagePlays.id, item.id)),
      /user_stage_plays_immutable/,
    );
  });

  it('每关每日挑战限次 3 次：第 4 次 409 STAGE_DAILY_LIMIT_REACHED', async () => {
    const dave = await loginTelegram(ctx, newUser());
    for (let i = 1; i <= 3; i++) {
      const res = await play(dave.token, 1, { idempotencyKey: `daily-${i}` });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().stage.playsToday).toBe(i);
    }
    const fourth = await play(dave.token, 1, { idempotencyKey: 'daily-4' });
    expect(fourth.statusCode).toBe(409);
    assertErrorShape(fourth.json(), 'STAGE_DAILY_LIMIT_REACHED');
    const list = await call('GET', '/api/stages', dave.token);
    expect(list.json().items[0]).toMatchObject({ playsToday: 3, playsRemainingToday: 0 });
    // 幂等重试已成功的那次仍返回原记录（不新增尝试）
    const replay = await play(dave.token, 1, { idempotencyKey: 'daily-1' });
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json().replayed).toBe(true);
  });

  it('通关后解锁下一关；领取固定 HP/XP 仅一次并写账本；已通关关卡自动解锁', async () => {
    let winner: AuthedUser | null = null;
    for (let i = 0; i < 12 && !winner; i++) {
      const candidate = await loginTelegram(ctx, newUser());
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await play(candidate.token, 1, { idempotencyKey: `clear-${i}-${attempt}` });
        expect(res.statusCode, res.body).toBe(200);
        if (res.json().play.hit) {
          winner = candidate;
          break;
        }
      }
    }
    expect(winner).not.toBeNull();
    const w = winner!;

    const afterClear = await call('GET', '/api/stages', w.token);
    expect(afterClear.json().items[0]).toMatchObject({ cleared: true, claimed: false, unlocked: true });
    expect(typeof afterClear.json().items[0].clearedAt).toBe('string');
    expect(afterClear.json().items[1]).toMatchObject({ stageNo: 2, unlocked: true, cleared: false });

    // 领取固定 +2 HP / +5 XP
    const claimed = await claim(w.token, 1);
    expect(claimed.statusCode, claimed.body).toBe(200);
    expectNoWageringFields(claimed.json());
    expect(claimed.json().granted).toEqual({ hp: 2, xp: 5 });
    expect(claimed.json().stage).toMatchObject({ stageNo: 1, cleared: true, claimed: true });
    expect(typeof claimed.json().stage.claimedAt).toBe('string');
    const ledger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, w.userId));
    const stageRows = ledger.filter((row) => row.reason === 'stage_reward');
    expect(stageRows).toHaveLength(2);
    expect(stageRows.find((row) => row.currency === 'HP')).toMatchObject({
      delta: 2,
      refType: 'stage',
      refId: '1',
      idempotencyKey: `stage:1:${w.userId}:HP`,
    });
    expect(stageRows.find((row) => row.currency === 'XP')).toMatchObject({
      delta: 5,
      refType: 'stage',
      refId: '1',
      idempotencyKey: `stage:1:${w.userId}:XP`,
    });

    // 重复领取 409 且不重复写账本
    const again = await claim(w.token, 1);
    expect(again.statusCode).toBe(409);
    assertErrorShape(again.json(), 'TASK_ALREADY_CLAIMED');
    const ledgerAfter = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, w.userId));
    expect(ledgerAfter.filter((row) => row.reason === 'stage_reward')).toHaveLength(2);

    // 已解锁第 2 关可挑战
    const play2 = await play(w.token, 2, { idempotencyKey: 'stage-2-first' });
    expect(play2.statusCode, play2.body).toBe(200);
    expect(play2.json().play).toMatchObject({ stageNo: 2, evaluation: 'high-low', target: 'high' });

    // 新用户第 2 关仍未解锁；领取未通关第 2 关 400
    const newcomer = await loginTelegram(ctx, newUser());
    const freshClaim2 = await claim(newcomer.token, 2);
    expect(freshClaim2.statusCode).toBe(400);
    assertErrorShape(freshClaim2.json(), 'TASK_NOT_COMPLETED');
    const freshPlay2 = await play(newcomer.token, 2);
    expect(freshPlay2.statusCode).toBe(403);
    assertErrorShape(freshPlay2.json(), 'STAGE_LOCKED');
  });

  it('管理端：GET/PATCH 配置写审计；viewer 403 并审计；停用后用户不可挑战', async () => {
    const adminList = await call('GET', '/api/admin/stages', operatorToken);
    expect(adminList.statusCode).toBe(200);
    const items = adminList.json().items;
    expect(items).toHaveLength(5);
    expect(items[0]).toMatchObject({ stageNo: 1, code: 'stage_01_parity_even', enabled: true });
    expect(items[0].playCount).toBeGreaterThanOrEqual(5);
    expect(items[0].clearedCount).toBeGreaterThanOrEqual(1);
    expect(items[0].claimedCount).toBeGreaterThanOrEqual(1);

    const disabled = await call('PATCH', '/api/admin/stages/5', operatorToken, { enabled: false });
    expect(disabled.statusCode, disabled.body).toBe(200);
    expect(disabled.json().stage).toMatchObject({ stageNo: 5, enabled: false });
    const audit = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.stage.updated'));
    const row = audit.find((r) => r.targetId === '5');
    expect(row?.meta).toMatchObject({ before: { enabled: true }, after: { enabled: false } });

    const user = await loginTelegram(ctx, newUser());
    const hidden = await call('GET', '/api/stages', user.token);
    expect(hidden.json().items.map((s: { stageNo: number }) => s.stageNo)).toEqual([1, 2, 3, 4]);
    const playDisabled = await play(user.token, 5);
    expect(playDisabled.statusCode).toBe(404);
    assertErrorShape(playDisabled.json(), 'STAGE_NOT_FOUND');

    const denied = await call('PATCH', '/api/admin/stages/4', viewerToken, { enabled: false });
    expect(denied.statusCode).toBe(403);
    assertErrorShape(denied.json(), 'ADMIN_FORBIDDEN');
    const deniedLogs = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.stage.write_denied'));
    expect(deniedLogs.some((r) => r.targetId === '4')).toBe(true);

    const missing = await call('PATCH', '/api/admin/stages/99', operatorToken, { enabled: false });
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'STAGE_NOT_FOUND');

    for (const body of [{ enabled: 'no' }, {}, { enabled: false, rewardHp: 999 }, { enabled: false, bet: 1 }]) {
      const res = await call('PATCH', '/api/admin/stages/4', operatorToken, body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
    await call('PATCH', '/api/admin/stages/5', operatorToken, { enabled: true });
  });
});
