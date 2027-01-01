import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { featureFlags, gameModules, pointLedger } from '@hash-play/database';
import { ruleDefinition, type GameCode } from '@hash-play/game-engine';
import { getDailyPeriodKey } from '@hash-play/point-engine';
import type { FeaturedTodayResponse } from '@hash-play/shared-types';
import {
  FEATURED_BONUS_REASON,
  applyFeaturedBonusTx,
  getFeaturedToday,
  listPlayableGameCodes,
  pickFeaturedGameCode,
} from '../apps/api/src/services/featured';
import {
  assertErrorShape,
  authHeader,
  createTestApp,
  loginTelegram,
  type AuthedUser,
  type TestContext,
} from './helpers';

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

function expectCleanPayload(body: unknown) {
  const keys = new Set(collectKeys(body).map((k) => k.toLowerCase()));
  for (const key of [
    'telegramid',
    'telegram_id',
    'username',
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
  expect(JSON.stringify(body)).not.toMatch(FORBIDDEN_TEXT);
}

function expectedFeatured(codes: readonly string[], date: string): string | null {
  if (codes.length === 0) return null;
  const digest = createHash('sha256').update(`featured:${date}`).digest();
  return codes[digest[0]! % codes.length]!;
}

describe('V1.1 M5.2 今日精选（M5-B07，v11.featured）', () => {
  let ctx: TestContext;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let carol: AuthedUser;
  let erin: AuthedUser;
  let dave: AuthedUser;
  let nextTelegramId = 1540001;
  const DEFAULT_PLAYABLE = ['parity', 'high-low', 'lucky-number'];

  const newUser = (name: string) => {
    const id = nextTelegramId++;
    return { id, username: `${name}${id}`, first_name: `User${id}` };
  };

  const call = (method: 'GET' | 'POST', url: string, token?: string, payload?: object) =>
    ctx.bundle.app.inject({
      method,
      url,
      headers: token ? authHeader(token) : {},
      ...(payload === undefined ? {} : { payload }),
    });

  async function setFlag(key: string, enabled: boolean) {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, key));
  }

  async function playFeatured(token: string, gameCode: string, idempotencyKey?: string) {
    const res = await call('POST', `/api/games/${gameCode}/play`, token, {
      option: ruleDefinition(gameCode as GameCode).options[0],
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as { round: { id: string; gameCode: string }; nextCommitment: { serverSeedHash: string } };
  }

  async function featuredBonusRows(userId: string) {
    const rows = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, userId));
    return rows.filter((row) => row.reason === FEATURED_BONUS_REASON);
  }

  async function allLedgerRows(userId: string) {
    return ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, userId));
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await loginTelegram(ctx, newUser('fa'));
    bob = await loginTelegram(ctx, newUser('fb'));
    carol = await loginTelegram(ctx, newUser('fc'));
    erin = await loginTelegram(ctx, newUser('fe'));
    dave = await loginTelegram(ctx, newUser('fd'));
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('默认关闭：GET /api/featured/today 未登录 401、flag 关 403 FEATURE_DISABLED；既有结算不写 featured_bonus', async () => {
    expect((await call('GET', '/api/featured/today')).statusCode).toBe(401);
    const disabled = await call('GET', '/api/featured/today', alice.token);
    expect(disabled.statusCode).toBe(403);
    assertErrorShape(disabled.json(), 'FEATURE_DISABLED');

    // 既有玩法结算与 V1.0 一致：仅 game_complete（+1 HP / +2 XP），无 featured_bonus
    await call('GET', '/api/games/commitment', alice.token);
    const played = await playFeatured(alice.token, 'parity');
    expect(Object.keys(played).sort()).toEqual(['nextCommitment', 'round']);
    const rows = await allLedgerRows(alice.userId);
    expect(rows.filter((row) => row.reason === FEATURED_BONUS_REASON)).toEqual([]);
    expect(rows.filter((row) => row.reason === 'game_complete').map((r) => [r.currency, r.delta]).sort()).toEqual([
      ['HP', 1],
      ['XP', 2],
    ]);
  });

  it('开启后：GET 返回确定性今日精选（sha256 首字节取模）、固定 1/2 奖励、completedToday=false；无敏感字段', async () => {
    await setFlag('v11.featured', true);
    expect((await call('GET', '/api/featured/today')).statusCode).toBe(401);

    const res = await call('GET', '/api/featured/today', bob.token);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json() as FeaturedTodayResponse;
    expect(body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.date).toBe(getDailyPeriodKey(new Date()));
    expect(DEFAULT_PLAYABLE).toContain(body.gameCode);
    expect(body.gameCode).toBe(expectedFeatured(DEFAULT_PLAYABLE, body.date));
    expect(body.bonusHp).toBe(1);
    expect(body.bonusXp).toBe(2);
    expect(body.completedToday).toBe(false);
    expect(Object.keys(body).sort()).toEqual(['bonusHp', 'bonusXp', 'completedToday', 'date', 'gameCode']);
    expectCleanPayload(body);

    // 同一天多次请求确定一致
    const again = (await call('GET', '/api/featured/today', bob.token)).json() as FeaturedTodayResponse;
    expect(again).toEqual(body);
    const asCarol = (await call('GET', '/api/featured/today', carol.token)).json() as FeaturedTodayResponse;
    expect(asCarol.gameCode).toBe(body.gameCode);
  });

  it('轮换纯函数与服务：同日跨调用一致、跨日切换、无可用玩法返回 null；仅启用且可玩玩法参与', async () => {
    expect(pickFeaturedGameCode([], '2027-01-01')).toBeNull();
    const codes = DEFAULT_PLAYABLE;
    for (let day = 1; day <= 31; day++) {
      const dateKey = `2027-01-${String(day).padStart(2, '0')}`;
      const picked = pickFeaturedGameCode(codes, dateKey);
      expect(picked).toBe(expectedFeatured(codes, dateKey));
      expect(pickFeaturedGameCode(codes, dateKey)).toBe(picked);
    }
    // 连续 31 天内必然出现跨日切换（不同日期映射到不同玩法）
    const monthPicks = new Set(
      Array.from({ length: 31 }, (_, i) => pickFeaturedGameCode(codes, `2027-01-${String(i + 1).padStart(2, '0')}`)),
    );
    expect(monthPicks.size).toBeGreaterThan(1);

    // 服务层跨日：找到与今天结果不同的日期，验证其返回对应玩法
    const today = new Date();
    const todayResult = await getFeaturedToday(ctx.bundle.db, carol.userId, today);
    let otherDate: Date | null = null;
    let otherExpected: string | null = null;
    for (let offset = 1; offset <= 10; offset++) {
      const candidate = new Date(today.getTime() + offset * 24 * 60 * 60 * 1000);
      const key = getDailyPeriodKey(candidate);
      const exp = expectedFeatured(DEFAULT_PLAYABLE, key);
      if (exp !== todayResult.gameCode) {
        otherDate = candidate;
        otherExpected = exp;
        break;
      }
    }
    expect(otherDate).not.toBeNull();
    const otherResult = await getFeaturedToday(ctx.bundle.db, carol.userId, otherDate!);
    expect(otherResult.date).toBe(getDailyPeriodKey(otherDate!));
    expect(otherResult.gameCode).toBe(otherExpected);
    expect(otherResult.completedToday).toBe(false);

    // 仅启用且可玩玩法参与：hash-color 模块开但对应 flag 关 → 不可玩；两者都开 → 进入候选
    expect(await listPlayableGameCodes(ctx.bundle.db)).toEqual(DEFAULT_PLAYABLE);
    await ctx.bundle.db.update(gameModules).set({ enabled: true }).where(eq(gameModules.code, 'hash-color'));
    expect(await listPlayableGameCodes(ctx.bundle.db)).toEqual(DEFAULT_PLAYABLE);
    await setFlag('v04.hash_color', true);
    expect(await listPlayableGameCodes(ctx.bundle.db)).toEqual([...DEFAULT_PLAYABLE, 'hash-color']);
    await setFlag('v04.hash_color', false);
    await ctx.bundle.db.update(gameModules).set({ enabled: false }).where(eq(gameModules.code, 'hash-color'));
    expect(await listPlayableGameCodes(ctx.bundle.db)).toEqual(DEFAULT_PLAYABLE);
  });

  it('当日首次结算精选玩法：后置固定 +1 HP / +2 XP（幂等键 featured:<date>:<uid>:HP|XP，每日 1 次）；不改既有结算与响应字段', async () => {
    await setFlag('v11.featured', true);
    const today = (await call('GET', '/api/featured/today', alice.token)).json() as FeaturedTodayResponse;
    const featured = today.gameCode!;
    const otherGame = DEFAULT_PLAYABLE.find((c) => c !== featured)!;

    // alice 已有 1 局 parity（flag 关闭期间）：无 featured_bonus；若今日精选恰为 parity 也未被计入
    expect(await featuredBonusRows(alice.userId)).toEqual([]);

    await call('GET', '/api/games/commitment', alice.token);
    // 非精选玩法：不发精选奖励（若今日精选恰为 parity 则改用其他玩法 played 先？直接用非精选玩法）
    const otherPlay = await playFeatured(alice.token, otherGame);
    expect(Object.keys(otherPlay).sort()).toEqual(['nextCommitment', 'round']); // play 响应字段语义不变
    expect(await featuredBonusRows(alice.userId)).toEqual([]);

    // 精选玩法首局：额外 +1 HP / +2 XP
    const first = await playFeatured(alice.token, featured);
    expect(Object.keys(first).sort()).toEqual(['nextCommitment', 'round']);
    const bonuses = await featuredBonusRows(alice.userId);
    expect(bonuses).toHaveLength(2);
    const hpRow = bonuses.find((row) => row.currency === 'HP')!;
    const xpRow = bonuses.find((row) => row.currency === 'XP')!;
    expect(hpRow).toMatchObject({
      delta: 1,
      reason: 'featured_bonus',
      refType: 'featured',
      refId: today.date,
      idempotencyKey: `featured:${today.date}:${alice.userId}:HP`,
    });
    expect(xpRow).toMatchObject({
      delta: 2,
      reason: 'featured_bonus',
      refType: 'featured',
      refId: today.date,
      idempotencyKey: `featured:${today.date}:${alice.userId}:XP`,
    });

    // 既有 game_complete 仍正常发放（不被替代）：alice 共 3 局 → 3 条 game_complete HP + 3 条 XP
    const all = await allLedgerRows(alice.userId);
    expect(all.filter((row) => row.reason === 'game_complete' && row.currency === 'HP')).toHaveLength(3);
    expect(all.filter((row) => row.reason === 'game_complete' && row.currency === 'XP')).toHaveLength(3);

    // 积分账户：3 局 game_complete(+1 HP/+2 XP) + 精选(+1 HP/+2 XP) = 4 HP / 8 XP
    const points = (await call('GET', '/api/points/me', alice.token)).json() as { hp: number; xp: number };
    expect(points).toMatchObject({ hp: 4, xp: 8 });

    // completedToday=true
    const after = (await call('GET', '/api/featured/today', alice.token)).json() as FeaturedTodayResponse;
    expect(after.completedToday).toBe(true);
    expect(after.gameCode).toBe(featured);

    // 同日再次完成精选玩法：不再重复发放 featured_bonus（仍为 2 条），game_complete 照常
    await playFeatured(alice.token, featured);
    expect(await featuredBonusRows(alice.userId)).toHaveLength(2);

    // 既有复算/验证不受影响
    const verify = await call('GET', `/api/games/rounds/${first.round.id}/verify`, alice.token);
    expect(verify.statusCode).toBe(200);
    expect(verify.json()).toMatchObject({ valid: true, hashMatches: true, rollMatches: true, resultMatches: true });
  });

  it('并发同用户只发 1 次；不同用户各得 1 次；不改变既有 game_complete 日限（日限已达仍发精选后置奖励）', async () => {
    await setFlag('v11.featured', true);
    const today = (await call('GET', '/api/featured/today', bob.token)).json() as FeaturedTodayResponse;
    const featured = today.gameCode!;

    await call('GET', '/api/games/commitment', bob.token);
    const results = await Promise.all([
      call('POST', `/api/games/${featured}/play`, bob.token, {
        option: ruleDefinition(featured as GameCode).options[0],
        idempotencyKey: 'bob-concurrent-1',
      }),
      call('POST', `/api/games/${featured}/play`, bob.token, {
        option: ruleDefinition(featured as GameCode).options[1],
        idempotencyKey: 'bob-concurrent-2',
      }),
    ]);
    for (const res of results) expect(res.statusCode, res.body).toBe(200);
    expect(new Set(results.map((r) => r.json().round.id)).size).toBe(2);
    const bobBonuses = await featuredBonusRows(bob.userId);
    expect(bobBonuses).toHaveLength(2);
    expect(bobBonuses.filter((r) => r.currency === 'HP').map((r) => r.delta)).toEqual([1]);
    expect(bobBonuses.filter((r) => r.currency === 'XP').map((r) => r.delta)).toEqual([2]);

    // carol 独立获得自己的 1 次日奖励
    await call('GET', '/api/games/commitment', carol.token);
    await playFeatured(carol.token, featured);
    expect(await featuredBonusRows(carol.userId)).toHaveLength(2);

    // erin：当天 game_complete 日限（5 次）已满 → 精选玩法仍发后置固定 +1 HP / +2 XP，且不新增 game_complete
    const now = new Date();
    for (let i = 0; i < 5; i++) {
      for (const [currency, delta] of [
        ['HP', 1],
        ['XP', 2],
      ] as const) {
        await ctx.bundle.db.insert(pointLedger).values({
          userId: erin.userId,
          currency,
          delta,
          reason: 'game_complete',
          refType: 'game_round',
          refId: `pre-limit-${i}`,
          idempotencyKey: `pre-limit:${i}:${currency}`,
          createdAt: now,
        });
      }
    }
    await call('GET', '/api/games/commitment', erin.token);
    await playFeatured(erin.token, featured);
    const erinRows = await allLedgerRows(erin.userId);
    expect(erinRows.filter((r) => r.reason === 'game_complete' && r.currency === 'HP')).toHaveLength(5);
    expect(erinRows.filter((r) => r.reason === 'game_complete' && r.currency === 'XP')).toHaveLength(5);
    expect(erinRows.filter((r) => r.reason === 'featured_bonus').map((r) => [r.currency, r.delta]).sort()).toEqual([
      ['HP', 1],
      ['XP', 2],
    ]);

    // 服务层直接调用幂等：applyFeaturedBonusTx 第二次返回 granted=false
    const again = await ctx.bundle.db.transaction((tx) =>
      applyFeaturedBonusTx(tx as unknown as typeof ctx.bundle.db, erin.userId, featured, now),
    );
    expect(again).toMatchObject({ granted: false, date: today.date, gameCode: featured, hp: 0, xp: 0 });
    expect(await featuredBonusRows(erin.userId)).toHaveLength(2);
  });

  it('无可用玩法返回 gameCode: null；关闭 flag 后 403 且新增结算不发精选奖励', async () => {
    await setFlag('v11.featured', true);
    const before = (await call('GET', '/api/featured/today', alice.token)).json() as FeaturedTodayResponse;
    expect(before.gameCode).not.toBeNull();
    expect(before.completedToday).toBe(true);

    // 全部玩法模块停用 → 无可用玩法
    await ctx.bundle.db.update(gameModules).set({ enabled: false });
    try {
      const none = await call('GET', '/api/featured/today', alice.token);
      expect(none.statusCode, none.body).toBe(200);
      expect(none.json()).toEqual({
        date: before.date,
        gameCode: null,
        bonusHp: 1,
        bonusXp: 2,
        completedToday: false,
      });
    } finally {
      await ctx.bundle.db.update(gameModules).set({ enabled: false }).where(eq(gameModules.code, 'hash-color'));
      await ctx.bundle.db.update(gameModules).set({ enabled: false }).where(eq(gameModules.code, 'lucky-wheel'));
      await ctx.bundle.db.update(gameModules).set({ enabled: false }).where(eq(gameModules.code, 'hash-flip'));
      await ctx.bundle.db.update(gameModules).set({ enabled: false }).where(eq(gameModules.code, 'hash-racing'));
      await ctx.bundle.db
        .update(gameModules)
        .set({ enabled: true })
        .where(eq(gameModules.code, 'parity'));
      await ctx.bundle.db.update(gameModules).set({ enabled: true }).where(eq(gameModules.code, 'high-low'));
      await ctx.bundle.db
        .update(gameModules)
        .set({ enabled: true })
        .where(eq(gameModules.code, 'lucky-number'));
    }

    // 再次关闭 flag：403；dave 玩今日精选玩法不发 featured_bonus
    const featured = before.gameCode!;
    await setFlag('v11.featured', false);
    const disabled = await call('GET', '/api/featured/today', dave.token);
    expect(disabled.statusCode).toBe(403);
    assertErrorShape(disabled.json(), 'FEATURE_DISABLED');
    await call('GET', '/api/games/commitment', dave.token);
    await playFeatured(dave.token, featured);
    expect(await featuredBonusRows(dave.userId)).toEqual([]);
    const rows = await allLedgerRows(dave.userId);
    expect(rows.filter((r) => r.reason === 'game_complete').map((r) => [r.currency, r.delta]).sort()).toEqual([
      ['HP', 1],
      ['XP', 2],
    ]);
  });
});
