// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  Paginated,
  PointsMeResponse,
  RedeemRewardResponse,
  RewardItem,
  RewardRedemptionItem,
} from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { AppShell } from '@web/components/AppShell';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { RewardsPage } from '@web/pages/RewardsPage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';

const m = vi.hoisted(() => ({
  request: vi.fn(),
  auth: {
    status: 'authenticated',
    user: { id: 'user-1' },
    invite: null,
    sessionVersion: 0,
  } as Record<string, unknown>,
}));

vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ ...m.auth, request: m.request }),
}));
vi.mock('@web/contexts/NotificationsContext', () => ({
  useNotifications: () => ({ unreadCount: 0 }),
}));

const ALL_KEYS = [
  'v04.hash_color',
  'v04.lucky_wheel',
  'v04.hash_flip',
  'v04.achievements',
  'v04.cosmetics',
  'v04.rewards',
] as const;

function flagsOn(enabledKeys: string[] = []) {
  return { items: ALL_KEYS.map((key) => ({ key, enabled: enabledKeys.includes(key) })) };
}

function makePoints(overrides: Partial<PointsMeResponse> = {}): PointsMeResponse {
  return {
    hp: 100,
    xp: 150,
    level: 2,
    nextLevelXp: 300,
    progressPercent: 25,
    todayEarned: { hp: 2, xp: 10 },
    ...overrides,
  };
}

function makeReward(overrides: Partial<RewardItem> = {}): RewardItem {
  return {
    code: 'reward_avatar_nova',
    name: '新星头像',
    nameKey: 'rewards.reward_avatar_nova.name',
    descriptionKey: 'rewards.reward_avatar_nova.desc',
    costHp: 20,
    grantType: 'cosmetic',
    grantRef: 'avatar_nova',
    stock: null,
    perUserLimit: 1,
    enabled: true,
    sortOrder: 10,
    redeemedByMe: 0,
    nonCash: true,
    transferable: false,
    ...overrides,
  };
}

function makeRedemption(index: number, overrides: Partial<RewardRedemptionItem> = {}): RewardRedemptionItem {
  return {
    id: `redemption-${index}`,
    rewardCode: 'reward_avatar_nova',
    costHp: 20,
    grantType: 'cosmetic',
    grantRef: 'avatar_nova',
    status: 'completed',
    idempotencyKey: `key-${index}`,
    createdAt: `2026-12-29T04:${String(index % 60).padStart(2, '0')}:00.000Z`,
    ...overrides,
  };
}

function businessCalls() {
  return m.request.mock.calls.filter((call) => call[0] !== '/api/features');
}

function mount(path = '/rewards') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/rewards" element={<RewardsPage />} />
            <Route path="/rewards/history" element={<RewardsPage />} />
          </Routes>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

function mountShell() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <FeatureFlagsProvider>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<div>home</div>} />
          </Route>
        </Routes>
      </FeatureFlagsProvider>
    </MemoryRouter>,
  );
}

let rewardsState: RewardItem[];
let pointsState: PointsMeResponse;
let historyItems: RewardRedemptionItem[];

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  rewardsState = [
    makeReward(),
    makeReward({
      code: 'reward_event_pass_weekly',
      name: '周活动入场标记',
      nameKey: 'rewards.reward_event_pass_weekly.name',
      descriptionKey: 'rewards.reward_event_pass_weekly.desc',
      costHp: 40,
      grantType: 'event_pass',
      grantRef: 'weekly_event_pass',
      stock: 100,
      sortOrder: 40,
    }),
  ];
  pointsState = makePoints();
  historyItems = [];
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path === '/api/features') return flagsOn();
    if (path === '/api/points/me') return pointsState;
    if (path === '/api/rewards' && (!options || !options.method || options.method === 'GET')) {
      return { items: rewardsState };
    }
    if (path.startsWith('/api/rewards/history')) {
      const url = new URL(path, 'http://localhost');
      const page = Number(url.searchParams.get('page') ?? '1');
      const pageSize = Number(url.searchParams.get('pageSize') ?? '20');
      const start = (page - 1) * pageSize;
      const result: Paginated<RewardRedemptionItem> = {
        items: historyItems.slice(start, start + pageSize),
        page,
        pageSize,
        total: historyItems.length,
      };
      return result;
    }
    if (path.startsWith('/api/rewards/') && path.endsWith('/redeem') && options?.method === 'POST') {
      const code = path.split('/')[3];
      const item = rewardsState.find((entry) => entry.code === code)!;
      const body = options.body as { idempotencyKey: string };
      pointsState = makePoints({ hp: pointsState.hp - item.costHp });
      rewardsState = rewardsState.map((entry) =>
        entry.code === code ? { ...entry, redeemedByMe: entry.redeemedByMe + 1 } : entry,
      );
      const response: RedeemRewardResponse = {
        redemption: {
          id: 'redemption-new',
          rewardCode: item.code,
          costHp: item.costHp,
          grantType: item.grantType,
          grantRef: item.grantRef,
          status: 'completed',
          idempotencyKey: body.idempotencyKey,
          createdAt: '2026-12-29T05:00:00.000Z',
        },
        points: pointsState,
        granted: {
          grantType: item.grantType,
          grantRef: item.grantRef,
          cosmeticCode: item.grantType === 'cosmetic' ? item.grantRef : null,
        },
        replayed: false,
      };
      return response;
    }
    throw new Error(`Unexpected request ${path}`);
  });
});

afterEach(cleanup);

describe('M4-F04 Mini App 内部权益兑换商城', () => {
  it('flag 关闭：导航无入口，访问 /rewards 与 /rewards/history 均不发业务请求', async () => {
    mountShell();
    await waitFor(() => expect(m.request).toHaveBeenCalledWith('/api/features'));
    expect(screen.queryByRole('link', { name: '权益' })).not.toBeInTheDocument();
    cleanup();

    m.request.mockClear();
    mount('/rewards');
    expect(await screen.findByText('该功能暂未开放')).toBeInTheDocument();
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/features']);
    expect(businessCalls()).toHaveLength(0);
    cleanup();

    m.request.mockClear();
    mount('/rewards/history');
    expect(await screen.findByText('该功能暂未开放')).toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
  });

  it('flag 开启：显示非现金声明、真实权益与顶部 HP/XP；英文声明同步存在', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn(['v04.rewards']);
      if (path === '/api/rewards') return { items: rewardsState };
      if (path === '/api/points/me') return pointsState;
      throw new Error(`Unexpected request ${path}`);
    });
    mount();
    expect(await screen.findByText('平台内非现金虚拟权益，不可交易/不可退换现金')).toBeInTheDocument();
    expect(await screen.findByTestId('rewards-list')).toBeInTheDocument();
    expect(await screen.findByText('100 HP')).toBeInTheDocument();
    const row = screen.getByTestId('reward-reward_avatar_nova');
    expect(within(row).getByText('新星头像')).toBeInTheDocument();
    expect(within(row).getByText('20 HP')).toBeInTheDocument();
    expect(within(row).getByText('每人限 1 次')).toBeInTheDocument();
    const pass = screen.getByTestId('reward-reward_event_pass_weekly');
    expect(within(pass).getByText('周活动入场标记')).toBeInTheDocument();
    expect(within(pass).getByText('库存 100')).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/提现|兑换现金|充值|下注|赔率|返佣/);

    cleanup();
    await i18n.changeLanguage('en');
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn(['v04.rewards']);
      if (path === '/api/rewards') return { items: rewardsState };
      if (path === '/api/points/me') return pointsState;
      throw new Error(`Unexpected request ${path}`);
    });
    mount();
    expect(
      await screen.findByText(
        'In-platform non-cash virtual benefits; not tradable and cannot be exchanged for cash',
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText('Nova avatar')).toBeInTheDocument();
  });

  it('兑换前二次确认：取消不发请求；确认后 POST 严格 { idempotencyKey } 并刷新 HP 与次数', async () => {
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn(['v04.rewards']);
      if (path === '/api/points/me') return pointsState;
      if (path === '/api/rewards') return { items: rewardsState };
      if (path === '/api/rewards/reward_avatar_nova/redeem' && options?.method === 'POST') {
        const body = options.body as { idempotencyKey: string };
        expect(Object.keys(body)).toEqual(['idempotencyKey']);
        expect(body.idempotencyKey.length).toBeGreaterThanOrEqual(1);
        expect(body.idempotencyKey.length).toBeLessThanOrEqual(128);
        pointsState = makePoints({ hp: 80 });
        rewardsState = rewardsState.map((entry) =>
          entry.code === 'reward_avatar_nova' ? { ...entry, redeemedByMe: 1 } : entry,
        );
        return {
          redemption: {
            id: 'redemption-new',
            rewardCode: 'reward_avatar_nova',
            costHp: 20,
            grantType: 'cosmetic',
            grantRef: 'avatar_nova',
            status: 'completed',
            idempotencyKey: body.idempotencyKey,
            createdAt: '2026-12-29T05:00:00.000Z',
          },
          points: pointsState,
          granted: { grantType: 'cosmetic', grantRef: 'avatar_nova', cosmeticCode: 'avatar_nova' },
          replayed: false,
        };
      }
      throw new Error(`Unexpected request ${path}`);
    });

    mount();
    await screen.findByTestId('rewards-list');
    const row = screen.getByTestId('reward-reward_avatar_nova');
    fireEvent.click(within(row).getByRole('button', { name: '兑换' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('确认兑换该权益？');
    expect(dialog).toHaveTextContent('平台内非现金虚拟权益，不可交易/不可退换现金');

    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(businessCalls().filter((call) => call[1]?.method === 'POST')).toHaveLength(0);

    fireEvent.click(within(row).getByRole('button', { name: '兑换' }));
    const again = await screen.findByRole('dialog');
    fireEvent.click(within(again).getByRole('button', { name: '确认兑换' }));
    await waitFor(() =>
      expect(
        businessCalls().filter(
          (call) => call[0] === '/api/rewards/reward_avatar_nova/redeem' && call[1]?.method === 'POST',
        ),
      ).toHaveLength(1),
    );
    const post = businessCalls().find((call) => call[1]?.method === 'POST')!;
    expect(Object.keys(post[1]?.body as Record<string, unknown>)).toEqual(['idempotencyKey']);
    expect(await screen.findByText('80 HP')).toBeInTheDocument();
    expect(await screen.findByTestId('rewards-notice')).toHaveTextContent('兑换成功，已扣除 20 HP');
    await waitFor(() => expect(within(row).getByText('已兑 1 次')).toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('防双击：确认请求返回前重复点击只发一次 POST', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn(['v04.rewards']);
      if (path === '/api/points/me') return pointsState;
      if (path === '/api/rewards') return { items: rewardsState };
      if (path.endsWith('/redeem') && options?.method === 'POST') {
        await gate;
        const body = options.body as { idempotencyKey: string };
        return {
          redemption: {
            id: 'redemption-new',
            rewardCode: 'reward_avatar_nova',
            costHp: 20,
            grantType: 'cosmetic',
            grantRef: 'avatar_nova',
            status: 'completed',
            idempotencyKey: body.idempotencyKey,
            createdAt: '2026-12-29T05:00:00.000Z',
          },
          points: makePoints({ hp: 80 }),
          granted: { grantType: 'cosmetic', grantRef: 'avatar_nova', cosmeticCode: 'avatar_nova' },
          replayed: false,
        };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount();
    await screen.findByTestId('rewards-list');
    fireEvent.click(within(screen.getByTestId('reward-reward_avatar_nova')).getByRole('button', { name: '兑换' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: '确认兑换' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(businessCalls().filter((call) => call[1]?.method === 'POST')).toHaveLength(1),
    );
    expect(confirm).toBeDisabled();
    release();
    expect(await screen.findByText('80 HP')).toBeInTheDocument();
  });

  it('网络失败重试复用同一 idempotencyKey，响应 replayed=true 时不重复扣 HP/次数', async () => {
    let posts = 0;
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn(['v04.rewards']);
      if (path === '/api/points/me') return pointsState;
      if (path === '/api/rewards') return { items: rewardsState };
      if (path === '/api/rewards/reward_avatar_nova/redeem' && options?.method === 'POST') {
        posts += 1;
        if (posts === 1) throw new ApiError(0, 'NETWORK_ERROR');
        const body = options.body as { idempotencyKey: string };
        return {
          redemption: {
            id: 'redemption-new',
            rewardCode: 'reward_avatar_nova',
            costHp: 20,
            grantType: 'cosmetic',
            grantRef: 'avatar_nova',
            status: 'completed',
            idempotencyKey: body.idempotencyKey,
            createdAt: '2026-12-29T05:00:00.000Z',
          },
          points: makePoints({ hp: 80 }),
          granted: { grantType: 'cosmetic', grantRef: 'avatar_nova', cosmeticCode: 'avatar_nova' },
          replayed: true,
        };
      }
      throw new Error(`Unexpected request ${path}`);
    });

    mount();
    await screen.findByTestId('rewards-list');
    fireEvent.click(within(screen.getByTestId('reward-reward_avatar_nova')).getByRole('button', { name: '兑换' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认兑换' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('网络连接失败，请检查网络后重试');
    const firstBody = businessCalls().find((call) => call[1]?.method === 'POST')?.[1]?.body as {
      idempotencyKey: string;
    };
    expect(typeof firstBody.idempotencyKey).toBe('string');

    // 重试仍使用同一个 key
    dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认兑换' }));
    expect(await screen.findByTestId('rewards-notice')).toHaveTextContent(
      '请求已幂等确认，未重复扣除 HP',
    );
    const postBodies = businessCalls()
      .filter((call) => call[1]?.method === 'POST')
      .map((call) => call[1]?.body);
    expect(postBodies).toHaveLength(2);
    expect(postBodies[0]).toEqual(postBodies[1]);
    expect(postBodies[1]).toEqual({ idempotencyKey: firstBody.idempotencyKey });
    expect(await screen.findByText('80 HP')).toBeInTheDocument();
    // replayed 不重复累计本地次数
    expect(within(screen.getByTestId('reward-reward_avatar_nova')).getByText('已兑 0 次')).toBeInTheDocument();
  });

  it.each([
    ['REWARD_OUT_OF_STOCK', 409, '该内部权益已领完'],
    ['REWARD_LIMIT_REACHED', 409, '已达到该内部权益的个人上限'],
    ['INSUFFICIENT_POINTS', 400, '娱乐积分余额不足'],
    ['REWARD_DISABLED', 403, '该内部权益暂未开放'],
    ['FEATURE_APPROVAL_REQUIRED', 403, '该功能需先批准才能开启'],
    ['REWARD_NOT_FOUND', 404, '未找到该内部权益'],
  ])('兑换错误 %s 显示对应文案', async (code, status, text) => {
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn(['v04.rewards']);
      if (path === '/api/points/me') return pointsState;
      if (path === '/api/rewards') return { items: rewardsState };
      if (options?.method === 'POST') throw new ApiError(status, code);
      throw new Error(`Unexpected request ${path}`);
    });
    mount();
    await screen.findByTestId('rewards-list');
    fireEvent.click(within(screen.getByTestId('reward-reward_avatar_nova')).getByRole('button', { name: '兑换' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认兑换' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(text);
  });

  it('未批准 403 FEATURE_APPROVAL_REQUIRED：列表读取失败显示明确提示', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn(['v04.rewards']);
      if (path === '/api/points/me') return pointsState;
      if (path === '/api/rewards') throw new ApiError(403, 'FEATURE_APPROVAL_REQUIRED');
      throw new Error(`Unexpected request ${path}`);
    });
    mount();
    expect(await screen.findByText('该功能需先批准才能开启')).toBeInTheDocument();
  });

  it('兑换记录分页：首屏 page=1&pageSize=20，加载更多追加下一页', async () => {
    historyItems = Array.from({ length: 21 }, (_, index) => makeRedemption(index + 1));
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn(['v04.rewards']);
      if (path === '/api/points/me') return pointsState;
      if (path === '/api/rewards') return { items: rewardsState };
      if (path.startsWith('/api/rewards/history')) {
        const url = new URL(path, 'http://localhost');
        const page = Number(url.searchParams.get('page') ?? '1');
        const pageSize = Number(url.searchParams.get('pageSize') ?? '20');
        return {
          items: historyItems.slice((page - 1) * pageSize, page * pageSize),
          page,
          pageSize,
          total: historyItems.length,
        };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/rewards/history');
    const list = await screen.findByTestId('rewards-history-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(20);
    expect(screen.getByText('共 21 条记录')).toBeInTheDocument();
    expect(m.request).toHaveBeenCalledWith('/api/rewards/history?page=1&pageSize=20');

    fireEvent.click(screen.getByRole('button', { name: '加载更多（已显示 20 / 21）' }));
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(21));
    expect(m.request).toHaveBeenCalledWith('/api/rewards/history?page=2&pageSize=20');
    expect(screen.queryByRole('button', { name: /加载更多/ })).not.toBeInTheDocument();
  });

  it('从商城页切换到兑换记录 tab 会请求历史接口；空记录显示空状态', async () => {
    historyItems = [];
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn(['v04.rewards']);
      if (path === '/api/points/me') return pointsState;
      if (path === '/api/rewards') return { items: rewardsState };
      if (path.startsWith('/api/rewards/history')) {
        return { items: [], page: 1, pageSize: 20, total: 0 };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/rewards');
    await screen.findByTestId('rewards-list');
    expect(m.request.mock.calls.some((call) => String(call[0]).startsWith('/api/rewards/history'))).toBe(false);
    fireEvent.click(screen.getByRole('link', { name: '兑换记录' }));
    expect(await screen.findByText('还没有兑换记录')).toBeInTheDocument();
    expect(m.request).toHaveBeenCalledWith('/api/rewards/history?page=1&pageSize=20');
  });
});
