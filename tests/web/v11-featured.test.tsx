// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  FeaturedTodayResponse,
  InviteOverview,
  PointsMeResponse,
  UserPublic,
} from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { HomePage } from '@web/pages/HomePage';
import { GamesPage } from '@web/pages/GamesPage';
import { ApiError } from '@web/lib/api';
import { POINTS_CHANGED_EVENT } from '@web/lib/points';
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

const ALL_KEYS = ['v11.featured', 'v11.leaderboard', 'v11.seasons', 'v10.games.duel'] as const;

function flagsResponse(keys: string[]) {
  return { items: ALL_KEYS.map((key) => ({ key, enabled: keys.includes(key) })) };
}

const USER: UserPublic = {
  id: 'user-1',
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

function gameModule(code: string, enabled: boolean, sortOrder: number) {
  return {
    code,
    name: code,
    nameKey: `games.${code}.name`,
    enabled,
    rulesVersion: 1,
    sortOrder,
    rules: { derivation: 'v1', options: [], summaryKey: 'games.summary' },
  };
}

function featured(overrides: Partial<FeaturedTodayResponse> = {}): FeaturedTodayResponse {
  return {
    date: '2027-01-01',
    gameCode: 'parity',
    bonusHp: 1,
    bonusXp: 2,
    completedToday: false,
    ...overrides,
  };
}

function mountGames(initial: string = '/games') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[initial]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route
              path="/games"
              element={
                <>
                  <GamesPage />
                </>
              }
            />
            <Route path="/games/:code" element={<div data-testid="game-page-probe">game</div>} />
            <Route path="/" element={<HomePage />} />
          </Routes>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

function mountHome() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/']}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/games/:code" element={<div data-testid="game-page-probe">game</div>} />
          </Routes>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

function featuredCalls() {
  return m.request.mock.calls.filter((call) => call[0] === '/api/featured/today');
}

let featuredData: FeaturedTodayResponse | null;
let featuredError: Error | null;
let featuredQueue: Array<FeaturedTodayResponse | Error>;

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  m.flags = ['v11.featured'];
  featuredData = featured();
  featuredError = null;
  featuredQueue = [];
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
  m.request.mockImplementation(async (path: string) => {
    if (path === '/api/features') return flagsResponse(m.flags);
    if (path === '/api/featured/today') {
      const next = featuredQueue.shift();
      if (next instanceof Error) throw next;
      if (next !== undefined) return next;
      if (featuredError) throw featuredError;
      return featuredData;
    }
    if (path === '/api/games') return { items: [gameModule('parity', true, 0)] };
    if (path === '/api/games/commitment') {
      return { serverSeedHash: 'a'.repeat(64), createdAt: '2027-01-01T00:00:00.000Z', previousRound: null };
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

describe('V1.1 M5-F04「今日精选」卡片（v11.featured）', () => {
  it('flag 关闭：首页与大厅均不渲染精选卡片，也不请求 /api/featured/today', async () => {
    m.flags = [];
    const home = mountHome();
    await screen.findByTestId('growth-card');
    expect(screen.queryByTestId('home-featured-card')).not.toBeInTheDocument();
    expect(featuredCalls()).toHaveLength(0);
    home.unmount();

    mountGames('/games');
    await screen.findByTestId('game-card-parity');
    expect(screen.queryByTestId('featured-card')).not.toBeInTheDocument();
    expect(featuredCalls()).toHaveLength(0);
  });

  it('首页快捷入口区：渲染精选卡片（玩法图标/名称、固定奖励 +1 HP · +2 XP、链接 /games/:code）', async () => {
    mountHome();
    const card = await screen.findByTestId('home-featured-card');
    expect(card).toHaveAttribute('href', '/games/parity');
    expect(card).toHaveAttribute('data-game-code', 'parity');
    expect(card).toHaveAttribute('data-completed', 'false');
    expect(card).toHaveTextContent('今日精选');
    expect(card).toHaveTextContent('单双挑战');
    expect(card).toHaveTextContent('今日首次完成 +1 HP · +2 XP');
    expect(screen.queryByTestId('home-featured-card-done')).not.toBeInTheDocument();
    expect(featuredCalls()).toHaveLength(1);
  });

  it('大厅：精选卡片位于游戏列表上方，展示名称与固定奖励，未完成时不显示已完成勾', async () => {
    mountGames('/games');
    const card = await screen.findByTestId('featured-card');
    const gameCard = await screen.findByTestId('game-card-parity');
    expect(card).toHaveAttribute('href', '/games/parity');
    expect(card).toHaveTextContent('今日精选');
    expect(card).toHaveTextContent('单双挑战');
    expect(card).toHaveTextContent('今日首次完成 +1 HP · +2 XP');
    expect(screen.queryByTestId('featured-card-done')).not.toBeInTheDocument();
    // 精选卡片在游戏列表（首个游戏卡片）之前
    expect(card.compareDocumentPosition(gameCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('completedToday=true：显示已完成勾；奖励数值来自 API（bonusHp/bonusXp 非写死）', async () => {
    featuredData = featured({ gameCode: 'high-low', bonusHp: 2, bonusXp: 4, completedToday: true });
    mountGames('/games');
    const card = await screen.findByTestId('featured-card');
    expect(card).toHaveAttribute('data-game-code', 'high-low');
    expect(card).toHaveAttribute('data-completed', 'true');
    const done = screen.getByTestId('featured-card-done');
    expect(done).toHaveTextContent('今日已完成');
    expect(card).toHaveTextContent('大小挑战');
    expect(card).toHaveTextContent('今日首次完成 +2 HP · +4 XP');
  });

  it('gameCode=null：整卡不渲染（无假入口），仍可能请求过接口', async () => {
    featuredData = featured({ gameCode: null, completedToday: false });
    mountGames('/games');
    await screen.findByTestId('game-card-parity');
    await waitFor(() => expect(featuredCalls()).toHaveLength(1));
    expect(screen.queryByTestId('featured-card')).not.toBeInTheDocument();
    expect(screen.queryByText('今日精选')).not.toBeInTheDocument();
  });

  it('点击精选卡片进入 /games/:code（玩法页逻辑不变）', async () => {
    mountGames('/games');
    const card = await screen.findByTestId('featured-card');
    fireEvent.click(card);
    expect(await screen.findByTestId('game-page-probe')).toBeInTheDocument();
  });

  it('监听 POINTS_CHANGED_EVENT：完成后重新请求并显示已完成勾', async () => {
    featuredQueue.push(featured({ completedToday: false }), featured({ completedToday: true }));
    mountGames('/games');
    await screen.findByTestId('featured-card');
    expect(featuredCalls()).toHaveLength(1);
    expect(screen.queryByTestId('featured-card-done')).not.toBeInTheDocument();

    window.dispatchEvent(new Event(POINTS_CHANGED_EVENT));
    await waitFor(() => expect(featuredCalls().length).toBeGreaterThanOrEqual(2));
    const done = await screen.findByTestId('featured-card-done');
    expect(done).toHaveTextContent('今日已完成');
  });

  it('接口失败（FEATURE_DISABLED/网络错误）：不渲染假入口、不崩溃', async () => {
    featuredError = new ApiError(403, 'FEATURE_DISABLED');
    mountGames('/games');
    await screen.findByTestId('game-card-parity');
    await waitFor(() => expect(featuredCalls()).toHaveLength(1));
    expect(screen.queryByTestId('featured-card')).not.toBeInTheDocument();
  });

  it('i18n：featured 命名空间 zh/en key 对齐且无禁词', () => {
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
    expect(keys(zh.featured)).toEqual(keys(en.featured));
    expect(values(zh.featured).join('\n')).not.toMatch(/提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/);
    expect(values(en.featured).join('\n')).not.toMatch(
      /\b(odds|bet|betting|wager|stake|deposit|withdraw|prize|jackpot|bonus|purchase|buy)\b/i,
    );
  });
});
