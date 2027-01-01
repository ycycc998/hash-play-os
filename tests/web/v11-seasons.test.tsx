// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  ClaimSeasonResponse,
  InviteOverview,
  PointsMeResponse,
  SeasonCurrentResponse,
  SeasonItem,
  SeasonsMeResponse,
  SeasonTaskItem,
  UserPublic,
} from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { HomePage } from '@web/pages/HomePage';
import { MePage } from '@web/pages/MePage';
import { SeasonPage } from '@web/pages/SeasonPage';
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

const ALL_KEYS = [
  'v11.seasons',
  'v11.streak',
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

const SERVER_TIME = '2027-01-01T04:00:00.000Z';

function makeSeason(overrides: Partial<SeasonItem> = {}): SeasonItem {
  return {
    id: 'season-1',
    code: 'v11_s1_free',
    name: '主测试赛季',
    status: 'active',
    effectiveStatus: 'active',
    startsAt: '2026-12-22T04:00:00.000Z',
    endsAt: '2027-01-05T04:00:00.000Z',
    timezone: 'Asia/Phnom_Penh',
    taskCount: 3,
    claimedCount: 0,
    claimedHp: 0,
    claimedXp: 0,
    ...overrides,
  };
}

function makeTasks(): SeasonTaskItem[] {
  return [
    {
      code: 's_play_5',
      metric: 'game_rounds',
      target: 5,
      rewardHp: 3,
      rewardXp: 6,
      sortOrder: 10,
      progress: 5,
      completed: true,
      claimable: true,
      claimed: false,
      claimedAt: null,
    },
    {
      code: 's_signin_3',
      metric: 'daily_signin',
      target: 3,
      rewardHp: 2,
      rewardXp: 4,
      sortOrder: 20,
      progress: 1,
      completed: false,
      claimable: false,
      claimed: false,
      claimedAt: null,
    },
    {
      code: 's_puzzle_1',
      metric: 'puzzle_solved',
      target: 1,
      rewardHp: 3,
      rewardXp: 6,
      sortOrder: 30,
      progress: 1,
      completed: true,
      claimable: false,
      claimed: true,
      claimedAt: '2026-12-30T04:00:00.000Z',
    },
  ];
}

function makePoints(overrides: Partial<PointsMeResponse> = {}): PointsMeResponse {
  return {
    hp: 10,
    xp: 20,
    level: 1,
    nextLevelXp: 100,
    progressPercent: 20,
    todayEarned: { hp: 0, xp: 0 },
    ...overrides,
  };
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

function mount(path = '/season') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/season" element={<SeasonPage />} />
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

let current: SeasonCurrentResponse;
let meHistory: SeasonsMeResponse;
let claimResult: (taskCode: string) => ClaimSeasonResponse;
let claimError: Error | null;
let claimCalls: number;

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  m.flags = ['v11.seasons'];
  claimError = null;
  claimCalls = 0;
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
  current = {
    season: makeSeason(),
    tasks: makeTasks(),
    serverTime: SERVER_TIME,
  };
  meHistory = {
    items: [
      makeSeason({
        id: 'season-old',
        code: 'v11_s0_free',
        name: '上一期免费赛季',
        status: 'ended',
        effectiveStatus: 'ended',
        claimedCount: 2,
        claimedHp: 5,
        claimedXp: 10,
      }),
    ],
    totals: { claimedCount: 2, claimedHp: 5, claimedXp: 10 },
  };
  claimResult = (taskCode) => {
    const task = current.tasks.find((item) => item.code === taskCode)!;
    const claimedTask: SeasonTaskItem = {
      ...task,
      claimable: false,
      claimed: true,
      claimedAt: '2027-01-01T04:00:05.000Z',
    };
    return {
      season: {
        ...(current.season as SeasonItem),
        claimedCount: (current.season?.claimedCount ?? 0) + 1,
        claimedHp: (current.season?.claimedHp ?? 0) + task.rewardHp,
        claimedXp: (current.season?.claimedXp ?? 0) + task.rewardXp,
      },
      task: claimedTask,
      points: makePoints({ hp: 13, xp: 26 }),
      granted: { hp: task.rewardHp, xp: task.rewardXp },
    };
  };
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path === '/api/features') return flagsResponse(m.flags);
    if (path === '/api/seasons/current') return JSON.parse(JSON.stringify(current));
    if (path === '/api/seasons/me') return JSON.parse(JSON.stringify(meHistory));
    if (path === '/api/points/me') return makePoints();
    if (path === '/api/tasks') return { items: [] };
    if (path.includes('qr.png')) return new Blob(['png'], { type: 'image/png' });
    if (path.startsWith('/api/seasons/') && path.endsWith('/claim') && options?.method === 'POST') {
      claimCalls += 1;
      if (claimError) throw claimError;
      const body = options.body as { taskCode: string };
      const res = claimResult(body.taskCode);
      const code = decodeURIComponent(path.split('/')[3]!);
      expect(code).toBe('v11_s1_free');
      current = { ...current, season: res.season, tasks: current.tasks.map((t) => (t.code === res.task.code ? res.task : t)) };
      return res;
    }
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

describe('V1.1 M5-F01 Mini App 赛季页（v11.seasons）', () => {
  it('flag 关闭：直接访问 /season 显示未开放说明，零业务请求', async () => {
    m.flags = [];
    mount('/season');
    expect(await screen.findByTestId('season-unavailable')).toHaveTextContent('该功能暂未开放');
    expect(screen.getByRole('heading', { name: '免费赛季' })).toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/features']);
  });

  it('flag 关闭：首页与「我的」不渲染赛季入口，也不请求赛季接口', async () => {
    m.flags = [];
    const home = mount('/');
    await waitFor(() => expect(m.request).toHaveBeenCalledWith('/api/features'));
    await screen.findByTestId('growth-card');
    expect(screen.queryByTestId('home-season-link')).not.toBeInTheDocument();
    expect(m.request.mock.calls.some((call) => String(call[0]).startsWith('/api/seasons'))).toBe(false);
    home.unmount();

    mount('/me');
    await waitFor(() => expect(screen.queryByTestId('me-link-campaigns')).not.toBeInTheDocument());
    expect(screen.queryByTestId('me-link-season')).not.toBeInTheDocument();
  });

  it('flag 开启：首页与「我的」渲染赛季入口（链接 /season）', async () => {
    const home = mount('/');
    const homeLink = await screen.findByTestId('home-season-link');
    expect(homeLink).toHaveAttribute('href', '/season');
    expect(homeLink).toHaveTextContent('免费赛季');
    home.unmount();

    mount('/me');
    const meLink = await screen.findByTestId('me-link-season');
    expect(meLink).toHaveAttribute('href', '/season');
  });

  it('无进行中赛季：显示空态「暂无进行中的赛季」并展示历史赛季（只读）', async () => {
    current = { season: null, tasks: [], serverTime: SERVER_TIME };
    mount('/season');
    expect(await screen.findByText('暂无进行中的赛季')).toBeInTheDocument();
    const history = await screen.findByTestId('season-history');
    expect(history).toHaveTextContent('上一期免费赛季');
    expect(history).toHaveTextContent('已结束');
    expect(within(history).getByText('已领 2 项 · +5 HP · +10 XP')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '领取' })).not.toBeInTheDocument();
    expect(m.request.mock.calls.some((call) => call[0] === '/api/seasons/me')).toBe(true);
  });

  it('无进行中赛季且无历史：历史区显示空态且全部为 0', async () => {
    current = { season: null, tasks: [], serverTime: SERVER_TIME };
    meHistory = { items: [], totals: { claimedCount: 0, claimedHp: 0, claimedXp: 0 } };
    mount('/season');
    expect(await screen.findByTestId('season-history-empty')).toHaveTextContent('暂无历史赛季');
    expect(screen.getByText('暂无进行中的赛季')).toBeInTheDocument();
  });

  it('进行中赛季：赛季头/倒计时（UTC+7）/进度卡/任务三态与奖励胶囊', async () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(SERVER_TIME));
    mount('/season');
    const header = await screen.findByTestId('season-header');
    expect(header).toHaveTextContent('主测试赛季');
    expect(screen.getByTestId('season-status')).toHaveTextContent('进行中');
    expect(screen.getByTestId('season-countdown')).toHaveTextContent('距结束 4 天 00:00:00');
    expect(header).toHaveTextContent('2026-12-22 11:00 至 2027-01-05 11:00（UTC+7）');
    expect(screen.getByTestId('season-points')).toHaveTextContent('10 HP');
    expect(screen.getByTestId('season-points')).toHaveTextContent('20 XP');
    expect(screen.getByTestId('season-progress')).toHaveTextContent('已完成 2 / 3');
    expect(screen.getByTestId('season-progress')).toHaveTextContent('已领 +0 HP · +0 XP');

    const play = screen.getByTestId('season-task-s_play_5');
    expect(play).toHaveTextContent('完成 5 次免费挑战');
    expect(play).toHaveTextContent('+3 HP · +6 XP');
    expect(play).toHaveTextContent('5/5');
    expect(screen.getByTestId('season-claim-s_play_5')).toHaveTextContent('领取');

    const signin = screen.getByTestId('season-task-s_signin_3');
    expect(signin).toHaveTextContent('1/3');
    expect(screen.getByTestId('season-status-s_signin_3')).toHaveTextContent('未达标');
    expect(screen.queryByTestId('season-claim-s_signin_3')).not.toBeInTheDocument();

    const puzzle = screen.getByTestId('season-task-s_puzzle_1');
    expect(screen.getByTestId('season-status-s_puzzle_1')).toHaveTextContent('已领取');
    expect(puzzle).toHaveTextContent('+3 HP · +6 XP');
    expect(screen.queryByTestId('season-claim-s_puzzle_1')).not.toBeInTheDocument();
    nowSpy.mockRestore();
  });

  it('领取成功：防双击仅 1 次 POST，刷新任务/汇总/顶部 HP·XP 并广播积分变更', async () => {
    mount('/season');
    const button = await screen.findByTestId('season-claim-s_play_5');
    const events: string[] = [];
    const listener = () => events.push('points');
    window.addEventListener(POINTS_CHANGED_EVENT, listener);

    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(screen.getByTestId('season-status-s_play_5')).toHaveTextContent('已领取'));
    expect(claimCalls).toBe(1);
    const postCalls = m.request.mock.calls.filter((call) => call[1]?.method === 'POST');
    expect(postCalls).toHaveLength(1);
    expect(postCalls[0]![0]).toBe('/api/seasons/v11_s1_free/claim');
    expect(postCalls[0]![1]?.body).toEqual({ taskCode: 's_play_5' });

    expect(screen.queryByTestId('season-claim-s_play_5')).not.toBeInTheDocument();
    expect(screen.getByTestId('season-points')).toHaveTextContent('13 HP');
    expect(screen.getByTestId('season-points')).toHaveTextContent('26 XP');
    expect(screen.getByTestId('season-progress')).toHaveTextContent('已领 +3 HP · +6 XP');
    expect(screen.getByTestId('season-progress')).not.toHaveTextContent('已领 +0 HP · +0 XP');
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(await screen.findByText('已领取 +3 HP · +6 XP')).toBeInTheDocument();
    window.removeEventListener(POINTS_CHANGED_EVENT, listener);
  });

  it.each([
    ['SEASON_TASK_NOT_COMPLETED', 409, '赛季任务尚未完成'],
    ['SEASON_ALREADY_CLAIMED', 409, '该赛季任务奖励已领取'],
    ['SEASON_ENDED', 403, '赛季未开始或已结束'],
    ['SEASON_NOT_FOUND', 404, '未找到该赛季'],
    ['FEATURE_DISABLED', 403, '该功能暂未开放'],
  ])('领取错误码 %s：展示友好文案并回读真实列表', async (code, status, message) => {
    claimError = new ApiError(status, code);
    mount('/season');
    const button = await screen.findByTestId('season-claim-s_play_5');
    const before = m.request.mock.calls.filter((call) => call[0] === '/api/seasons/current').length;
    fireEvent.click(button);
    expect(await screen.findByTestId('season-error')).toHaveTextContent(message);
    await waitFor(() =>
      expect(
        m.request.mock.calls.filter((call) => call[0] === '/api/seasons/current').length,
      ).toBeGreaterThan(before),
    );
  });

  it('已结束赛季：只读（无领取按钮），展示已结束与已领合计', async () => {
    current = {
      season: makeSeason({ status: 'ended', effectiveStatus: 'ended', claimedCount: 1, claimedHp: 3, claimedXp: 6 }),
      tasks: makeTasks().map((task) => ({ ...task, claimable: false })),
      serverTime: SERVER_TIME,
    };
    mount('/season');
    expect(await screen.findByTestId('season-status')).toHaveTextContent('已结束');
    expect(screen.getByTestId('season-readonly')).toHaveTextContent('赛季已结束，仅可查看');
    expect(screen.getByTestId('season-countdown')).toHaveTextContent('已结束');
    expect(screen.queryByRole('button', { name: '领取' })).not.toBeInTheDocument();
    // completed 但未领取在只读态显示「已达标」
    expect(screen.getByTestId('season-status-s_play_5')).toHaveTextContent('已达标');
    expect(screen.getByTestId('season-status-s_puzzle_1')).toHaveTextContent('已领取');
  });

  it('未开始赛季：显示距开始倒计时（UTC+7）与只读提示', async () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(SERVER_TIME));
    current = {
      season: makeSeason({
        status: 'active',
        effectiveStatus: 'upcoming',
        startsAt: '2027-01-03T04:00:00.000Z',
        endsAt: '2027-01-17T04:00:00.000Z',
      }),
      tasks: makeTasks().map((task) => ({ ...task, claimable: false })),
      serverTime: SERVER_TIME,
    };
    mount('/season');
    expect(await screen.findByTestId('season-status')).toHaveTextContent('未开始');
    expect(screen.getByTestId('season-countdown')).toHaveTextContent('距开始 2 天 00:00:00');
    expect(screen.getByTestId('season-readonly')).toHaveTextContent('赛季尚未开始，开始后可领取');
    expect(screen.queryByRole('button', { name: '领取' })).not.toBeInTheDocument();
    nowSpy.mockRestore();
  });

  it('i18n：seasons 命名空间 zh/en key 对齐且无禁词', () => {
    function keys(obj: object, prefix = ''): string[] {
      return Object.entries(obj).flatMap(([key, value]) =>
        value && typeof value === 'object'
          ? keys(value as object, `${prefix}${key}.`)
          : [`${prefix}${key}`],
      );
    }
    function leaves(obj: object): string[] {
      return Object.entries(obj).flatMap(([, value]) =>
        value && typeof value === 'object'
          ? leaves(value as object)
          : [String(value)],
      );
    }
    expect(keys(zh.seasons)).toEqual(keys(en.seasons));
    expect(keys(zh.streak)).toEqual(keys(en.streak));
    const zhText = [...leaves(zh.seasons), ...leaves(zh.streak)].join('\n');
    const enText = [...leaves(en.seasons), ...leaves(en.streak)].join('\n');
    expect(zhText).not.toMatch(/提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/);
    expect(enText).not.toMatch(/\b(odds|bet|betting|wager|stake|deposit|withdraw|prize|jackpot|bonus|purchase|buy)\b/i);
  });

  it('禁词扫描：apps/web/src 与 apps/admin/src 源码 0 命中', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join, resolve } = await import('node:path');
    const root = resolve(process.cwd());
    const dirs = [join(root, 'apps/web/src'), join(root, 'apps/admin/src')];
    const banned = /提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/;
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx|css)$/.test(entry)) {
          const content = readFileSync(full, 'utf8');
          const match = banned.exec(content);
          if (match) hits.push(`${full.slice(root.length + 1)}: ${match[0]}`);
        }
      }
    };
    for (const dir of dirs) walk(dir);
    expect(hits).toEqual([]);
  });
});
