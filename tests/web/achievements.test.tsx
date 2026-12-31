// @vitest-environment jsdom
import * as React from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { AchievementItem, PointsMeResponse } from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { AppShell } from '@web/components/AppShell';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { AchievementsPage } from '@web/pages/AchievementsPage';
import { MePage } from '@web/pages/MePage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';
import zh from '@web/i18n/locales/zh';
import en from '@web/i18n/locales/en';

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
    hp: 37,
    xp: 150,
    level: 2,
    nextLevelXp: 300,
    progressPercent: 25,
    todayEarned: { hp: 2, xp: 10 },
    ...overrides,
  };
}

function makeAchievement(overrides: Partial<AchievementItem> = {}): AchievementItem {
  return {
    code: 'first_round',
    name: '首次挑战',
    nameKey: 'achievements.first_round.name',
    descriptionKey: 'achievements.first_round.desc',
    metricKey: 'roundsCount',
    threshold: 1,
    progress: 0,
    unlocked: false,
    unlockedAt: null,
    claimed: false,
    claimedAt: null,
    rewardHp: 5,
    rewardXp: 10,
    badgeKey: 'badge_first_challenge',
    enabled: true,
    sortOrder: 10,
    version: 1,
    ...overrides,
  };
}

function businessCalls() {
  return m.request.mock.calls.filter((call) => call[0] !== '/api/features');
}

function mount(path = '/achievements') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/achievements" element={<AchievementsPage />} />
            <Route element={<AppShell />}>
              <Route path="/" element={<div>home</div>} />
              <Route path="/me" element={<MePage />} />
            </Route>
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

let itemsState: AchievementItem[] = [];
let pointsState: PointsMeResponse = makePoints();

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  m.auth = { status: 'authenticated', user: { id: 'user-1' }, invite: null, sessionVersion: 0 };
  itemsState = [];
  pointsState = makePoints();
  m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
    if (path === '/api/features') return flagsOn();
    if (path === '/api/achievements') return { items: itemsState };
    if (path === '/api/points/me') return pointsState;
    if (path.startsWith('/api/achievements/') && path.endsWith('/claim') && options?.method === 'POST') {
      const code = path.split('/')[3];
      const current = itemsState.find((item) => item.code === code)!;
      const updated = {
        ...current,
        unlocked: true,
        claimed: true,
        claimedAt: '2026-12-29T04:00:00.000Z',
      };
      itemsState = itemsState.map((item) => (item.code === code ? updated : item));
      pointsState = makePoints({ hp: pointsState.hp + current.rewardHp, xp: pointsState.xp + current.rewardXp });
      return {
        achievement: updated,
        points: pointsState,
        granted: { hp: current.rewardHp, xp: current.rewardXp, badgeKey: current.badgeKey },
      };
    }
    throw new Error(`Unexpected request ${path}`);
  });
});

afterEach(cleanup);

describe('M4-F03 Mini App 成就页', () => {
  it('flag 关闭：导航无入口，直接访问不发业务请求也不渲染列表', async () => {
    mountShell();
    await waitFor(() => expect(m.request).toHaveBeenCalledWith('/api/features'));
    const nav = await screen.findByRole('navigation', { name: '首页' });
    expect(within(nav).getByRole('link', { name: '首页' })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: '成就' })).not.toBeInTheDocument();
    cleanup();

    m.request.mockClear();
    mount('/achievements');
    expect(await screen.findByText('该功能暂未开放')).toBeInTheDocument();
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/features']);
    expect(businessCalls()).toHaveLength(0);
    expect(screen.queryByTestId('achievements-list')).not.toBeInTheDocument();
  });

  it('flag 开启：导航出现入口，列表展示 i18n 名称（缺 key 回退 name）、描述、进度、奖励与状态', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn(['v04.achievements']);
      if (path === '/api/achievements') {
        return {
          items: [
            makeAchievement({ code: 'locked_one', name: '未解锁成就', nameKey: 'achievements.unknown_x.name', descriptionKey: 'achievements.unknown_x.desc', progress: 0, threshold: 3 }),
            makeAchievement({ code: 'first_round', progress: 1, unlocked: true }),
            makeAchievement({ code: 'rounds_10', name: '完成 10 次挑战', nameKey: 'achievements.rounds_10.name', descriptionKey: 'achievements.rounds_10.desc', progress: 10, threshold: 10, unlocked: true, claimed: true, claimedAt: '2026-12-29T03:00:00.000Z', rewardHp: 10, rewardXp: 20 }),
          ],
        };
      }
      if (path === '/api/points/me') return makePoints();
      throw new Error(`Unexpected request ${path}`);
    });

    mount();
    await screen.findByTestId('achievements-list');
    expect(m.request).toHaveBeenCalledWith('/api/achievements');
    expect(m.request).toHaveBeenCalledWith('/api/points/me');

    // 顶部 HP/XP
    expect(await screen.findByText('37 HP')).toBeInTheDocument();
    expect(screen.getByText('150 XP')).toBeInTheDocument();

    const locked = screen.getByTestId('achievement-locked_one');
    expect(within(locked).getByText('未解锁成就')).toBeInTheDocument();
    expect(within(locked).getByText('完成条件后即可解锁')).toBeInTheDocument();
    expect(within(locked).getByText('进度 0/3')).toBeInTheDocument();
    expect(within(locked).getByText('+5 HP · +10 XP')).toBeInTheDocument();
    expect(within(locked).getByText('未解锁')).toBeInTheDocument();
    expect(within(locked).queryByRole('button', { name: '领取' })).not.toBeInTheDocument();

    const claimable = screen.getByTestId('achievement-first_round');
    expect(within(claimable).getByText('首次挑战')).toBeInTheDocument();
    expect(within(claimable).getByText('完成 1 次免费挑战')).toBeInTheDocument();
    expect(within(claimable).getByText('进度 1/1')).toBeInTheDocument();
    expect(within(claimable).getByText('可领取')).toBeInTheDocument();
    expect(within(claimable).getByRole('button', { name: '领取' })).toBeInTheDocument();

    const claimed = screen.getByTestId('achievement-rounds_10');
    expect(within(claimed).getByText('完成 10 次挑战')).toBeInTheDocument();
    expect(within(claimed).getByText('已领取')).toBeInTheDocument();
    expect(within(claimed).queryByRole('button', { name: '领取' })).not.toBeInTheDocument();

    expect(m.request.mock.calls.map((call) => call[0]).sort()).toEqual([
      '/api/achievements',
      '/api/features',
      '/api/points/me',
    ]);

    cleanup();
    m.request.mockClear();
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn(['v04.achievements']);
      if (path === '/api/achievements') return { items: [] };
      if (path === '/api/points/me') return makePoints();
      throw new Error(`Unexpected request ${path}`);
    });
    m.auth = {
      status: 'authenticated',
      user: { id: 'user-1', displayName: 'Tester', username: null, languageCode: 'zh', notifyOptIn: true, inviteCode: 'ABCD2345' },
      invite: null,
      sessionVersion: 0,
      updateUser: vi.fn(),
      refreshMe: vi.fn().mockResolvedValue(undefined),
      logout: vi.fn(),
    };
    mount('/me');
    const link = await screen.findByRole('link', { name: /成就/ });
    expect(link).toHaveAttribute('href', '/achievements');
  });

  it('领取成功：POST 领取、刷新顶部 HP/XP 与徽章状态，并防双击', async () => {
    itemsState = [makeAchievement({ unlocked: true, progress: 1 })];
    let releaseClaim!: () => void;
    const claimGate = new Promise<void>((resolve) => {
      releaseClaim = resolve;
    });
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn(['v04.achievements']);
      if (path === '/api/achievements') return { items: itemsState };
      if (path === '/api/points/me') return pointsState;
      if (path === '/api/achievements/first_round/claim' && options?.method === 'POST') {
        await claimGate;
        const current = itemsState[0];
        const updated = {
          ...current,
          unlocked: true,
          claimed: true,
          claimedAt: '2026-12-29T04:00:00.000Z',
        };
        itemsState = [updated];
        pointsState = makePoints({ hp: 42, xp: 160 });
        return {
          achievement: updated,
          points: pointsState,
          granted: { hp: 5, xp: 10, badgeKey: 'badge_first_challenge' },
        };
      }
      throw new Error(`Unexpected request ${path}`);
    });

    mount();
    await screen.findByTestId('achievement-first_round');
    expect(await screen.findByText('37 HP')).toBeInTheDocument();

    const button = screen.getByRole('button', { name: '领取' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() =>
      expect(
        m.request.mock.calls.filter(
          (call) => call[0] === '/api/achievements/first_round/claim' && call[1]?.method === 'POST',
        ),
      ).toHaveLength(1),
    );
    expect(within(screen.getByTestId('achievement-first_round')).getByText('领取中…')).toBeInTheDocument();

    releaseClaim();
    expect(await screen.findByText('42 HP')).toBeInTheDocument();
    expect(screen.getByText('160 XP')).toBeInTheDocument();
    await waitFor(() =>
      expect(within(screen.getByTestId('achievement-first_round')).getByText('已领取')).toBeInTheDocument(),
    );
    expect(within(screen.getByTestId('achievement-first_round')).queryByRole('button', { name: '领取' })).not.toBeInTheDocument();
    expect(await screen.findByText('已领取 +5 HP +10 XP')).toBeInTheDocument();
    // 领取后重新读取成就列表刷新徽章状态
    expect(m.request.mock.calls.filter((call) => call[0] === '/api/achievements').length).toBeGreaterThanOrEqual(2);
  });

  it.each([
    ['ACHIEVEMENT_ALREADY_CLAIMED', 409, '该成就奖励已领取'],
    ['ACHIEVEMENT_NOT_UNLOCKED', 400, '成就尚未解锁'],
    ['ACHIEVEMENT_NOT_FOUND', 404, '未找到该成就'],
    ['FEATURE_DISABLED', 403, '该功能暂未开放'],
    ['FEATURE_APPROVAL_REQUIRED', 403, '该功能需先批准才能开启'],
  ])('领取错误 %s 映射为友好文案', async (code, status, text) => {
    itemsState = [makeAchievement({ unlocked: true, progress: 1 })];
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn(['v04.achievements']);
      if (path === '/api/achievements') return { items: itemsState };
      if (path === '/api/points/me') return pointsState;
      if (options?.method === 'POST') throw new ApiError(status, code);
      throw new Error(`Unexpected request ${path}`);
    });

    mount();
    await screen.findByTestId('achievement-first_round');
    fireEvent.click(screen.getByRole('button', { name: '领取' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
  });

  it('英文界面与新增 i18n key 对齐、无禁词', async () => {
    await i18n.changeLanguage('en');
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn(['v04.achievements']);
      if (path === '/api/achievements') {
        return { items: [makeAchievement({ unlocked: true, progress: 1 })] };
      }
      if (path === '/api/points/me') return makePoints();
      throw new Error(`Unexpected request ${path}`);
    });
    mount();
    expect(await screen.findByRole('heading', { name: 'Achievements' })).toBeInTheDocument();
    expect(await screen.findByText('First challenge')).toBeInTheDocument();
    expect(screen.getByText('Ready to claim')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Claim' })).toBeInTheDocument();

    function keys(x: object, p = ''): string[] {
      return Object.entries(x).flatMap(([k, v]) =>
        typeof v === 'object' ? keys(v as object, p + k + '.') : [p + k],
      );
    }
    for (const ns of ['achievements', 'cosmetics', 'rewards'] as const) {
      expect(keys(zh[ns])).toEqual(keys(en[ns]));
      expect(JSON.stringify(zh[ns])).not.toMatch(/提现|兑换现金|充值|下注|赔率|返佣/);
      expect(JSON.stringify(en[ns])).not.toMatch(/提现|兑换现金|充值|下注|赔率|返佣/);
    }
    for (const file of [
      'apps/web/src/pages/AchievementsPage.tsx',
      'apps/web/src/components/CosmeticsSection.tsx',
      'apps/web/src/components/CosmeticIcon.tsx',
      'apps/web/src/pages/RewardsPage.tsx',
      'apps/admin/src/pages/AchievementsPage.tsx',
      'apps/admin/src/pages/CosmeticsPage.tsx',
      'apps/admin/src/pages/RewardsPage.tsx',
    ]) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/提现|兑换现金|充值|下注|赔率|返佣/);
    }
  });
});
