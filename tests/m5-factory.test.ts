import { createHash, createHmac, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  admins,
  auditLogs,
  featureFlags,
  gameFactoryDrafts,
  gameModules,
  gameRuleVersions,
  gameRounds,
} from '@hash-play/database';
import { DERIVATION, GAME_CODES, commitment, deriveRoll } from '@hash-play/game-engine';
import {
  FACTORY_TEMPLATE_TYPES,
  type FactoryRangeSplitMultiSegment,
  type FactoryTemplateType,
} from '@hash-play/shared-types';
import {
  SIMULATION_SAMPLES,
  factoryOutcomeFor,
  validateFactoryConfig,
  type FactoryOutcomeSpec,
} from '../apps/api/src/services/factory';
import { FACTORY_TEMPLATE_LABELS, parseFactoryRanges } from '../apps/admin/src/lib/v10';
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

const FORBIDDEN_TEXT = /提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/;
const FORBIDDEN_KEYS = ['weight', 'weights', 'probability', 'probabilities', 'hitrate', 'odds', 'bet', 'payout', 'stake', 'wager', 'deposit', 'withdraw', 'transfer'];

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

function expectNoGamblingKeys(value: unknown, label: string) {
  const keys = new Set(collectKeys(value).map((k) => k.toLowerCase()));
  for (const key of FORBIDDEN_KEYS) {
    expect(keys.has(key), `${label}: unexpected key ${key}`).toBe(false);
  }
  expect(JSON.stringify(value)).not.toMatch(FORBIDDEN_TEXT);
}

const MULTI_RANGES: FactoryRangeSplitMultiSegment[] = [
  { start: 0, end: 2000, option: 'a' },
  { start: 2000, end: 5000, option: 'b' },
  { start: 5000, end: 7000, option: 'a' },
  { start: 7000, end: 10000, option: 'b' },
];

function expectedOutcomeByIntervals(ranges: FactoryRangeSplitMultiSegment[], roll: number): string | null {
  for (const segment of ranges) {
    if (roll >= segment.start && roll < segment.end) return segment.option;
  }
  return null;
}

describe('M5-B11 游戏工厂白名单模板扩展：range_split_multi（多区间分割，受 v10.factory，默认停用）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let adminId: string;
  let operatorId: string;
  let player: AuthedUser;
  let publishedCode: string;

  const call = (
    method: 'GET' | 'POST',
    url: string,
    token?: string,
    payload?: unknown,
  ) =>
    ctx.bundle.app.inject({
      method,
      url,
      headers: token ? authHeader(token) : {},
      ...(payload === undefined ? {} : { payload: payload as object }),
    });

  async function setFlag(enabled: boolean): Promise<void> {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v10.factory'));
  }

  async function auditActions(action: string) {
    return ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, action));
  }

  const createDraft = (token: string, body: Record<string, unknown>) =>
    call('POST', '/api/admin/factory/drafts', token, body);

  beforeAll(async () => {
    ctx = await createTestApp();
    const login = await call('POST', '/api/admin/login', undefined, {
      username: TEST_ADMIN_USERNAME,
      password: TEST_ADMIN_PASSWORD,
    });
    expect(login.statusCode, login.body).toBe(200);
    adminToken = login.json().token;
    const [root] = await ctx.bundle.db.select().from(admins).where(eq(admins.username, TEST_ADMIN_USERNAME));
    adminId = root!.id;
    for (const role of ['operator', 'viewer'] as const) {
      const username = `m5b11_${role}`;
      await ctx.bundle.db
        .insert(admins)
        .values({ username, role, passwordHash: root!.passwordHash })
        .onConflictDoNothing();
      const res = await ctx.bundle.app.inject({
        method: 'POST',
        url: '/api/admin/login',
        payload: { username, password: TEST_ADMIN_PASSWORD },
      });
      expect(res.statusCode, res.body).toBe(200);
      if (role === 'operator') {
        operatorToken = res.json().token;
        const [row] = await ctx.bundle.db.select().from(admins).where(eq(admins.username, username));
        operatorId = row!.id;
      } else {
        viewerToken = res.json().token;
      }
    }
    player = await loginTelegram(ctx, { id: 641001, username: 'm5b11player', first_name: 'M5B11' });
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('契约：FACTORY_TEMPLATE_TYPES 追加 range_split_multi（既有 4 种顺序不变）；管理员标签与区间解析辅助；1000 样本常量', () => {
    expect([...FACTORY_TEMPLATE_TYPES]).toEqual([
      'mod_bucket',
      'range_split',
      'wheel_sector',
      'coin_flip',
      'range_split_multi',
    ]);
    expect(FACTORY_TEMPLATE_LABELS).toEqual({
      mod_bucket: '模数分桶',
      range_split: '区间分割',
      wheel_sector: '扇区转盘',
      coin_flip: '正反翻牌',
      range_split_multi: '多区间分割',
    });
    expect(SIMULATION_SAMPLES).toBe(1000);

    // 管理端区间文本解析：`start-end:option`，支持中英文逗号/换行
    expect(
      parseFactoryRanges('0-2000:a, 2000-5000:b，5000-7000:a\n7000-10000:b'),
    ).toEqual(MULTI_RANGES);
    // 非法项原样透传（NaN/非法令牌）→ 后端以 400 拒绝，不在前端静默丢弃
    const malformed = parseFactoryRanges('abc');
    expect(malformed).toHaveLength(1);
    expect(Number.isNaN(malformed[0]!.start)).toBe(true);
    expect(Number.isNaN(malformed[0]!.end)).toBe(true);
    expect(malformed[0]!.option).toBe('abc');
  });

  it('flag 默认关闭：全部工厂接口 403 FEATURE_DISABLED；未登录/用户 token 401', async () => {
    await setFlag(false);
    const body = {
      gameCode: 'factory_multi_off',
      templateType: 'range_split_multi',
      params: { options: ['a', 'b'], ranges: MULTI_RANGES },
    };
    const fakeId = '00000000-0000-4000-8000-000000000000';
    for (const [method, url, payload] of [
      ['GET', '/api/admin/factory/drafts', undefined],
      ['POST', '/api/admin/factory/drafts', body],
      ['POST', `/api/admin/factory/drafts/${fakeId}/validate`, {}],
      ['POST', `/api/admin/factory/drafts/${fakeId}/publish`, {}],
    ] as const) {
      const disabled = await call(method, url, adminToken, payload as object | undefined);
      expect(disabled.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(disabled.json(), 'FEATURE_DISABLED');
      expect((await call(method, url, undefined, payload as object | undefined)).statusCode).toBe(401);
      expect((await call(method, url, player.token, payload as object | undefined)).statusCode).toBe(401);
    }
    await setFlag(true);
  });

  it('校验严格：.strict() 拒绝权重/概率/押注/脚本/多余字段；拒绝重叠、空隙、越界、未声明或不可达选项（400 FACTORY_CONFIG_INVALID）', async () => {
    await setFlag(true);
    const baseParams = { options: ['a', 'b'], ranges: MULTI_RANGES };
    const badBodies: Array<[string, unknown, string[]?]> = [
      ['params 权重字段', { gameCode: 'factory_multi_bad', templateType: 'range_split_multi', params: { ...baseParams, weights: [1, 2] } }],
      ['params 概率字段', { gameCode: 'factory_multi_bad', templateType: 'range_split_multi', params: { ...baseParams, probability: 50 } }],
      ['params 赔率字段', { gameCode: 'factory_multi_bad', templateType: 'range_split_multi', params: { ...baseParams, odds: 2.5 } }],
      ['params 押注字段', { gameCode: 'factory_multi_bad', templateType: 'range_split_multi', params: { ...baseParams, bet: 100 } }],
      ['params payout 字段', { gameCode: 'factory_multi_bad', templateType: 'range_split_multi', params: { ...baseParams, payout: 2 } }],
      ['params script 字段', { gameCode: 'factory_multi_bad', templateType: 'range_split_multi', params: { ...baseParams, script: 'alert(1)' } }],
      [
        '区间段含权重字段',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 0, end: 10000, option: 'a', weight: 1 }, { start: 0, end: 10000, option: 'b' }] },
        },
      ],
      [
        '区间段含概率字段',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 0, end: 5000, option: 'a', probability: 50 }, { start: 5000, end: 10000, option: 'b' }] },
        },
      ],
      [
        '区间重叠',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 0, end: 4000, option: 'a' }, { start: 3000, end: 10000, option: 'b' }] },
        },
      ],
      [
        '区间空隙',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 0, end: 3000, option: 'a' }, { start: 3001, end: 10000, option: 'b' }] },
        },
      ],
      [
        '未从 0 开始',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 1, end: 5000, option: 'a' }, { start: 5000, end: 10000, option: 'b' }] },
        },
      ],
      [
        '未覆盖到 10000',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 0, end: 5000, option: 'a' }, { start: 5000, end: 9999, option: 'b' }] },
        },
      ],
      [
        'start 等于 end',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 0, end: 5000, option: 'a' }, { start: 5000, end: 5000, option: 'b' }, { start: 5000, end: 10000, option: 'b' }] },
        },
      ],
      [
        'start 大于 end',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 0, end: 6000, option: 'a' }, { start: 5500, end: 5000, option: 'b' }] },
        },
      ],
      [
        '区间 option 未在 options 声明',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 0, end: 5000, option: 'mid' }, { start: 5000, end: 10000, option: 'b' }] },
        },
      ],
      [
        '声明选项不可达',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b', 'c'], ranges: MULTI_RANGES },
        },
      ],
      [
        'options 重复',
        { gameCode: 'factory_multi_bad', templateType: 'range_split_multi', params: { options: ['a', 'a'], ranges: MULTI_RANGES } },
      ],
      [
        'options 少于 2 个',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a'], ranges: [{ start: 0, end: 10000, option: 'a' }] },
        },
      ],
      [
        'ranges 少于 2 段',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 0, end: 10000, option: 'a' }] },
        },
      ],
      [
        'start 越界（-1）',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: -1, end: 5000, option: 'a' }, { start: 5000, end: 10000, option: 'b' }] },
        },
      ],
      [
        'end 越界（10001）',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 0, end: 5000, option: 'a' }, { start: 5000, end: 10001, option: 'b' }] },
        },
      ],
      [
        '非整数区间值',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 0, end: 5000.5, option: 'a' }, { start: 5000, end: 10000, option: 'b' }] },
        },
      ],
      [
        '非法令牌字符',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 0, end: 5000, option: 'bad option!' }, { start: 5000, end: 10000, option: 'b' }] },
        },
      ],
      [
        '脚本字符串选项',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: [{ start: 0, end: 5000, option: '<script>alert(1)</script>' }, { start: 5000, end: 10000, option: 'b' }] },
        },
      ],
      [
        '顶层多余字段',
        { gameCode: 'factory_multi_bad', templateType: 'range_split_multi', params: baseParams, script: 'alert(1)' },
      ],
      [
        'admin 表单非法区间文本',
        {
          gameCode: 'factory_multi_bad',
          templateType: 'range_split_multi',
          params: { options: ['a', 'b'], ranges: parseFactoryRanges('abc') },
        },
      ],
    ];
    for (const [label, payload] of badBodies) {
      const res = await createDraft(operatorToken, payload as Record<string, unknown>);
      expect(res.statusCode, label).toBe(400);
      assertErrorShape(res.json(), 'FACTORY_CONFIG_INVALID');
    }
    // 原型污染键：路由前 secure-json-parse 400 BAD_REQUEST 或服务层 FACTORY_CONFIG_INVALID，均拒绝
    const proto = await createDraft(operatorToken, {
      gameCode: 'factory_multi_bad',
      templateType: 'range_split_multi',
      params: JSON.parse('{"options":["a","b"],"ranges":[{"start":0,"end":10000,"option":"a"}],"__proto__":{"polluted":true}}'),
    } as Record<string, unknown>);
    expect(proto.statusCode).toBe(400);
    expect(['FACTORY_CONFIG_INVALID', 'BAD_REQUEST']).toContain(proto.json().code);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(await ctx.bundle.db.select().from(gameFactoryDrafts)).toEqual([]);
  });

  it('模拟与确定性：全量 0–9999 求值符合半开区间口径，单选项可跨多个互不相交区间，未排序输入规范化', () => {
    // 乱序输入：规范化后 ranges 按 start 升序
    const unsorted = [
      { start: 7000, end: 10000, option: 'b' },
      { start: 0, end: 2000, option: 'a' },
      { start: 5000, end: 7000, option: 'a' },
      { start: 2000, end: 5000, option: 'b' },
    ];
    const validated = validateFactoryConfig({
      gameCode: 'factory_multi_sim',
      templateType: 'range_split_multi',
      params: { options: ['a', 'b'], ranges: unsorted },
    });
    expect(validated.templateType).toBe('range_split_multi');
    expect(validated.options).toEqual(['a', 'b']);
    expect(validated.params.ranges).toEqual(MULTI_RANGES);
    expect(validated.sortOrder).toBe(100);
    expect(validated.version).toBe(1);

    const spec: FactoryOutcomeSpec = {
      templateType: 'range_split_multi',
      options: ['a', 'b'],
      ranges: MULTI_RANGES,
    };
    // 边界值（半开区间 [start, end)）
    const boundaries: Array<[number, string]> = [
      [0, 'a'],
      [1999, 'a'],
      [2000, 'b'],
      [4999, 'b'],
      [5000, 'a'],
      [6999, 'a'],
      [7000, 'b'],
      [9999, 'b'],
    ];
    for (const [roll, expected] of boundaries) {
      expect(factoryOutcomeFor(spec, roll), `roll ${roll}`).toBe(expected);
      expect(expectedOutcomeByIntervals(MULTI_RANGES, roll)).toBe(expected);
    }
    // 越界/非法 roll 返回 null（不产生未定义结果）
    for (const roll of [-1, 10000, 1.5, Number.NaN]) {
      expect(factoryOutcomeFor(spec, roll)).toBeNull();
    }

    // 全量 0–9999 复算：与独立区间查表一致，且统计符合区间长度（a: 2000+2000=4000，b: 3000+3000=6000）
    const counts: Record<string, number> = { a: 0, b: 0 };
    for (let roll = 0; roll <= 9999; roll += 1) {
      const outcome = factoryOutcomeFor(spec, roll);
      expect(outcome, `roll ${roll}`).toBe(expectedOutcomeByIntervals(MULTI_RANGES, roll));
      expect(outcome === 'a' || outcome === 'b').toBe(true);
      counts[outcome!] += 1;
    }
    expect(counts).toEqual({ a: 4000, b: 6000 });
    // 多区间特征：选项 a 由两段互不相交区间组成（直观体现与 range_split 的差异）
    const aRanges = MULTI_RANGES.filter((r) => r.option === 'a');
    expect(aRanges).toEqual([
      { start: 0, end: 2000, option: 'a' },
      { start: 5000, end: 7000, option: 'a' },
    ]);
    expect(aRanges[0]!.end).toBeLessThan(aRanges[1]!.start);

    // 既有模板口径未被触碰
    expect(
      factoryOutcomeFor({ templateType: 'mod_bucket', options: ['r0', 'r1', 'r2', 'r3'] }, 7),
    ).toBe('r3');
    expect(
      factoryOutcomeFor({ templateType: 'range_split', options: ['small', 'mid', 'big'], boundaries: [3000, 7000] }, 7000),
    ).toBe('big');
    expect(
      factoryOutcomeFor({ templateType: 'coin_flip', options: ['heads', 'tails'] }, 4999),
    ).toBe('heads');
    expect(
      factoryOutcomeFor({ templateType: 'coin_flip', options: ['heads', 'tails'] }, 5000),
    ).toBe('tails');
    expect(
      factoryOutcomeFor({ templateType: 'wheel_sector', options: ['s0', 's1', 's2'] }, 5),
    ).toBe('s2');
  });

  it('HTTP 全流程：operator 创建/校验（1000 样本审计）→ 仅 super_admin 发布 → 默认 enabled=false、快照规范化不可变、重复 409、零概率/押注字段', async () => {
    await setFlag(true);
    publishedCode = 'factory_multi_flow';
    // 输入乱序区间，验证草稿/快照规范化
    const unsorted = [
      { start: 7000, end: 10000, option: 'b' },
      { start: 0, end: 2000, option: 'a' },
      { start: 5000, end: 7000, option: 'a' },
      { start: 2000, end: 5000, option: 'b' },
    ];
    const created = await createDraft(operatorToken, {
      gameCode: publishedCode,
      templateType: 'range_split_multi',
      params: {
        options: ['a', 'b'],
        ranges: unsorted,
        nameKey: 'games.factory_multi_flow.name',
        summaryKey: 'games.factory_multi_flow.rules',
        sortOrder: 88,
        version: 2,
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json().draft).toMatchObject({
      gameCode: publishedCode,
      templateType: 'range_split_multi',
      status: 'draft',
      createdBy: operatorId,
      approvedBy: null,
      params: { options: ['a', 'b'], ranges: MULTI_RANGES },
    });
    const draftId = created.json().draft.id as string;
    expectNoGamblingKeys(created.json(), 'draft');

    // 未校验不可发布
    const early = await call('POST', `/api/admin/factory/drafts/${draftId}/publish`, adminToken, {});
    expect(early.statusCode).toBe(400);
    assertErrorShape(early.json(), 'FACTORY_CONFIG_INVALID');

    // operator 校验通过；审计含 templateType 与 simulationSamples: 1000
    const validated = await call('POST', `/api/admin/factory/drafts/${draftId}/validate`, operatorToken, {});
    expect(validated.statusCode, validated.body).toBe(200);
    expect(validated.json().draft.status).toBe('validated');
    const validatedAudits = (await auditActions('admin.factory.draft_validated')).filter((a) => a.targetId === draftId);
    expect(validatedAudits).toHaveLength(1);
    expect(validatedAudits[0]!.meta).toMatchObject({
      gameCode: publishedCode,
      templateType: 'range_split_multi',
      version: 2,
      options: ['a', 'b'],
      simulationSamples: 1000,
    });
    expectNoGamblingKeys(validatedAudits[0]!.meta, 'validated audit');

    // viewer / operator 发布均被拒并写拒绝审计
    for (const [token, role] of [
      [viewerToken, 'viewer'],
      [operatorToken, 'operator'],
    ] as const) {
      const denied = await call('POST', `/api/admin/factory/drafts/${draftId}/publish`, token, {});
      expect(denied.statusCode, role).toBe(403);
      assertErrorShape(denied.json(), 'ADMIN_FORBIDDEN');
    }
    const deniedAudits = (await auditActions('admin.factory.write_denied')).filter(
      (a) => a.targetId === draftId && (a.meta as { action?: string } | null)?.action === 'publish',
    );
    expect(deniedAudits.length).toBeGreaterThanOrEqual(2);

    // super_admin 发布：模块默认停用
    const published = await call('POST', `/api/admin/factory/drafts/${draftId}/publish`, adminToken, {});
    expect(published.statusCode, published.body).toBe(200);
    expect(published.json().draft).toMatchObject({ id: draftId, status: 'published', approvedBy: adminId });
    expect(published.json().module).toEqual({
      code: publishedCode,
      name: 'games.factory_multi_flow.name',
      enabled: false,
      rulesVersion: 2,
      sortOrder: 88,
    });
    const [moduleRow] = await ctx.bundle.db
      .select()
      .from(gameModules)
      .where(eq(gameModules.code, publishedCode));
    expect(moduleRow).toMatchObject({ enabled: false, rulesVersion: 2, sortOrder: 88 });

    const [ruleRow] = await ctx.bundle.db
      .select()
      .from(gameRuleVersions)
      .where(eq(gameRuleVersions.gameCode, publishedCode));
    expect(ruleRow!.version).toBe(2);
    const snapshot = ruleRow!.rulesJson as {
      derivation: string;
      templateType: string;
      options: string[];
      summaryKey: string;
      nameKey: string;
      templateParams: { options: string[]; ranges: FactoryRangeSplitMultiSegment[] };
    };
    expect(snapshot).toMatchObject({
      derivation: 'hmac-sha256-first8-mod10000-v1',
      templateType: 'range_split_multi',
      options: ['a', 'b'],
      summaryKey: 'games.factory_multi_flow.rules',
      nameKey: 'games.factory_multi_flow.name',
      templateParams: { options: ['a', 'b'], ranges: MULTI_RANGES },
    });
    expect(snapshot.derivation).toBe(DERIVATION);
    expectNoGamblingKeys(snapshot, 'snapshot');

    const publishedAudits = (await auditActions('admin.factory.published')).filter((a) => a.targetId === draftId);
    expect(publishedAudits).toHaveLength(1);
    expect(publishedAudits[0]!.meta).toMatchObject({
      gameCode: publishedCode,
      templateType: 'range_split_multi',
      version: 2,
      options: ['a', 'b'],
      sortOrder: 88,
      enabled: false,
    });
    expectNoGamblingKeys(publishedAudits[0]!.meta, 'published audit');

    // 规则快照不可变（game_history_immutable 触发器）
    await expect(
      ctx.bundle.db
        .update(gameRuleVersions)
        .set({ rulesJson: { tampered: true } })
        .where(eq(gameRuleVersions.gameCode, publishedCode)),
    ).rejects.toThrow();
    await expect(
      ctx.bundle.db.delete(gameRuleVersions).where(eq(gameRuleVersions.gameCode, publishedCode)),
    ).rejects.toThrow();

    // 同 gameCode 再次发布：409 FACTORY_MODULE_EXISTS
    const dup = await createDraft(adminToken, {
      gameCode: publishedCode,
      templateType: 'range_split_multi',
      params: { options: ['a', 'b'], ranges: MULTI_RANGES },
    });
    const dupId = dup.json().draft.id as string;
    expect((await call('POST', `/api/admin/factory/drafts/${dupId}/validate`, adminToken, {})).statusCode).toBe(200);
    const conflict = await call('POST', `/api/admin/factory/drafts/${dupId}/publish`, adminToken, {});
    expect(conflict.statusCode).toBe(409);
    assertErrorShape(conflict.json(), 'FACTORY_MODULE_EXISTS');

    // 已发布草稿不可再次校验/发布
    const revalidate = await call('POST', `/api/admin/factory/drafts/${draftId}/validate`, adminToken, {});
    expect(revalidate.statusCode).toBe(409);
    assertErrorShape(revalidate.json(), 'FACTORY_CONFIG_INVALID');
  });

  it('复用承诺-揭示与复算：快照可重新校验并仿真；与 game-engine deriveRoll/commitment 及独立 HMAC 复算一致；新模块不进大厅/引擎白名单，既有 game_rounds 复算不受影响', async () => {
    // 历史局：发布前后既有 parity 复算均有效
    await call('GET', '/api/games/commitment', player.token);
    const played = await call('POST', '/api/games/parity/play', player.token, { option: 'even' });
    expect(played.statusCode, played.body).toBe(200);
    const roundId = played.json().round.id as string;
    expect((await call('GET', `/api/games/rounds/${roundId}/verify`, player.token)).json().valid).toBe(true);

    // 引擎白名单未被触碰；新模块默认停用且不出现在大厅/不可 play
    expect([...GAME_CODES]).toEqual([
      'parity',
      'high-low',
      'lucky-number',
      'hash-color',
      'lucky-wheel',
      'hash-flip',
      'hash-racing',
    ]);
    const games = await call('GET', '/api/games', player.token);
    expect(games.statusCode).toBe(200);
    expect(games.json().items.some((m: { code: string }) => m.code === publishedCode)).toBe(false);
    const playNew = await call('POST', `/api/games/${publishedCode}/play`, player.token, { option: 'a' });
    expect(playNew.statusCode).toBe(400);
    assertErrorShape(playNew.json(), 'VALIDATION_ERROR');
    const newCodeRounds = (await ctx.bundle.db.select().from(gameRounds)).filter((r) => r.gameCode === publishedCode);
    expect(newCodeRounds).toEqual([]);

    // 从发布快照重新校验（同一校验器，含 1000 样本模拟 + 全量可达性）
    const [ruleRow] = await ctx.bundle.db
      .select()
      .from(gameRuleVersions)
      .where(eq(gameRuleVersions.gameCode, publishedCode));
    const snapshot = ruleRow!.rulesJson as {
      derivation: string;
      templateType: FactoryTemplateType;
      options: string[];
      templateParams: Record<string, unknown>;
    };
    const revalidated = validateFactoryConfig({
      gameCode: publishedCode,
      templateType: snapshot.templateType,
      params: snapshot.templateParams,
    });
    expect(revalidated.options).toEqual(snapshot.options);
    expect(revalidated.params.ranges).toEqual(MULTI_RANGES);

    // 承诺-揭示复用：serverSeed 承诺哈希 = sha256(serverSeed) = game-engine commitment
    const serverSeed = randomBytes(32).toString('hex');
    const serverSeedHash = createHash('sha256').update(serverSeed, 'utf8').digest('hex');
    expect(commitment(serverSeed)).toBe(serverSeedHash);
    expect(snapshot.derivation).toBe('hmac-sha256-first8-mod10000-v1');

    // 复算：game-engine deriveRoll 与独立 Node HMAC 逐位一致；结果由快照区间纯函数确定性求值
    const spec: FactoryOutcomeSpec = {
      templateType: snapshot.templateType,
      options: snapshot.options,
      ranges: snapshot.templateParams.ranges as FactoryRangeSplitMultiSegment[],
    };
    const clientSeed = 'm5-b11-client-seed';
    for (let nonce = 0; nonce < 100; nonce += 1) {
      const roll = deriveRoll(serverSeed, clientSeed, nonce);
      const independent =
        parseInt(
          createHmac('sha256', serverSeed).update(`${clientSeed}:${nonce}`, 'utf8').digest('hex').slice(0, 8),
          16,
        ) % 10000;
      expect(roll, `nonce ${nonce}`).toBe(independent);
      const outcome = factoryOutcomeFor(spec, roll);
      expect(outcome, `nonce ${nonce} roll ${roll}`).toBe(expectedOutcomeByIntervals(MULTI_RANGES, roll));
      expect(['a', 'b']).toContain(outcome);
    }
    // 关键边界 roll 直接复算
    expect(factoryOutcomeFor(spec, 0)).toBe('a');
    expect(factoryOutcomeFor(spec, 1999)).toBe('a');
    expect(factoryOutcomeFor(spec, 2000)).toBe('b');
    expect(factoryOutcomeFor(spec, 5000)).toBe('a');
    expect(factoryOutcomeFor(spec, 7000)).toBe('b');
    expect(factoryOutcomeFor(spec, 9999)).toBe('b');

    // 发布后既有历史局复算仍有效
    expect((await call('GET', `/api/games/rounds/${roundId}/verify`, player.token)).json().valid).toBe(true);
  });
});
