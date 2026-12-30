// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  ChestOpenResponse,
  ChestPoolItem,
  ChestsResponse,
  ChestLootEntry,
} from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { GamesPage } from '@web/pages/GamesPage';
import { ChestPage } from '@web/pages/ChestPage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';
import zh from '@web/i18n/locales/zh';
import en from '@web/i18n/locales/en';

const m = vi.hoisted(() => ({
  request: vi.fn(),
  auth: {} as Record<string, unknown>,
}));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ ...m.auth, request: m.request }),
}));

const FLAG = 'v10.explore_chest';
const ALL_KEYS = [
  'v04.achievements',
  'v04.rewards',
  'v10.games.duel',
  'v10.team_challenge',
  'v10.hash_stages',
  'v10.explore_chest',
] as const;

function flagsOn(keys: string[]) {
  return { items: ALL_KEYS.map((key) => ({ key, enabled: keys.includes(key) })) };
}

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_C = 'c'.repeat(64);

function defaultLoot(): ChestLootEntry[] {
  return [
    { code: 'hp_small', nameKey: 'chests.loot.hp_small', kind: 'hp', amount: 2, cosmeticCode: null, probability: 55 },
    { code: 'xp_small', nameKey: 'chests.loot.xp_small', kind: 'xp', amount: 5, cosmeticCode: null, probability: 30 },
    {
      code: 'badge_first',
      nameKey: 'chests.loot.badge_first',
      kind: 'cosmetic',
      amount: 0,
      cosmeticCode: 'badge_first_challenge',
      probability: 10,
    },
    {
      code: 'frame_bronze',
      nameKey: 'chests.loot.frame_bronze',
      kind: 'cosmetic',
      amount: 0,
      cosmeticCode: 'frame_bronze',
      probability: 5,
    },
  ];
}

function makeChest(overrides: Partial<ChestPoolItem> = {}): ChestPoolItem {
  return {
    code: 'explore_basic',
    nameKey: 'chests.explore_basic.name',
    descriptionKey: 'chests.explore_basic.description',
    enabled: true,
    cooldownSeconds: 3600,
    dailyLimit: 3,
    lootTable: defaultLoot(),
    openedToday: 0,
    remainingToday: 3,
    lastOpenedAt: null,
    nextAvailableAt: null,
    ...overrides,
  };
}

function makeResponse(chest: ChestPoolItem = makeChest(), hash = HASH_A): ChestsResponse {
  return {
    items: [chest],
    commitment: { serverSeedHash: hash, createdAt: '2026-12-30T00:00:00.000Z' },
  };
}

function makePoints() {
  return {
    hp: 12,
    xp: 30,
    level: 1,
    nextLevelXp: 100,
    progressPercent: 30,
    todayEarned: { hp: 2, xp: 0 },
  };
}

function makeOpenResponse(
  chest: ChestPoolItem,
  body: { idempotencyKey: string; commitmentHash?: string },
  overrides: Partial<ChestOpenResponse['opening']['reward']> = {},
): ChestOpenResponse {
  return {
    opening: {
      id: 'opening-1',
      poolCode: chest.code,
      lootCode: 'hp_small',
      reward: {
        lootCode: 'hp_small',
        kind: 'hp',
        amount: 2,
        cosmeticCode: null,
        granted: true,
        ...overrides,
      },
      serverSeed: 'd'.repeat(64),
      serverSeedHash: HASH_A,
      clientSeed: 'user-1',
      nonce: 0,
      roll: 1234,
      idempotencyKey: body.idempotencyKey,
      createdAt: '2026-12-30T05:00:00.000Z',
    },
    chest,
    points: makePoints(),
    nextCommitment: { serverSeedHash: HASH_B, createdAt: '2026-12-30T05:00:00.000Z' },
    replayed: false,
  };
}

function mount(path = '/chest') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/chest" element={<ChestPage />} />
            <Route path="/games" element={<GamesPage />} />
          </Routes>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

function businessCalls() {
  return m.request.mock.calls.filter((call) => call[0] !== '/api/features');
}

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  m.auth = { status: 'authenticated', user: { id: 'user-1' }, invite: null };
  m.request.mockImplementation(async (path: string) => {
    if (path === '/api/features') return flagsOn([FLAG]);
    if (path === '/api/chests') return makeResponse();
    throw new Error(`Unexpected request ${path}`);
  });
});
afterEach(cleanup);

describe('V1.0 M4-F08 探索宝箱（v10.explore_chest）', () => {
  it('flag 关闭：显示暂未开放，不发任何业务请求', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([]);
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/chest');
    expect(await screen.findByText(/该功能暂未开放/)).toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/features']);
  });

  it('公开概率表来自接口真实数据、各档合计 100%，并展示免费开箱/无付费入口说明', async () => {
    const customLoot: ChestLootEntry[] = [
      { code: 'hp_small', nameKey: 'chests.loot.hp_small', kind: 'hp', amount: 4, cosmeticCode: null, probability: 45 },
      { code: 'xp_small', nameKey: 'chests.loot.xp_small', kind: 'xp', amount: 9, cosmeticCode: null, probability: 25 },
      {
        code: 'badge_first',
        nameKey: 'chests.loot.badge_first',
        kind: 'cosmetic',
        amount: 0,
        cosmeticCode: 'badge_first_challenge',
        probability: 20,
      },
      {
        code: 'frame_bronze',
        nameKey: 'chests.loot.frame_bronze',
        kind: 'cosmetic',
        amount: 0,
        cosmeticCode: 'frame_bronze',
        probability: 10,
      },
    ];
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/chests') {
        return makeResponse(
          makeChest({ lootTable: customLoot, remainingToday: 2, openedToday: 1, dailyLimit: 3 }),
        );
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/chest');
    const card = await screen.findByTestId('chest-card-explore_basic');
    expect(screen.getByTestId('chest-free-notice')).toHaveTextContent('免费开箱，无付费入口');
    expect(within(card).getByTestId('chest-loot-sum-explore_basic')).toHaveTextContent('概率合计 100%');
    expect(within(card).getByTestId('chest-remaining-explore_basic')).toHaveTextContent(
      '今日剩余次数 2 / 3',
    );
    expect(within(card).getByTestId('chest-cooldown-explore_basic')).toHaveTextContent(
      '冷却已结束，可以免费开启',
    );

    const rows: Array<[string, string, string, string]> = [
      ['hp_small', '小额 HP', 'HP', '45%'],
      ['xp_small', '小额 XP', 'XP', '25%'],
      ['badge_first', '初次挑战徽章', '装饰', '20%'],
      ['frame_bronze', '青铜头像框', '装饰', '10%'],
    ];
    for (const [code, name, kind, prob] of rows) {
      const row = within(card).getByTestId(`chest-loot-explore_basic-${code}`);
      expect(row).toHaveTextContent(name);
      expect(row).toHaveTextContent(kind);
      expect(row).toHaveTextContent(prob);
    }
    // 概率合计严格等于接口返回各档之和
    const sum = customLoot.reduce((acc, item) => acc + item.probability, 0);
    expect(sum).toBe(100);
    expect(within(card).getByRole('button', { name: '免费开启' })).toBeEnabled();
    // 页面没有任何购买/付费开箱按钮
    for (const button of screen.getAllByRole('button')) {
      expect(button.textContent ?? '').not.toMatch(/购买|付费开箱/);
    }
  });

  it('免费开启：二次确认取消不发 POST；确认后 POST 开箱并展示结果、更新冷却与剩余次数', async () => {
    const openedChest = makeChest({ remainingToday: 3, openedToday: 0 });
    const updatedChest = makeChest({
      openedToday: 1,
      remainingToday: 2,
      lastOpenedAt: '2026-12-30T05:00:00.000Z',
      nextAvailableAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    let postBody: { idempotencyKey: string; commitmentHash?: string } | undefined;
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/chests') return makeResponse(openedChest);
      if (path === '/api/chests/explore_basic/open' && options?.method === 'POST') {
        postBody = options.body as { idempotencyKey: string; commitmentHash?: string };
        return makeOpenResponse(updatedChest, postBody);
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/chest');
    const openBtn = await screen.findByTestId('chest-open-explore_basic');
    expect(openBtn).toBeEnabled();

    fireEvent.click(openBtn);
    expect(await screen.findByText('确认免费开启宝箱？')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByText('确认免费开启宝箱？')).not.toBeInTheDocument());
    expect(m.request.mock.calls.some((call) => call[1]?.method === 'POST')).toBe(false);

    fireEvent.click(screen.getByTestId('chest-open-explore_basic'));
    await screen.findByText('确认免费开启宝箱？');
    fireEvent.click(screen.getByRole('button', { name: '确认开启' }));
    const result = await screen.findByTestId('chest-result');
    expect(within(result).getByTestId('chest-result-reward')).toHaveTextContent('获得 +2 HP');
    expect(within(result).getByText(/Roll/)).toHaveTextContent('1234');
    expect(postBody?.idempotencyKey).toMatch(/^[\da-f-]{36}$/);
    expect(postBody?.commitmentHash).toBe(HASH_A);
    expect(m.request).toHaveBeenCalledWith('/api/chests/explore_basic/open', {
      method: 'POST',
      body: postBody,
    });
    // 用 nextCommitment 更新承诺、用返回的 chest 更新状态
    await waitFor(() =>
      expect(screen.getByTestId('chest-remaining-explore_basic')).toHaveTextContent(
        '今日剩余次数 2 / 3',
      ),
    );
    expect(screen.getByTestId('chest-cooldown-explore_basic')).toHaveTextContent(/冷却中，剩余 \d{2}:\d{2}:\d{2}/);
    expect(screen.getByTestId('chest-open-explore_basic')).toBeDisabled();
  });

  it('抽中装饰档：展示内置装饰名称与已拥有提示', async () => {
    const updatedChest = makeChest({
      openedToday: 1,
      remainingToday: 2,
      nextAvailableAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/chests') return makeResponse();
      if (path === '/api/chests/explore_basic/open' && options?.method === 'POST') {
        return makeOpenResponse(updatedChest, options.body as { idempotencyKey: string }, {
          lootCode: 'badge_first',
          kind: 'cosmetic',
          amount: 0,
          cosmeticCode: 'badge_first_challenge',
          granted: false,
        });
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/chest');
    fireEvent.click(await screen.findByTestId('chest-open-explore_basic'));
    await screen.findByText('确认免费开启宝箱？');
    fireEvent.click(screen.getByRole('button', { name: '确认开启' }));
    const result = await screen.findByTestId('chest-result');
    expect(within(result).getByTestId('chest-result-reward')).toHaveTextContent(
      '获得内置装饰：初次挑战徽章',
    );
    expect(within(result).getByText('已拥有该装饰')).toBeInTheDocument();
  });

  it('冷却中与今日次数用尽：按钮禁用并展示倒计时/日限提示', async () => {
    const cooling = makeChest({
      code: 'explore_basic',
      remainingToday: 2,
      nextAvailableAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    const exhausted = makeChest({
      code: 'explore_frame',
      nameKey: 'chests.explore_frame.name',
      descriptionKey: 'chests.explore_frame.description',
      remainingToday: 0,
      openedToday: 1,
      dailyLimit: 1,
      nextAvailableAt: null,
    });
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/chests') {
        return { items: [cooling, exhausted], commitment: { serverSeedHash: HASH_A, createdAt: '2026-12-30T00:00:00.000Z' } };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/chest');
    const coolingCard = await screen.findByTestId('chest-card-explore_basic');
    expect(within(coolingCard).getByTestId('chest-cooldown-explore_basic')).toHaveTextContent(
      /冷却中，剩余 \d{2}:\d{2}:\d{2}/,
    );
    expect(within(coolingCard).getByTestId('chest-open-explore_basic')).toBeDisabled();

    const exhaustedCard = screen.getByTestId('chest-card-explore_frame');
    expect(within(exhaustedCard).getByTestId('chest-exhausted-explore_frame')).toHaveTextContent(
      '今日开箱次数已用尽',
    );
    expect(within(exhaustedCard).getByTestId('chest-open-explore_frame')).toBeDisabled();
    expect(within(exhaustedCard).getByTestId('chest-remaining-explore_frame')).toHaveTextContent(
      '今日剩余次数 0 / 1',
    );
  });

  it('错误码映射：CHEST_COOLDOWN 与 CHEST_DAILY_LIMIT_REACHED 分别提示并回读状态', async () => {
    for (const [code, text] of [
      ['CHEST_COOLDOWN', '宝箱冷却中，请稍后再来'],
      ['CHEST_DAILY_LIMIT_REACHED', '今日开箱次数已用尽'],
    ] as const) {
      let getCalls = 0;
      m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
        if (path === '/api/features') return flagsOn([FLAG]);
        if (path === '/api/chests') {
          getCalls += 1;
          return makeResponse();
        }
        if (path === '/api/chests/explore_basic/open' && options?.method === 'POST') {
          throw new ApiError(409, code);
        }
        throw new Error(`Unexpected request ${path}`);
      });
      const view = mount('/chest');
      await screen.findByTestId('chest-open-explore_basic');
      fireEvent.click(screen.getByTestId('chest-open-explore_basic'));
      await screen.findByText('确认免费开启宝箱？');
      fireEvent.click(screen.getByRole('button', { name: '确认开启' }));
      expect(await screen.findByTestId('chest-error')).toHaveTextContent(text);
      await waitFor(() => expect(getCalls).toBeGreaterThanOrEqual(2));
      view.unmount();
    }
  });

  it('承诺不匹配：提示 COMMITMENT_MISMATCH 后重新 GET，下一次开箱使用新承诺哈希', async () => {
    const bodies: Array<{ idempotencyKey: string; commitmentHash?: string }> = [];
    let getCalls = 0;
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/chests') {
        getCalls += 1;
        return makeResponse(makeChest(), getCalls === 1 ? HASH_A : HASH_C);
      }
      if (path === '/api/chests/explore_basic/open' && options?.method === 'POST') {
        bodies.push(options.body as { idempotencyKey: string; commitmentHash?: string });
        if (bodies.length === 1) throw new ApiError(409, 'COMMITMENT_MISMATCH');
        return makeOpenResponse(
          makeChest({ remainingToday: 2, nextAvailableAt: new Date(Date.now() + 3600_000).toISOString() }),
          bodies[0],
        );
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/chest');
    await screen.findByTestId('chest-open-explore_basic');
    fireEvent.click(screen.getByTestId('chest-open-explore_basic'));
    await screen.findByText('确认免费开启宝箱？');
    fireEvent.click(screen.getByRole('button', { name: '确认开启' }));
    expect(await screen.findByTestId('chest-error')).toHaveTextContent('承诺已更新，请刷新后重试');
    await waitFor(() => expect(getCalls).toBe(2));

    fireEvent.click(screen.getByTestId('chest-open-explore_basic'));
    await screen.findByText('确认免费开启宝箱？');
    fireEvent.click(screen.getByRole('button', { name: '确认开启' }));
    await screen.findByTestId('chest-result');
    expect(bodies).toHaveLength(2);
    expect(bodies[0].commitmentHash).toBe(HASH_A);
    expect(bodies[1].commitmentHash).toBe(HASH_C);
    expect(bodies[1].idempotencyKey).not.toBe(bodies[0].idempotencyKey);
  });

  it('不确定失败（网络错误）：保留同一请求体与 idempotencyKey 原样重试', async () => {
    const bodies: Array<{ idempotencyKey: string; commitmentHash?: string }> = [];
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/chests') return makeResponse();
      if (path === '/api/chests/explore_basic/open' && options?.method === 'POST') {
        bodies.push(options.body as { idempotencyKey: string; commitmentHash?: string });
        if (bodies.length === 1) throw new ApiError(0, 'NETWORK_ERROR');
        return makeOpenResponse(
          makeChest({ remainingToday: 2, nextAvailableAt: new Date(Date.now() + 3600_000).toISOString() }),
          bodies[0],
        );
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/chest');
    await screen.findByTestId('chest-open-explore_basic');
    fireEvent.click(screen.getByTestId('chest-open-explore_basic'));
    await screen.findByText('确认免费开启宝箱？');
    fireEvent.click(screen.getByRole('button', { name: '确认开启' }));
    expect(await screen.findByTestId('chest-error')).toHaveTextContent('网络连接失败');
    fireEvent.click(screen.getByTestId('chest-open-explore_basic'));
    await screen.findByText('确认免费开启宝箱？');
    fireEvent.click(screen.getByRole('button', { name: '确认开启' }));
    await screen.findByTestId('chest-result');
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
  });

  it('空态：无可用宝箱时显示 0', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/chests') {
        return { items: [], commitment: { serverSeedHash: HASH_A, createdAt: '2026-12-30T00:00:00.000Z' } };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/chest');
    expect(await screen.findByText('当前可用宝箱：0')).toBeInTheDocument();
    expect(screen.queryByTestId('chest-card-explore_basic')).not.toBeInTheDocument();
  });

  it('读取失败：FEATURE_DISABLED 文案与重试', async () => {
    let calls = 0;
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/chests') {
        if (++calls === 1) throw new ApiError(403, 'FEATURE_DISABLED');
        return makeResponse();
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/chest');
    await screen.findByRole('button', { name: '重试' });
    expect(screen.getByText('该功能暂未开放')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByTestId('chest-card-explore_basic')).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('游戏大厅入口按 v10.explore_chest 开关显隐', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/games') return { items: [] };
      throw new Error(`Unexpected request ${path}`);
    });
    const view = mount('/games');
    expect(await screen.findByTestId('entry-chest')).toHaveAttribute('href', '/chest');
    expect(screen.queryByTestId('entry-stages')).not.toBeInTheDocument();
    view.unmount();

    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([]);
      if (path === '/api/games') return { items: [] };
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/games');
    await screen.findByRole('heading', { name: '游戏大厅' });
    expect(screen.queryByTestId('entry-chest')).not.toBeInTheDocument();
  });

  it('宝箱文案中英 key 对齐、包含公开概率与免费声明且无禁词', () => {
    function keys(x: object, p = ''): string[] {
      return Object.entries(x).flatMap(([k, v]) =>
        typeof v === 'object' && v !== null ? keys(v, p + k + '.') : [p + k],
      );
    }
    expect(keys(zh.chests)).toEqual(keys(en.chests));
    expect(zh.chests.freeNotice).toContain('免费开箱');
    expect(zh.chests.freeNotice).toContain('无付费入口');
    expect(en.chests.freeNotice.toLowerCase()).toContain('free to open');
    expect(en.chests.freeNotice.toLowerCase()).toContain('no paid entry');
    // 除「无付费入口」外不出现付费/购买字样
    expect(JSON.stringify(zh.chests).replace(/无付费入口/g, '')).not.toMatch(/付费|购买/);
    expect(JSON.stringify(en.chests)).not.toMatch(/\b(purchase|buy|checkout)\b/i);
    expect(JSON.stringify([zh.chests, zh.games.moreTitle])).not.toMatch(
      /投注|赔率|奖金|下注|押注|赌注|充值|提现|返现|返佣|转账/,
    );
    expect(JSON.stringify(en.chests)).not.toMatch(
      /\b(odds|bet|betting|wager|stake|deposit|withdraw|prize|jackpot)\b/i,
    );
  });
});
