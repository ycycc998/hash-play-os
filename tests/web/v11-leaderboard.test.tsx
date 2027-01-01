// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  InviteOverview,
  LeaderboardItem,
  LeaderboardResponse,
  PointsMeResponse,
  PrivacySettingsResponse,
  UserPublic,
} from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { HomePage } from '@web/pages/HomePage';
import { LeaderboardPage } from '@web/pages/LeaderboardPage';
import { MePage } from '@web/pages/MePage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';
import zh from '@web/i18n/locales/zh';
import en from '@web/i18n/locales/en';

const m = vi.hoisted(() => ({
  request: vi.fn(),
  flags: [] as string[],
  auth: {} as Record<string, unknown>,
}));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ ...m.auth, request: m.request }),
}));

const ALL_KEYS = [
  'v11.leaderboard',
  'v11.featured',
  'v11.seasons',
  'v04.achievements',
  'v04.rewards',
  'v05.campaigns',
  'v05.feedback',
  'v10.games.puzzle',
  'v10.support',
] as const;

function flagsResponse(keys: string[]) {
  return { items: ALL_KEYS.map((key) => ({ key, enabled: keys.includes(key) })) };
}

const USER: UserPublic = {
  id: 'me-user',
  telegramId: 400001,
  username: 'alice',
  firstName: 'Alice',
  lastName: null,
  nickname: null,
  displayName: 'Alice',
  languageCode: 'zh',
  status: 'active',
  inviteCode: 'ABCD2345',
  invitedBy: null,
  inviteBoundAt: null,
  notifyOptIn: true,
  createdAt: '2026-12-29T01:00:00.000Z',
  lastSeenAt: '2026-12-29T02:00:00.000Z',
};

const INVITE: InviteOverview = {
  code: 'ABCD2345',
  link: 'https://t.me/hashtoy_bot?startapp=ABCD2345',
  qrUrl: '/api/invite/qr.png',
  stats: { total: 0, active: 0, banned: 0, last7Days: 0 },
};

const POINTS: PointsMeResponse = {
  hp: 10,
  xp: 20,
  level: 1,
  nextLevelXp: 100,
  progressPercent: 20,
  todayEarned: { hp: 0, xp: 0 },
};

function item(overrides: Partial<LeaderboardItem> & { rank: number; userId: string; displayName: string; score: number }): LeaderboardItem {
  return { isMe: false, ...overrides };
}

function makeBoard(overrides: Partial<LeaderboardResponse> = {}): LeaderboardResponse {
  return {
    scope: 'friends',
    periodStart: '2026-12-27T17:00:00.000Z',
    periodEnd: '2027-01-03T17:00:00.000Z',
    timezone: 'Asia/Phnom_Penh',
    items: [
      item({ rank: 1, userId: 'u-bob', displayName: 'Bob', score: 30 }),
      item({ rank: 2, userId: 'me-user', displayName: 'Alice', score: 20, isMe: true }),
      item({ rank: 3, userId: 'u-carol', displayName: 'Carol', score: 10 }),
    ],
    me: { rank: 2, score: 20, optIn: true },
    total: 3,
    ...overrides,
  };
}

function soloBoard(scope: 'friends' | 'team', optIn: boolean, score = 5): LeaderboardResponse {
  return makeBoard({
    scope,
    items: [item({ rank: 1, userId: 'me-user', displayName: 'Alice', score, isMe: true })],
    me: { rank: 1, score, optIn },
    total: 1,
  });
}

function mount(path = '/leaderboard') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/leaderboard" element={<LeaderboardPage />} />
            <Route path="/" element={<HomePage />} />
            <Route path="/me" element={<MePage />} />
          </Routes>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

function businessCalls() {
  return m.request.mock.calls.filter((call) => call[0] !== '/api/features');
}

function leaderboardCalls() {
  return m.request.mock.calls.filter((call) => String(call[0]).startsWith('/api/leaderboard'));
}

let boards: Record<'friends' | 'team', LeaderboardResponse>;
let privacyError: Error | null;
let privacyBehavior: ((next: boolean) => Promise<void>) | null;

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  m.flags = ['v11.leaderboard'];
  privacyError = null;
  privacyBehavior = null;
  m.auth = {
    status: 'authenticated',
    user: USER,
    invite: INVITE,
    inviterPreview: null,
    sessionVersion: 0,
    updateUser: vi.fn(),
    refreshMe: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn(),
  };
  boards = {
    friends: makeBoard(),
    team: makeBoard({
      scope: 'team',
      items: [
        item({ rank: 1, userId: 'u-dave', displayName: 'Dave', score: 50 }),
        item({ rank: 2, userId: 'me-user', displayName: 'Alice', score: 20, isMe: true }),
      ],
      me: { rank: 2, score: 20, optIn: true },
      total: 2,
    }),
  };
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path === '/api/features') return flagsResponse(m.flags);
    if (path === '/api/leaderboard?scope=friends') return JSON.parse(JSON.stringify(boards.friends));
    if (path === '/api/leaderboard?scope=team') return JSON.parse(JSON.stringify(boards.team));
    if (path === '/api/me/privacy' && options?.method === 'PATCH') {
      if (privacyError) throw privacyError;
      const body = options.body as { leaderboardOptIn: boolean };
      if (privacyBehavior) await privacyBehavior(body.leaderboardOptIn);
      const res: PrivacySettingsResponse = { leaderboardOptIn: body.leaderboardOptIn };
      return res;
    }
    if (path === '/api/points/me') return POINTS;
    if (path === '/api/tasks') return { items: [] };
    if (path.includes('qr.png')) return new Blob(['png'], { type: 'image/png' });
    throw new Error(`Unexpected request ${path}`);
  });
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:mock-qr'), revokeObjectURL: vi.fn() }));
  delete (window as unknown as { Telegram?: unknown }).Telegram;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (window as unknown as { Telegram?: unknown }).Telegram;
});

describe('V1.1 M5-F03 真实榜单页（v11.leaderboard）', () => {
  it('flag 关闭：直链 /leaderboard 显示未开放说明，零业务请求', async () => {
    m.flags = [];
    mount('/leaderboard');
    expect(await screen.findByTestId('leaderboard-unavailable')).toHaveTextContent('该功能暂未开放');
    expect(screen.getByRole('heading', { name: '真实榜单' })).toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/features']);
  });

  it('flag 关闭：首页与「我的」不渲染榜单入口，也不请求榜单接口', async () => {
    m.flags = [];
    const home = mount('/');
    await waitFor(() => expect(m.request).toHaveBeenCalledWith('/api/features'));
    await screen.findByTestId('growth-card');
    expect(screen.queryByTestId('home-leaderboard-link')).not.toBeInTheDocument();
    expect(m.request.mock.calls.some((call) => String(call[0]).startsWith('/api/leaderboard'))).toBe(false);
    home.unmount();

    mount('/me');
    await waitFor(() => expect(screen.queryByTestId('me-link-campaigns')).not.toBeInTheDocument());
    expect(screen.queryByTestId('me-link-leaderboard')).not.toBeInTheDocument();
  });

  it('flag 开启：首页与「我的」渲染榜单入口（链接 /leaderboard）', async () => {
    const home = mount('/');
    const homeLink = await screen.findByTestId('home-leaderboard-link');
    expect(homeLink).toHaveAttribute('href', '/leaderboard');
    expect(homeLink).toHaveTextContent('真实榜单');
    expect(homeLink).toHaveTextContent('每周');
    home.unmount();

    mount('/me');
    const meLink = await screen.findByTestId('me-link-leaderboard');
    expect(meLink).toHaveAttribute('href', '/leaderboard');
  });

  it('好友榜：Top 列表（前 3 渐变名次圆片 + 展示名 + XP）、我的排名条、周期与口径说明全部来自 API', async () => {
    mount('/leaderboard');
    await screen.findByTestId('leaderboard-list');
    expect(m.request).toHaveBeenCalledWith('/api/leaderboard?scope=friends');
    expect(screen.getByRole('tab', { name: '好友榜' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: '团队榜' })).toHaveAttribute('aria-selected', 'false');

    // 我的排名固定条（非 Top 榜外也展示）
    expect(screen.getByTestId('leaderboard-me-rank')).toHaveTextContent('#2');
    expect(screen.getByTestId('leaderboard-me-score')).toHaveTextContent('20 XP');
    expect(screen.getByTestId('leaderboard-me')).toHaveTextContent('共 3 人参与');

    // 列表行：直接展示 API 的 displayName，分数 tabular-nums
    const bobRow = screen.getByTestId('leaderboard-row-u-bob');
    expect(bobRow).toHaveTextContent('Bob');
    expect(bobRow).toHaveTextContent('30 XP');
    expect(within(bobRow).getByTestId('leaderboard-rank-u-bob')).toHaveTextContent('1');
    expect(within(bobRow).getByTestId('leaderboard-rank-u-bob').className).toContain('bg-grad-gold');
    const meRow = screen.getByTestId('leaderboard-row-me-user');
    expect(meRow).toHaveAttribute('data-me', 'true');
    expect(meRow).toHaveTextContent('Alice');
    expect(meRow).toHaveTextContent('我');
    expect(within(meRow).getByTestId('leaderboard-rank-me-user').className).toContain('bg-grad-warm');
    const carolRow = screen.getByTestId('leaderboard-row-u-carol');
    expect(within(carolRow).getByTestId('leaderboard-rank-u-carol').className).toContain('bg-grad-cool');
    expect(within(carolRow).getByTestId('leaderboard-score-u-carol').className).toContain('tabular-nums');

    // 周期（UTC+7 展示）与口径说明
    const period = screen.getByTestId('leaderboard-period');
    expect(period).toHaveTextContent('2026-12-28 00:00 至 2027-01-04 00:00（UTC+7）');
    expect(period).toHaveTextContent('仅统计真实获得的 XP，不含管理员调整，不发放任何奖励');

    // 已 opt-in 且有多人：不显示隐私引导与引导卡
    expect(screen.queryByTestId('leaderboard-privacy-guide')).not.toBeInTheDocument();
    expect(screen.queryByTestId('leaderboard-friends-guide')).not.toBeInTheDocument();
    expect(screen.queryByTestId('leaderboard-team-guide')).not.toBeInTheDocument();
  });

  it('切换好友/团队分段：按 scope 请求并渲染对应数据', async () => {
    mount('/leaderboard');
    await screen.findByTestId('leaderboard-row-u-bob');

    fireEvent.click(screen.getByTestId('leaderboard-tab-team'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/leaderboard?scope=team'),
    );
    const dave = await screen.findByTestId('leaderboard-row-u-dave');
    expect(dave).toHaveTextContent('Dave');
    expect(dave).toHaveTextContent('50 XP');
    expect(screen.getByRole('tab', { name: '团队榜' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByTestId('leaderboard-row-u-bob')).not.toBeInTheDocument();
    expect(screen.getByTestId('leaderboard-me-rank')).toHaveTextContent('#2');

    fireEvent.click(screen.getByTestId('leaderboard-tab-friends'));
    expect(await screen.findByTestId('leaderboard-row-u-bob')).toBeInTheDocument();
    expect(leaderboardCalls().map((call) => call[0])).toEqual([
      '/api/leaderboard?scope=friends',
      '/api/leaderboard?scope=team',
      '/api/leaderboard?scope=friends',
    ]);
  });

  it('未 opt-in 且仅自己：展示隐私引导卡 + 开关；PATCH 严格 body 成功后回读榜单并展示好友', async () => {
    boards.friends = soloBoard('friends', false);
    privacyBehavior = async (next) => {
      if (next) {
        boards.friends = makeBoard({ total: 2 });
        boards.friends.items = boards.friends.items.slice(0, 2);
        boards.friends.me = { rank: 2, score: 20, optIn: true };
      }
    };
    mount('/leaderboard');
    const guide = await screen.findByTestId('leaderboard-privacy-guide');
    expect(guide).toHaveTextContent('展示设置');
    expect(guide).toHaveTextContent('允许展示在榜单中');
    expect(screen.queryByText('Bob')).not.toBeInTheDocument();
    // 仅自己时同时展示「邀请好友或开启展示」引导
    expect(screen.getByTestId('leaderboard-friends-guide')).toHaveTextContent('邀请好友');
    expect(screen.getByTestId('leaderboard-invite-link')).toHaveAttribute('href', '/share');

    const toggle = screen.getByRole('switch', { name: '允许展示在榜单中' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    fireEvent.click(toggle);

    await waitFor(() =>
      expect(screen.getByTestId('leaderboard-row-u-bob')).toBeInTheDocument(),
    );
    const patches = m.request.mock.calls.filter((call) => call[1]?.method === 'PATCH');
    expect(patches).toHaveLength(1);
    expect(patches[0]![0]).toBe('/api/me/privacy');
    expect(patches[0]![1]?.body).toEqual({ leaderboardOptIn: true });
    expect(screen.queryByTestId('leaderboard-privacy-guide')).not.toBeInTheDocument();
    expect(screen.queryByTestId('leaderboard-friends-guide')).not.toBeInTheDocument();
    expect(await screen.findByText('展示设置已更新')).toBeInTheDocument();
    // PATCH 后重新拉取当前范围榜单
    expect(leaderboardCalls().length).toBeGreaterThanOrEqual(2);
  });

  it('未 opt-in 但榜单含已展示的好友：仍展示隐私引导卡 + 开关，他人数据照常展示', async () => {
    boards.friends = makeBoard({ me: { rank: 2, score: 20, optIn: false } });
    mount('/leaderboard');
    const guide = await screen.findByTestId('leaderboard-privacy-guide');
    expect(within(guide).getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('leaderboard-row-u-bob')).toHaveTextContent('Bob');
    expect(screen.queryByTestId('leaderboard-friends-guide')).not.toBeInTheDocument();
  });

  it('隐私开关 PATCH 失败（PRIVACY_UPDATE_INVALID）：展示错误码文案、开关保持未开启、不崩溃', async () => {
    boards.friends = soloBoard('friends', false);
    privacyError = new ApiError(400, 'PRIVACY_UPDATE_INVALID');
    mount('/leaderboard');
    const guide = await screen.findByTestId('leaderboard-privacy-guide');
    const toggle = within(guide).getByRole('switch');
    fireEvent.click(toggle);
    expect(await screen.findByTestId('leaderboard-privacy-error')).toHaveTextContent('隐私设置内容无效');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    const patches = m.request.mock.calls.filter((call) => call[1]?.method === 'PATCH');
    expect(patches).toHaveLength(1);
  });

  it('团队榜未入队（仅自己、total 1）：展示「去团队挑战」引导链接 /team', async () => {
    boards.team = soloBoard('team', true);
    mount('/leaderboard');
    await screen.findByTestId('leaderboard-list');
    fireEvent.click(screen.getByTestId('leaderboard-tab-team'));
    const teamGuide = await screen.findByTestId('leaderboard-team-guide');
    expect(teamGuide).toHaveTextContent('你还没有加入团队');
    expect(within(teamGuide).getByTestId('leaderboard-go-team')).toHaveAttribute('href', '/team');
    expect(within(teamGuide).getByTestId('leaderboard-go-team')).toHaveTextContent('去团队挑战');
    // 已 opt-in：不显示隐私引导
    expect(screen.queryByTestId('leaderboard-privacy-guide')).not.toBeInTheDocument();
    expect(screen.getByTestId('leaderboard-me-rank')).toHaveTextContent('#1');
    expect(screen.getByTestId('leaderboard-me')).toHaveTextContent('共 1 人参与');
  });

  it('未 opt-in 的团队榜：隐私引导与团队引导同时出现', async () => {
    boards.team = soloBoard('team', false);
    mount('/leaderboard');
    await screen.findByTestId('leaderboard-list');
    fireEvent.click(screen.getByTestId('leaderboard-tab-team'));
    await screen.findByTestId('leaderboard-team-guide');
    expect(screen.getByTestId('leaderboard-privacy-guide')).toBeInTheDocument();
    expect(screen.getByTestId('leaderboard-team-guide')).toBeInTheDocument();
  });

  it('我的排名在 Top50 之外：固定条仍展示真实 #me.rank 与分数', async () => {
    boards.friends = makeBoard({
      items: [
        item({ rank: 1, userId: 'u-a', displayName: 'A', score: 300 }),
        item({ rank: 2, userId: 'u-b', displayName: 'B', score: 200 }),
        item({ rank: 3, userId: 'u-c', displayName: 'C', score: 100 }),
      ],
      me: { rank: 87, score: 12, optIn: true },
      total: 120,
    });
    mount('/leaderboard');
    await screen.findByTestId('leaderboard-list');
    expect(screen.getByTestId('leaderboard-me-rank')).toHaveTextContent('#87');
    expect(screen.getByTestId('leaderboard-me-score')).toHaveTextContent('12 XP');
    expect(screen.getByTestId('leaderboard-me')).toHaveTextContent('共 120 人参与');
    expect(document.querySelector('[data-testid^="leaderboard-row-"][data-me="true"]')).toBeNull();
  });

  it('已 opt-in 但榜单仅自己（好友榜）：显示邀请好友引导，不显示隐私引导', async () => {
    boards.friends = soloBoard('friends', true);
    mount('/leaderboard');
    await screen.findByTestId('leaderboard-friends-guide');
    expect(screen.queryByTestId('leaderboard-privacy-guide')).not.toBeInTheDocument();
    expect(screen.getByTestId('leaderboard-invite-link')).toHaveAttribute('href', '/share');
    expect(screen.getByTestId('leaderboard-me-rank')).toHaveTextContent('#1');
  });

  it('空列表：显示「暂无排名数据」空态，me.rank=null 显示未上榜', async () => {
    boards.friends = makeBoard({
      items: [],
      me: { rank: null, score: 0, optIn: true },
      total: 0,
    });
    mount('/leaderboard');
    expect(await screen.findByTestId('leaderboard-empty')).toHaveTextContent('暂无排名数据');
    expect(screen.getByTestId('leaderboard-me-rank')).toHaveTextContent('未上榜');
    expect(screen.getByTestId('leaderboard-me-score')).toHaveTextContent('0 XP');
    expect(screen.queryByTestId('leaderboard-list')).not.toBeInTheDocument();
  });

  it('榜单读取错误（LEADERBOARD_SCOPE_INVALID）：展示错误码文案并可重试', async () => {
    let attempts = 0;
    const baseImpl = m.request.getMockImplementation()!;
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/leaderboard?scope=friends' && ++attempts === 1) {
        throw new ApiError(400, 'LEADERBOARD_SCOPE_INVALID');
      }
      return baseImpl(path, options);
    });
    mount('/leaderboard');
    expect(await screen.findByText('榜单范围无效')).toBeInTheDocument();
    expect(screen.queryByTestId('leaderboard-list')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByTestId('leaderboard-list')).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it('i18n：leaderboard 命名空间 zh/en key 对齐且无禁词', () => {
    function keys(obj: object, prefix = ''): string[] {
      return Object.entries(obj).flatMap(([key, value]) =>
        value && typeof value === 'object'
          ? keys(value as object, `${prefix}${key}.`)
          : [`${prefix}${key}`],
      );
    }
    function values(obj: object): string[] {
      return Object.entries(obj).flatMap(([, value]) =>
        value && typeof value === 'object' ? values(value as object) : [String(value)],
      );
    }
    expect(keys(zh.leaderboard)).toEqual(keys(en.leaderboard));
    expect(values(zh.leaderboard).join('\n')).not.toMatch(/提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/);
    expect(values(en.leaderboard).join('\n')).not.toMatch(
      /\b(odds|bet|betting|wager|stake|deposit|withdraw|prize|jackpot|bonus|purchase|buy)\b/i,
    );
  });
});
