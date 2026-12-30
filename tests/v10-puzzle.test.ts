import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admins,
  auditLogs,
  featureFlags,
  pointAccounts,
  pointLedger,
  puzzleDefinitions,
  userPuzzleAttempts,
} from '@hash-play/database';
import { PUZZLE_MAX_ATTEMPTS, PUZZLE_REWARD_HP, PUZZLE_REWARD_XP } from '@hash-play/game-engine';
import { PUZZLE_MAX_ATTEMPTS as SHARED_MAX_ATTEMPTS } from '@hash-play/shared-types';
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

const PHNOM_PENH_OFFSET_MS = 7 * 60 * 60 * 1000;

function periodKeyAt(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + PHNOM_PENH_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function answerHashFor(periodKey: string, answer: string): string {
  return createHash('sha256').update(`${periodKey}:${answer}`, 'utf8').digest('hex');
}

function solvePrefix(periodKey: string, prefix: string): string {
  for (let n = 0; n <= 9999; n++) {
    if (answerHashFor(periodKey, String(n)).startsWith(prefix)) return String(n);
  }
  throw new Error(`No solution for ${periodKey} prefix ${prefix}`);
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

function expectNoAnswerLeak(body: unknown, answer?: string) {
  const keys = new Set(collectKeys(body).map((k) => k.toLowerCase()));
  for (const forbidden of ['answer', 'answerhash', 'answer_hash', 'solution', 'plainanswer']) {
    expect(keys.has(forbidden), `response leaked key ${forbidden}`).toBe(false);
  }
  if (answer !== undefined) {
    expect(JSON.stringify(body)).not.toContain(`"${answer}"`);
  }
}

describe('V1.0 M4-B13 每日哈希解谜 API（v10.games.puzzle）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let dave: AuthedUser;
  let erin: AuthedUser;
  let frank: AuthedUser;
  let todayPuzzleId: string;
  let todayPeriodKey: string;
  let todayAnswer: string;
  let nextTelegramId = 1320000;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `pz${id}`, first_name: `Pz${id}` };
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

  async function setFlag(enabled: boolean) {
    await ctx.bundle.db.update(featureFlags).set({ enabled, updatedAt: new Date() }).where(eq(featureFlags.key, 'v10.games.puzzle'));
  }
  function wrongAnswer(answer: string): string {
    return answer === '0' ? '1' : '0';
  }
  async function submit(token: string, puzzleId: string, answer: string) {
    return call('POST', `/api/puzzles/${puzzleId}/submit`, token, { answer });
  }
  async function createPuzzle(body: Record<string, unknown>, token = operatorToken) {
    return call('POST', '/api/admin/puzzles', token, body);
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
      const username = `pz_${role}`;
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
    dave = await loginTelegram(ctx, newUser());
    erin = await loginTelegram(ctx, newUser());
    frank = await loginTelegram(ctx, newUser());
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('常量与默认关闭：flag 默认 false，用户/管理端所有解谜接口 403 FEATURE_DISABLED', async () => {
    expect(SHARED_MAX_ATTEMPTS).toBe(PUZZLE_MAX_ATTEMPTS);
    expect(PUZZLE_MAX_ATTEMPTS).toBe(5);
    const features = await call('GET', '/api/admin/features', adminToken);
    expect(features.statusCode).toBe(200);
    expect(features.json().items.find((f: { key: string }) => f.key === 'v10.games.puzzle')).toMatchObject({ enabled: false });
    const fakeId = '00000000-0000-4000-8000-000000000000';
    for (const [method, url, token, payload] of [
      ['GET', '/api/puzzles/today', alice.token, undefined],
      ['POST', `/api/puzzles/${fakeId}/submit`, alice.token, { answer: '1' }],
      ['GET', '/api/admin/puzzles', adminToken, undefined],
      ['POST', '/api/admin/puzzles', adminToken, { periodKey: '2030-01-01', promptKey: 'puzzles.hash_prefix.prompt', answer: '1' }],
      ['PATCH', `/api/admin/puzzles/${fakeId}`, adminToken, { enabled: false }],
    ] as const) {
      const res = await call(method, url, token, payload as object | undefined);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(res.json(), 'FEATURE_DISABLED');
    }
  });

  it('GET /api/puzzles/today：确定性每日一题、按 Asia/Phnom_Penh 日期、绝不泄露答案', async () => {
    await setFlag(true);
    const res = await call('GET', '/api/puzzles/today', alice.token);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json();
    expect(body.timezone).toBe('Asia/Phnom_Penh');
    todayPeriodKey = periodKeyAt();
    todayPuzzleId = body.puzzle.id;
    expect(body.puzzle).toMatchObject({
      periodKey: todayPeriodKey,
      difficulty: 'normal',
      promptKey: 'puzzles.hash_prefix.prompt',
      rewardHp: PUZZLE_REWARD_HP,
      rewardXp: PUZZLE_REWARD_XP,
      solved: false,
      solvedAt: null,
      attemptsUsed: 0,
      attemptsRemaining: PUZZLE_MAX_ATTEMPTS,
      attemptsExhausted: false,
      timezone: 'Asia/Phnom_Penh',
    });
    expect(body.puzzle.params).toMatchObject({
      algorithm: 'sha256-prefix-v1',
      salt: todayPeriodKey,
      rangeMin: 0,
      rangeMax: 9999,
    });
    expect(body.puzzle.params.prefix).toMatch(/^[0-9a-f]{3}$/);

    todayAnswer = solvePrefix(todayPeriodKey, body.puzzle.params.prefix);
    expectNoAnswerLeak(body, todayAnswer);

    const [row] = await ctx.bundle.db.select().from(puzzleDefinitions).where(eq(puzzleDefinitions.id, todayPuzzleId));
    expect(row).toBeTruthy();
    expect(Object.keys(row!)).not.toContain('answer');
    expect(row!.answerHash).toBe(answerHashFor(todayPeriodKey, todayAnswer));
    expect(row!.answerHash).not.toBe(todayAnswer);
    expect(row!.paramsJson).toEqual(body.puzzle.params);

    // 重复读取同题且不新增定义；跨用户共享同一题
    const again = await call('GET', '/api/puzzles/today', alice.token);
    expect(again.json().puzzle.id).toBe(todayPuzzleId);
    const bobView = await call('GET', '/api/puzzles/today', bob.token);
    expect(bobView.json().puzzle.id).toBe(todayPuzzleId);
    expectNoAnswerLeak(bobView.json(), todayAnswer);
    const all = await ctx.bundle.db.select().from(puzzleDefinitions).where(eq(puzzleDefinitions.periodKey, todayPeriodKey));
    expect(all).toHaveLength(1);

    // 未登录 / 管理员 token 跨身份 401
    expect((await call('GET', '/api/puzzles/today')).statusCode).toBe(401);
    expect((await call('GET', '/api/puzzles/today', adminToken)).statusCode).toBe(401);
    expect((await call('POST', `/api/puzzles/${todayPuzzleId}/submit`, adminToken, { answer: todayAnswer })).statusCode).toBe(401);
  });

  it('错误答案计次：前 N 次 200 且逐次计次，用尽后再次提交 409 PUZZLE_ATTEMPTS_EXHAUSTED', async () => {
    const wrong = wrongAnswer(todayAnswer);
    for (let i = 1; i <= PUZZLE_MAX_ATTEMPTS; i++) {
      const res = await submit(bob.token, todayPuzzleId, wrong);
      expect(res.statusCode, res.body).toBe(200);
      const body = res.json();
      expectNoAnswerLeak(body, todayAnswer);
      expect(body).toMatchObject({
        correct: false,
        solved: false,
        attemptsUsed: i,
        attemptsRemaining: PUZZLE_MAX_ATTEMPTS - i,
      });
      expect(body.puzzle).toMatchObject({
        id: todayPuzzleId,
        solved: false,
        solvedAt: null,
        attemptsUsed: i,
        attemptsRemaining: PUZZLE_MAX_ATTEMPTS - i,
        attemptsExhausted: i === PUZZLE_MAX_ATTEMPTS,
      });
      expect(body.granted).toBeUndefined();
    }
    // 次数用尽后即使提交正确答案也 409
    for (const answer of [wrong, todayAnswer]) {
      const exhausted = await submit(bob.token, todayPuzzleId, answer);
      expect(exhausted.statusCode).toBe(409);
      assertErrorShape(exhausted.json(), 'PUZZLE_ATTEMPTS_EXHAUSTED');
    }
    const today = await call('GET', '/api/puzzles/today', bob.token);
    expect(today.json().puzzle).toMatchObject({
      solved: false,
      attemptsUsed: PUZZLE_MAX_ATTEMPTS,
      attemptsRemaining: 0,
      attemptsExhausted: true,
    });
    expectNoAnswerLeak(today.json(), todayAnswer);
    const attempts = await ctx.bundle.db
      .select()
      .from(userPuzzleAttempts)
      .where(and(eq(userPuzzleAttempts.userId, bob.userId), eq(userPuzzleAttempts.puzzleId, todayPuzzleId)));
    expect(attempts).toHaveLength(PUZZLE_MAX_ATTEMPTS);
    expect(attempts.map((a) => a.attemptNo).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    expect(attempts.every((a) => a.solved === false)).toBe(true);
    // 尝试记录也只存答案哈希而非明文
    for (const attempt of attempts) {
      expect(attempt.submittedAnswer).toBe(answerHashFor(todayPeriodKey, wrong));
      expect(attempt.submittedAnswer).not.toBe(wrong);
    }
    const ledger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, bob.userId));
    expect(ledger).toHaveLength(0);
  });

  it('提交校验：非法/超范围/多余字段 400，未知题目 404 PUZZLE_NOT_FOUND', async () => {
    for (const [puzzleId, body] of [
      [todayPuzzleId, { answer: '' }],
      [todayPuzzleId, { answer: 'abcd' }],
      [todayPuzzleId, { answer: '10000' }],
      [todayPuzzleId, { answer: '-1' }],
      [todayPuzzleId, { answer: '1', extra: true }],
      [todayPuzzleId, { answer: '1', odds: 2 }],
      [todayPuzzleId, {}],
    ] as const) {
      const bad = await call('POST', `/api/puzzles/${puzzleId}/submit`, alice.token, body as object);
      expect(bad.statusCode, JSON.stringify(body)).toBe(400);
      assertErrorShape(bad.json(), 'VALIDATION_ERROR');
    }
    const notUuid = await submit(alice.token, 'not-a-uuid', todayAnswer);
    expect(notUuid.statusCode).toBe(400);
    assertErrorShape(notUuid.json(), 'VALIDATION_ERROR');
    const unknown = await submit(alice.token, '00000000-0000-4000-8000-000000000000', todayAnswer);
    expect(unknown.statusCode).toBe(404);
    assertErrorShape(unknown.json(), 'PUZZLE_NOT_FOUND');
    // 校验失败不计次
    const today = await call('GET', '/api/puzzles/today', alice.token);
    expect(today.json().puzzle.attemptsUsed).toBe(0);
  });

  it('正确答案：固定 HP/XP 奖励、每日一次写幂等账本，重复提交 409 PUZZLE_ALREADY_SOLVED', async () => {
    const wrong = wrongAnswer(todayAnswer);
    const first = await submit(alice.token, todayPuzzleId, ` ${wrong} `);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json()).toMatchObject({ correct: false, solved: false, attemptsUsed: 1, attemptsRemaining: PUZZLE_MAX_ATTEMPTS - 1 });

    const res = await submit(alice.token, todayPuzzleId, ` ${todayAnswer} `);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expectNoAnswerLeak(body, todayAnswer);
    expect(body).toMatchObject({
      correct: true,
      solved: true,
      attemptsUsed: 2,
      attemptsRemaining: PUZZLE_MAX_ATTEMPTS - 2,
      granted: { hp: PUZZLE_REWARD_HP, xp: PUZZLE_REWARD_XP },
    });
    expect(body.puzzle).toMatchObject({
      id: todayPuzzleId,
      solved: true,
      attemptsUsed: 2,
      attemptsExhausted: false,
    });
    expect(typeof body.puzzle.solvedAt).toBe('string');
    expect(body.points).toMatchObject({ hp: PUZZLE_REWARD_HP, xp: PUZZLE_REWARD_XP });

    const ledger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, alice.userId));
    expect(ledger).toHaveLength(2);
    const hp = ledger.find((row) => row.currency === 'HP')!;
    const xp = ledger.find((row) => row.currency === 'XP')!;
    expect(hp).toMatchObject({
      delta: PUZZLE_REWARD_HP,
      reason: 'puzzle_solve',
      refType: 'puzzle',
      refId: todayPuzzleId,
      idempotencyKey: `puzzle:${todayPuzzleId}:HP`,
    });
    expect(xp).toMatchObject({
      delta: PUZZLE_REWARD_XP,
      reason: 'puzzle_solve',
      refType: 'puzzle',
      refId: todayPuzzleId,
      idempotencyKey: `puzzle:${todayPuzzleId}:XP`,
    });
    const [account] = await ctx.bundle.db.select().from(pointAccounts).where(eq(pointAccounts.userId, alice.userId));
    expect(account).toMatchObject({ hpBalance: PUZZLE_REWARD_HP, xp: PUZZLE_REWARD_XP });

    // 已解出后重复提交（正确/错误）均 409 PUZZLE_ALREADY_SOLVED，不重复发奖、不新增尝试
    for (const answer of [todayAnswer, wrongAnswer(todayAnswer)]) {
      const dup = await submit(alice.token, todayPuzzleId, answer);
      expect(dup.statusCode).toBe(409);
      assertErrorShape(dup.json(), 'PUZZLE_ALREADY_SOLVED');
    }
    const ledgerAfter = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, alice.userId));
    expect(ledgerAfter).toHaveLength(2);
    const attempts = await ctx.bundle.db
      .select()
      .from(userPuzzleAttempts)
      .where(and(eq(userPuzzleAttempts.userId, alice.userId), eq(userPuzzleAttempts.puzzleId, todayPuzzleId)));
    expect(attempts).toHaveLength(2);
    const solvedAttempts = attempts.filter((a) => a.solved);
    expect(solvedAttempts).toHaveLength(1);
    expect(solvedAttempts[0]!.submittedAnswer).toBe(answerHashFor(todayPeriodKey, todayAnswer));
    expect(solvedAttempts[0]!.submittedAnswer).not.toBe(todayAnswer);

    const today = await call('GET', '/api/puzzles/today', alice.token);
    expect(today.statusCode).toBe(200);
    expect(today.json().puzzle).toMatchObject({ solved: true, attemptsUsed: 2, attemptsExhausted: false });
    expect(typeof today.json().puzzle.solvedAt).toBe('string');
    expectNoAnswerLeak(today.json(), todayAnswer);
  });

  it('并发与幂等：并发正确仅 1 次成功发奖，并发错误逐次占位不冲突', async () => {
    // dave：4 个并发正确提交，仅 1 个 200 并只发一次奖
    const correctResponses = await Promise.all(
      Array.from({ length: 4 }, () => submit(dave.token, todayPuzzleId, todayAnswer)),
    );
    const ok = correctResponses.filter((r) => r.statusCode === 200);
    const duplicate = correctResponses.filter((r) => r.statusCode === 409);
    expect(ok).toHaveLength(1);
    expect(duplicate).toHaveLength(3);
    for (const res of duplicate) assertErrorShape(res.json(), 'PUZZLE_ALREADY_SOLVED');
    expect(ok[0]!.json()).toMatchObject({ correct: true, solved: true, granted: { hp: PUZZLE_REWARD_HP, xp: PUZZLE_REWARD_XP } });
    const daveLedger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, dave.userId));
    expect(daveLedger).toHaveLength(2);
    const [daveAccount] = await ctx.bundle.db.select().from(pointAccounts).where(eq(pointAccounts.userId, dave.userId));
    expect(daveAccount).toMatchObject({ hpBalance: PUZZLE_REWARD_HP, xp: PUZZLE_REWARD_XP });
    const daveAttempts = await ctx.bundle.db
      .select()
      .from(userPuzzleAttempts)
      .where(and(eq(userPuzzleAttempts.userId, dave.userId), eq(userPuzzleAttempts.puzzleId, todayPuzzleId)));
    expect(daveAttempts).toHaveLength(1);
    expect(daveAttempts[0]!.attemptNo).toBe(1);

    // erin：4 个并发错误提交均 200 且各自占不同 attemptNo
    const wrong = wrongAnswer(todayAnswer);
    const wrongResponses = await Promise.all(
      Array.from({ length: 4 }, () => submit(erin.token, todayPuzzleId, wrong)),
    );
    for (const res of wrongResponses) {
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({ correct: false, solved: false });
    }
    expect(wrongResponses.map((r) => r.json().attemptsUsed).sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
    const erinAttempts = await ctx.bundle.db
      .select()
      .from(userPuzzleAttempts)
      .where(and(eq(userPuzzleAttempts.userId, erin.userId), eq(userPuzzleAttempts.puzzleId, todayPuzzleId)));
    expect(erinAttempts).toHaveLength(4);
    expect(erinAttempts.map((a) => a.attemptNo).sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
    const erinLedger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, erin.userId));
    expect(erinLedger).toHaveLength(0);
  });

  it('管理端出题只存答案哈希、默认奖励固定、审计记录、viewer 403 并审计、跨身份 401', async () => {
    const periodKey = '2030-01-01';
    const answer = '42';
    const hash = answerHashFor(periodKey, answer);
    const params = { algorithm: 'sha256-prefix-v1', salt: periodKey, prefix: hash.slice(0, 3), rangeMin: 0, rangeMax: 9999 };
    const created = await createPuzzle({
      periodKey,
      difficulty: 'easy',
      promptKey: 'puzzles.hash_prefix.prompt',
      params,
      answer,
      rewardHp: PUZZLE_REWARD_HP,
      rewardXp: PUZZLE_REWARD_XP,
    });
    expect(created.statusCode, created.body).toBe(201);
    expectNoAnswerLeak(created.json(), answer);
    const puzzle = created.json().puzzle;
    expect(puzzle).toMatchObject({
      periodKey,
      difficulty: 'easy',
      promptKey: 'puzzles.hash_prefix.prompt',
      params,
      rewardHp: PUZZLE_REWARD_HP,
      rewardXp: PUZZLE_REWARD_XP,
      enabled: true,
      attemptCount: 0,
      solvedCount: 0,
    });
    const [row] = await ctx.bundle.db.select().from(puzzleDefinitions).where(eq(puzzleDefinitions.id, puzzle.id));
    expect(row!.answerHash).toBe(hash);
    expect(Object.keys(row!)).not.toContain('answer');
    expect(JSON.stringify(row!)).not.toContain(`"${answer}"`);
    const audits = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.puzzle.created'));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actorType: 'admin', targetType: 'puzzle', targetId: puzzle.id });
    expect(audits[0]!.meta).toMatchObject({ periodKey, promptKey: 'puzzles.hash_prefix.prompt', rewardHp: PUZZLE_REWARD_HP, rewardXp: PUZZLE_REWARD_XP, enabled: true });
    expect(JSON.stringify(audits[0]!.meta)).not.toContain('"answer"');
    expect(JSON.stringify(audits[0]!.meta)).not.toContain(`"${answer}"`);

    // 重复 period 409
    const dup = await createPuzzle({ periodKey, promptKey: 'puzzles.hash_prefix.prompt', answer: '43' });
    expect(dup.statusCode).toBe(409);
    // 缺省 params 由服务端按答案哈希派生前缀；默认奖励为固定常量
    const derived = await createPuzzle({ periodKey: '2030-01-02', promptKey: 'puzzles.hash_prefix.prompt', answer: '7' });
    expect(derived.statusCode, derived.body).toBe(201);
    expect(derived.json().puzzle.params).toEqual({
      algorithm: 'sha256-prefix-v1',
      salt: '2030-01-02',
      prefix: answerHashFor('2030-01-02', '7').slice(0, 3),
      rangeMin: 0,
      rangeMax: 9999,
    });
    expect(derived.json().puzzle).toMatchObject({ rewardHp: PUZZLE_REWARD_HP, rewardXp: PUZZLE_REWARD_XP, enabled: true, difficulty: 'normal' });

    // 参数校验失败 400
    for (const body of [
      { periodKey: '2030-01-03', promptKey: 'puzzles.hash_prefix.prompt', answer: 'abc' },
      { periodKey: '2030-01-03', promptKey: 'puzzles.hash_prefix.prompt', answer: '10000' },
      { periodKey: '2030-01-03', promptKey: 'puzzles.hash_prefix.prompt', answer: '1', rewardHp: -1 },
      { periodKey: '2030-01-03', promptKey: 'puzzles.hash_prefix.prompt', answer: '1', rewardXp: 101 },
      { periodKey: '2030-01-03', promptKey: 'puzzles.hash_prefix.prompt', answer: '1', odds: 5 },
      { periodKey: '2030-01-03', promptKey: 'puzzles.hash_prefix.prompt', answer: '1', difficulty: 'insane' },
      { periodKey: '2030-01-03', promptKey: '', answer: '1' },
      { periodKey: 'bad-date', promptKey: 'puzzles.hash_prefix.prompt', answer: '1' },
      { periodKey: '2030-01-03', promptKey: 'puzzles.hash_prefix.prompt', answer: '1', params: { ...params, salt: '2030-01-04' } },
      { periodKey: '2030-01-03', promptKey: 'puzzles.hash_prefix.prompt', answer: '1', params: { ...params, prefix: '000' } },
      { periodKey: '2030-01-03', promptKey: 'puzzles.hash_prefix.prompt', answer: '1', params: { ...params, rangeMin: 500, rangeMax: 100 } },
    ]) {
      const bad = await createPuzzle(body as Record<string, unknown>);
      expect(bad.statusCode, JSON.stringify(body)).toBe(400);
      assertErrorShape(bad.json(), 'VALIDATION_ERROR');
    }

    // viewer 可读不可写，写拒绝落审计；用户 token 跨身份 401；未登录 401
    const listViewer = await call('GET', '/api/admin/puzzles', viewerToken);
    expect(listViewer.statusCode).toBe(200);
    expectNoAnswerLeak(listViewer.json());
    const items = listViewer.json().items as Array<Record<string, unknown>>;
    const todayItem = items.find((item) => item.id === todayPuzzleId);
    expect(todayItem).toMatchObject({ periodKey: todayPeriodKey, enabled: true });
    // bob 5 次错误、alice 2 次（1 错 1 对）、dave 1 次对、erin 4 次错
    expect(todayItem!.attemptCount).toBe(12);
    expect(todayItem!.solvedCount).toBe(2);
    expect(items.find((item) => item.id === puzzle.id)).toMatchObject({ attemptCount: 0, solvedCount: 0 });

    const viewerCreate = await createPuzzle({ periodKey: '2030-01-05', promptKey: 'puzzles.hash_prefix.prompt', answer: '5' }, viewerToken);
    expect(viewerCreate.statusCode).toBe(403);
    assertErrorShape(viewerCreate.json(), 'ADMIN_FORBIDDEN');
    const viewerPatch = await call('PATCH', `/api/admin/puzzles/${puzzle.id}`, viewerToken, { enabled: false });
    expect(viewerPatch.statusCode).toBe(403);
    assertErrorShape(viewerPatch.json(), 'ADMIN_FORBIDDEN');
    const deniedAudits = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.puzzle.write_denied'));
    expect(deniedAudits).toHaveLength(2);
    expect(deniedAudits.every((a) => (a.meta as Record<string, unknown>).role === 'viewer')).toBe(true);

    expect((await call('GET', '/api/admin/puzzles', alice.token)).statusCode).toBe(401);
    expect((await createPuzzle({ periodKey: '2030-01-06', promptKey: 'puzzles.hash_prefix.prompt', answer: '6' }, alice.token)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/puzzles')).statusCode).toBe(401);

    // PATCH enabled：审计 before/after；未知 404；非法 body/uuid 400
    const patched = await call('PATCH', `/api/admin/puzzles/${puzzle.id}`, adminToken, { enabled: false });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().puzzle).toMatchObject({ id: puzzle.id, enabled: false });
    expectNoAnswerLeak(patched.json());
    const patchAudits = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.puzzle.enabled_changed'));
    expect(patchAudits).toHaveLength(1);
    expect(patchAudits[0]).toMatchObject({ targetType: 'puzzle', targetId: puzzle.id });
    expect(patchAudits[0]!.meta).toMatchObject({ periodKey, before: { enabled: true }, after: { enabled: false } });
    // 禁用后的题目不可提交
    const disabledSubmit = await submit(alice.token, puzzle.id, answer);
    expect(disabledSubmit.statusCode).toBe(404);
    assertErrorShape(disabledSubmit.json(), 'PUZZLE_NOT_FOUND');
    expect((await call('PATCH', '/api/admin/puzzles/00000000-0000-4000-8000-000000000000', adminToken, { enabled: true })).statusCode).toBe(404);
    expect((await call('PATCH', '/api/admin/puzzles/not-a-uuid', adminToken, { enabled: true })).statusCode).toBe(400);
    expect((await call('PATCH', `/api/admin/puzzles/${puzzle.id}`, adminToken, { enabled: 'yes' })).statusCode).toBe(400);
    expect((await call('PATCH', `/api/admin/puzzles/${puzzle.id}`, adminToken, { enabled: true, extra: 1 })).statusCode).toBe(400);
    // operator 也可写
    const reenabled = await call('PATCH', `/api/admin/puzzles/${puzzle.id}`, operatorToken, { enabled: true });
    expect(reenabled.statusCode).toBe(200);
    expect(reenabled.json().puzzle.enabled).toBe(true);

    // 今日题目被禁用后 GET today / submit 均 404；恢复
    expect((await call('PATCH', `/api/admin/puzzles/${todayPuzzleId}`, adminToken, { enabled: false })).statusCode).toBe(200);
    const todayDisabled = await call('GET', '/api/puzzles/today', alice.token);
    expect(todayDisabled.statusCode).toBe(404);
    assertErrorShape(todayDisabled.json(), 'PUZZLE_NOT_FOUND');
    expect((await submit(alice.token, todayPuzzleId, todayAnswer)).statusCode).toBe(404);
    expect((await call('PATCH', `/api/admin/puzzles/${todayPuzzleId}`, adminToken, { enabled: true })).statusCode).toBe(200);
    expect((await call('GET', '/api/puzzles/today', alice.token)).statusCode).toBe(200);
  });

  it('提交限流：同一用户 60 秒内超过 20 次跨题提交返回 429 RATE_LIMITED', async () => {
    const puzzleIds: string[] = [];
    for (let i = 1; i <= 6; i++) {
      const periodKey = `2031-01-0${i}`;
      const created = await createPuzzle({ periodKey, promptKey: 'puzzles.hash_prefix.prompt', answer: '1' });
      expect(created.statusCode, created.body).toBe(201);
      puzzleIds.push(created.json().puzzle.id);
    }
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 4; j++) {
        const res = await submit(frank.token, puzzleIds[i]!, '2');
        expect(res.statusCode, res.body).toBe(200);
        expect(res.json()).toMatchObject({ correct: false });
      }
    }
    const limited = await submit(frank.token, puzzleIds[5]!, '2');
    expect(limited.statusCode).toBe(429);
    assertErrorShape(limited.json(), 'RATE_LIMITED');
  });
});
