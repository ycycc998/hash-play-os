// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  ClaimTaskResponse,
  DailySigninStreakInfo,
  InviteOverview,
  PointsMeResponse,
  StreakStatusResponse,
  TaskItem,
  UserPublic,
} from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { HomePage } from '@web/pages/HomePage';
import { TasksPage } from '@web/pages/PointsPage';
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

const ALL_KEYS = ['v11.seasons', 'v11.streak'] as const;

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

function makePoints(overrides: Partial<PointsMeResponse> = {}): PointsMeResponse {
  return {
    hp: 20,
    xp: 40,
    level: 1,
    nextLevelXp: 100,
    progressPercent: 40,
    todayEarned: { hp: 0, xp: 0 },
    ...overrides,
  };
}

function makeSigninTask(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    code: 'daily_signin',
    name: '每日签到',
    nameKey: 'tasks.daily_signin.name',
    descriptionKey: 'tasks.daily_signin.desc',
    kind: 'daily',
    rewardHp: 2,
    rewardXp: 10,
    dailyLimit: 1,
    enabled: true,
    sortOrder: 10,
    version: 1,
    periodKey: '2027-01-01',
    progress: 0,
    target: 1,
    claimable: true,
    claimed: false,
    claimedAt: null,
    claimedCountToday: 0,
    ...overrides,
  };
}

function makeStatus(overrides: Partial<StreakStatusResponse> = {}): StreakStatusResponse {
  return {
    currentStreak: 3,
    longestStreak: 5,
    cycleDay: 3,
    claimedToday: false,
    lastClaimDate: '2026-12-31',
    nextBonusDay: 7,
    ...overrides,
  };
}

function mount(path = '/') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/tasks" element={<TasksPage />} />
          </Routes>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

function mountTasks() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/tasks']}>
        <TasksPage />
      </MemoryRouter>
    </ToastProvider>,
  );
}

let status: StreakStatusResponse;
let afterClaimStatus: StreakStatusResponse | null;
let claimInfo: DailySigninStreakInfo | null;
let claimError: Error | null;
let claimCalls: number;
let streakRequests: number;

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  m.flags = ['v11.streak'];
  claimCalls = 0;
  streakRequests = 0;
  claimError = null;
  claimInfo = null;
  afterClaimStatus = null;
  status = makeStatus();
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
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path === '/api/features') return flagsResponse(m.flags);
    if (path === '/api/points/me') return makePoints();
    if (path === '/api/streak') {
      streakRequests += 1;
      return { ...status };
    }
    if (path === '/api/tasks') {
      return {
        items: [makeSigninTask()],
        periodKey: '2027-01-01',
        timezone: 'Asia/Phnom_Penh',
      };
    }
    if (path === '/api/tasks/daily_signin/claim' && options?.method === 'POST') {
      claimCalls += 1;
      if (claimError) throw claimError;
      if (afterClaimStatus) status = { ...afterClaimStatus };
      const response: ClaimTaskResponse = {
        task: makeSigninTask({ claimable: false, claimed: true, claimedAt: '2027-01-01T04:00:00.000Z' }),
        points: makePoints({ hp: 22, xp: 50 }),
        granted: { hp: 2, xp: 10 },
        ...(claimInfo ? { streak: claimInfo } : {}),
      };
      return response;
    }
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

describe('V1.1 M5-F02 连签胶囊与 7 日日历（v11.streak）', () => {
  it('flag 关闭：首页不渲染连签胶囊、不发 /api/streak 请求', async () => {
    m.flags = [];
    mount('/');
    await screen.findByTestId('growth-card');
    expect(screen.queryByTestId('streak-capsule')).not.toBeInTheDocument();
    expect(screen.queryByTestId('streak-capsule-loading')).not.toBeInTheDocument();
    expect(m.request.mock.calls.some((call) => call[0] === '/api/streak')).toBe(false);
  });

  it('flag 关闭：既有签到任务 UI 不变，领取响应无 streak 字段也能正常入账', async () => {
    m.flags = [];
    claimInfo = null;
    mountTasks();
    await screen.findByText('每日签到');
    fireEvent.click(screen.getByRole('button', { name: '领取' }));
    expect(await screen.findByText('已获得 +2 HP +10 XP')).toBeInTheDocument();
    expect(screen.queryByTestId('streak-sheet')).not.toBeInTheDocument();
    expect(screen.queryByTestId('streak-capsule')).not.toBeInTheDocument();
    expect(m.request.mock.calls.some((call) => call[0] === '/api/streak')).toBe(false);
  });

  it('flag 开启：首页成长卡下方渲染连签胶囊（Flame + 已连续签到 N 天），点击打开底部 Sheet', async () => {
    mount('/');
    const capsule = await screen.findByTestId('streak-capsule');
    expect(capsule).toHaveTextContent('已连续签到 3 天');
    const growth = screen.getByTestId('growth-card');
    expect(growth.compareDocumentPosition(capsule) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(m.request.mock.calls.filter((call) => call[0] === '/api/streak')).toHaveLength(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(capsule);
    const sheet = await screen.findByTestId('streak-sheet');
    expect(sheet).toHaveTextContent('7 日连签');
    expect(within(sheet).getByTestId('streak-sheet-days')).toHaveTextContent('已连续签到 3 天');
    expect(sheet).toHaveTextContent('最长连续 5 天 · 第 3 天 / 共 7 天');
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(7);
  });

  it('未领今日（连续 3 天）：第 1–3 天已领、第 4 天今日可领、第 5–7 天未来；标注基础奖励与第 7 日额外奖励', async () => {
    mount('/');
    fireEvent.click(await screen.findByTestId('streak-capsule'));
    await screen.findByTestId('streak-sheet');
    const states = [1, 2, 3, 4, 5, 6, 7].map(
      (day) => screen.getByTestId(`streak-day-${day}`).getAttribute('data-state'),
    );
    expect(states).toEqual(['claimed', 'claimed', 'claimed', 'today', 'future', 'future', 'future']);
    expect(screen.getByTestId('streak-day-1')).toHaveTextContent('已领');
    expect(screen.getByTestId('streak-day-4')).toHaveTextContent('今日可领');
    expect(screen.getByTestId('streak-day-5')).toHaveTextContent('未到');
    // 基础奖励来自 /api/tasks（+2 HP / +10 XP）
    expect(screen.getByTestId('streak-day-1')).toHaveTextContent('+2 HP');
    expect(screen.getByTestId('streak-day-1')).toHaveTextContent('+10 XP');
    // 第 7 日额外奖励标注
    expect(screen.getByTestId('streak-day-7')).toHaveTextContent('额外 +3 HP');
    expect(screen.getByTestId('streak-day-7')).toHaveTextContent('+6 XP');
    expect(screen.getByTestId('streak-bonus-note')).toHaveTextContent('第 7 日额外 +3 HP · +6 XP');
    expect(screen.getByTestId('streak-claim-button')).toHaveTextContent('今日签到');
    expect(screen.getByTestId('streak-claim-button')).not.toBeDisabled();
    expect(screen.queryByTestId('streak-reset-hint')).not.toBeInTheDocument();
    expect(screen.queryByTestId('streak-new-cycle-hint')).not.toBeInTheDocument();
  });

  it('今日已领：第 1..cycleDay 已领、其余未来，按钮置灰为「今日已签到」', async () => {
    status = makeStatus({ currentStreak: 2, cycleDay: 2, claimedToday: true, lastClaimDate: '2027-01-01' });
    mount('/');
    const capsule = await screen.findByTestId('streak-capsule');
    expect(capsule).toHaveTextContent('已连续签到 2 天');
    fireEvent.click(capsule);
    await screen.findByTestId('streak-sheet');
    const states = [1, 2, 3, 4, 5, 6, 7].map(
      (day) => screen.getByTestId(`streak-day-${day}`).getAttribute('data-state'),
    );
    expect(states).toEqual(['claimed', 'claimed', 'future', 'future', 'future', 'future', 'future']);
    const button = screen.getByTestId('streak-claim-button');
    expect(button).toHaveTextContent('今日已签到');
    expect(button).toBeDisabled();
  });

  it('已断签（currentStreak=0 且有历史）：7 日全空仅第 1 日可领，展示断签提示', async () => {
    status = makeStatus({ currentStreak: 0, longestStreak: 5, cycleDay: 1, claimedToday: false, lastClaimDate: '2026-12-20' });
    mount('/');
    const capsule = await screen.findByTestId('streak-capsule');
    expect(capsule).toHaveTextContent('已连续签到 0 天');
    fireEvent.click(capsule);
    await screen.findByTestId('streak-sheet');
    const states = [1, 2, 3, 4, 5, 6, 7].map(
      (day) => screen.getByTestId(`streak-day-${day}`).getAttribute('data-state'),
    );
    expect(states).toEqual(['today', 'future', 'future', 'future', 'future', 'future', 'future']);
    expect(screen.getByTestId('streak-reset-hint')).toHaveTextContent('上次签到已中断');
    expect(screen.getByTestId('streak-claim-button')).not.toBeDisabled();
  });

  it('新用户（从未签到）：7 日全空第 1 日可领，无断签提示', async () => {
    status = makeStatus({ currentStreak: 0, longestStreak: 0, cycleDay: 1, claimedToday: false, lastClaimDate: null });
    mount('/');
    fireEvent.click(await screen.findByTestId('streak-capsule'));
    await screen.findByTestId('streak-sheet');
    expect(screen.getByTestId('streak-day-1').getAttribute('data-state')).toBe('today');
    expect(screen.getByTestId('streak-day-1')).toHaveTextContent('今日可领');
    expect(screen.getByTestId('streak-day-2').getAttribute('data-state')).toBe('future');
    expect(screen.queryByTestId('streak-reset-hint')).not.toBeInTheDocument();
  });

  it('第 7 日已领且今日未领（cycleDay=7）：第 1 日为新循环今日可领，其余已领并提示新一轮', async () => {
    status = makeStatus({ currentStreak: 7, longestStreak: 7, cycleDay: 7, claimedToday: false, lastClaimDate: '2026-12-31' });
    mount('/');
    fireEvent.click(await screen.findByTestId('streak-capsule'));
    await screen.findByTestId('streak-sheet');
    const states = [1, 2, 3, 4, 5, 6, 7].map(
      (day) => screen.getByTestId(`streak-day-${day}`).getAttribute('data-state'),
    );
    expect(states).toEqual(['today', 'claimed', 'claimed', 'claimed', 'claimed', 'claimed', 'claimed']);
    expect(screen.getByTestId('streak-new-cycle-hint')).toHaveTextContent('上一轮 7 日已完成');
  });

  it('领取成功（无额外奖励）：防双击仅 1 次 POST，toast 基础奖励，随后刷新连签数字与日历', async () => {
    afterClaimStatus = makeStatus({
      currentStreak: 4,
      longestStreak: 5,
      cycleDay: 4,
      claimedToday: true,
      lastClaimDate: '2027-01-01',
    });
    claimInfo = { currentStreak: 4, cycleDay: 4, bonusGranted: false, bonusHp: 0, bonusXp: 0 };
    mount('/');
    fireEvent.click(await screen.findByTestId('streak-capsule'));
    const button = await screen.findByTestId('streak-claim-button');
    const loadsBefore = streakRequests;
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);

    expect(await screen.findByText('已获得 +2 HP +10 XP')).toBeInTheDocument();
    expect(claimCalls).toBe(1);
    const posts = m.request.mock.calls.filter((call) => call[1]?.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]![0]).toBe('/api/tasks/daily_signin/claim');
    await waitFor(() =>
      expect(screen.getByTestId('streak-claim-button')).toHaveTextContent('今日已签到'),
    );
    expect(screen.getByTestId('streak-claim-button')).toBeDisabled();
    expect(screen.getByTestId('streak-sheet-days')).toHaveTextContent('已连续签到 4 天');
    expect(streakRequests).toBeGreaterThan(loadsBefore);
    expect(screen.getByTestId('streak-day-4').getAttribute('data-state')).toBe('claimed');
    expect(screen.getByTestId('streak-day-5').getAttribute('data-state')).toBe('future');
    expect(screen.queryByText('连签额外奖励 +3 HP · +6 XP')).not.toBeInTheDocument();
    expect(screen.queryByText('连签已重置')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('streak-capsule')).toHaveTextContent('已连续签到 4 天'),
    );
  });

  it('第 7 日领取：bonusGranted=true 时在基础 toast 后补充展示额外奖励并刷新到已领', async () => {
    status = makeStatus({ currentStreak: 6, longestStreak: 6, cycleDay: 6, claimedToday: false, lastClaimDate: '2026-12-31' });
    afterClaimStatus = makeStatus({
      currentStreak: 7,
      longestStreak: 7,
      cycleDay: 7,
      claimedToday: true,
      lastClaimDate: '2027-01-01',
    });
    claimInfo = { currentStreak: 7, cycleDay: 7, bonusGranted: true, bonusHp: 3, bonusXp: 6 };
    mount('/');
    fireEvent.click(await screen.findByTestId('streak-capsule'));
    await screen.findByTestId('streak-sheet');
    expect(screen.getByTestId('streak-day-7').getAttribute('data-state')).toBe('today');
    fireEvent.click(screen.getByTestId('streak-claim-button'));

    expect(await screen.findByText('已获得 +2 HP +10 XP')).toBeInTheDocument();
    expect(await screen.findByText('连签额外奖励 +3 HP · +6 XP')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('streak-sheet-days')).toHaveTextContent('已连续签到 7 天'),
    );
    expect(screen.getByTestId('streak-day-7').getAttribute('data-state')).toBe('claimed');
  });

  it('断签后领取：currentStreak 回 1 时提示「连签已重置」', async () => {
    status = makeStatus({ currentStreak: 0, longestStreak: 5, cycleDay: 1, claimedToday: false, lastClaimDate: '2026-12-20' });
    afterClaimStatus = makeStatus({
      currentStreak: 1,
      longestStreak: 5,
      cycleDay: 1,
      claimedToday: true,
      lastClaimDate: '2027-01-01',
    });
    claimInfo = { currentStreak: 1, cycleDay: 1, bonusGranted: false, bonusHp: 0, bonusXp: 0 };
    mount('/');
    fireEvent.click(await screen.findByTestId('streak-capsule'));
    await screen.findByTestId('streak-sheet');
    fireEvent.click(screen.getByTestId('streak-claim-button'));

    expect(await screen.findByText('已获得 +2 HP +10 XP')).toBeInTheDocument();
    expect(await screen.findByText('连签已重置')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('streak-sheet-days')).toHaveTextContent('已连续签到 1 天'),
    );
    expect(screen.getByTestId('streak-day-1').getAttribute('data-state')).toBe('claimed');
    expect(screen.queryByTestId('streak-reset-hint')).not.toBeInTheDocument();
  });

  it.each([
    ['TASK_ALREADY_CLAIMED', 409, '该任务奖励已领取'],
    ['TASK_DISABLED', 403, '该任务暂未开放'],
    ['FEATURE_DISABLED', 403, '该功能暂未开放'],
  ])('领取错误 %s：展示错误码文案并回读连签状态', async (code, httpStatus, text) => {
    claimError = new ApiError(httpStatus, code);
    mount('/');
    fireEvent.click(await screen.findByTestId('streak-capsule'));
    await screen.findByTestId('streak-sheet');
    const before = streakRequests;
    fireEvent.click(screen.getByTestId('streak-claim-button'));
    expect(await screen.findByTestId('streak-error')).toHaveTextContent(text);
    await waitFor(() => expect(streakRequests).toBeGreaterThan(before));
    expect(screen.getByTestId('streak-claim-button')).toHaveTextContent('今日签到');
  });

  it('连签相关中英文案 key 对齐且无禁词', () => {
    function keys(obj: object, prefix = ''): string[] {
      return Object.entries(obj).flatMap(([key, value]) =>
        value && typeof value === 'object'
          ? keys(value as object, `${prefix}${key}.`)
          : [`${prefix}${key}`],
      );
    }
    expect(keys(zh.streak)).toEqual(keys(en.streak));
    expect(JSON.stringify(zh.streak)).not.toMatch(/提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/);
    expect(JSON.stringify(en.streak)).not.toMatch(/\b(odds|bet|betting|wager|stake|deposit|withdraw|prize|jackpot)\b/i);
  });
});
