// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { TeamItem } from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { GamesPage } from '@web/pages/GamesPage';
import { TeamPage } from '@web/pages/TeamPage';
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

const FLAG = 'v10.team_challenge';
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

function makeTeam(overrides: Partial<TeamItem> = {}): TeamItem {
  return {
    id: 'team-1',
    code: 'ABCD2345',
    name: 'Alpha Squad',
    ownerId: 'user-1',
    maxMembers: 5,
    memberCount: 2,
    status: 'active',
    members: [
      { userId: 'user-1', displayName: 'Alice', role: 'owner', joinedAt: '2026-12-30T01:00:00.000Z' },
      { userId: 'user-2', displayName: 'Bob', role: 'member', joinedAt: '2026-12-30T02:00:00.000Z' },
    ],
    challenges: [
      {
        code: 'team_rounds_10',
        nameKey: 'teamChallenges.team_rounds_10.name',
        descriptionKey: 'teamChallenges.team_rounds_10.description',
        periodKey: 'lifetime',
        progress: 10,
        target: 10,
        completed: true,
        completedAt: '2026-12-30T03:00:00.000Z',
        rewardHp: 5,
        rewardXp: 10,
        claimed: false,
        claimedAt: null,
      },
      {
        code: 'team_rounds_30',
        nameKey: 'teamChallenges.team_rounds_30.name',
        descriptionKey: 'teamChallenges.team_rounds_30.description',
        periodKey: 'lifetime',
        progress: 4,
        target: 30,
        completed: false,
        completedAt: null,
        rewardHp: 10,
        rewardXp: 20,
        claimed: false,
        claimedAt: null,
      },
    ],
    createdAt: '2026-12-30T01:00:00.000Z',
    ...overrides,
  };
}

function makePoints() {
  return {
    hp: 20,
    xp: 50,
    level: 1,
    nextLevelXp: 100,
    progressPercent: 50,
    todayEarned: { hp: 5, xp: 10 },
  };
}

function mount(path = '/team') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/team" element={<TeamPage />} />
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
    if (path === '/api/teams/me') return { team: null };
    throw new Error(`Unexpected request ${path}`);
  });
});
afterEach(cleanup);

describe('V1.0 M4-F08 团队挑战（v10.team_challenge）', () => {
  it('flag 关闭：显示暂未开放，不发任何业务请求', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([]);
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/team');
    expect(await screen.findByText(/该功能暂未开放/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '团队挑战' })).toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/features']);
  });

  it('未入队：展示创建队伍与按邀请码加入，空态不发额外请求', async () => {
    mount('/team');
    expect(await screen.findByRole('heading', { name: '创建队伍' })).toBeInTheDocument();
    expect(screen.getByText('按邀请码加入')).toBeInTheDocument();
    expect(screen.getByLabelText('队伍名称')).toBeInTheDocument();
    expect(screen.getByLabelText('队伍码')).toBeInTheDocument();
    expect(screen.queryByTestId('team-card')).not.toBeInTheDocument();
    expect(businessCalls().map((call) => call[0])).toEqual(['/api/teams/me']);
  });

  it('创建队伍：二次确认取消不发 POST，确认后 POST /api/teams 并展示队伍', async () => {
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/teams/me') return { team: null };
      if (path === '/api/teams' && options?.method === 'POST') {
        expect(options.body).toEqual({ name: 'Alpha Squad', maxMembers: 5 });
        return { team: makeTeam() };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/team');
    await screen.findByRole('heading', { name: '创建队伍' });
    fireEvent.change(screen.getByLabelText('队伍名称'), { target: { value: '  Alpha Squad  ' } });
    fireEvent.click(screen.getByRole('button', { name: '创建队伍' }));
    expect(await screen.findByText('确认创建队伍？')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByText('确认创建队伍？')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(m.request.mock.calls.some((call) => call[1]?.method === 'POST')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: '创建队伍' }));
    await screen.findByText('确认创建队伍？');
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    expect(await screen.findByTestId('team-card')).toBeInTheDocument();
    expect(screen.getByTestId('team-code')).toHaveTextContent('ABCD2345');
    expect(screen.getByText('Alpha Squad')).toBeInTheDocument();
    expect(screen.getByText('成员 2 / 5')).toBeInTheDocument();
    const post = m.request.mock.calls.find((call) => call[0] === '/api/teams' && call[1]?.method === 'POST');
    expect(post).toBeTruthy();
  });

  it('校验失败（名称为空/队伍码非法）提示且不发请求', async () => {
    mount('/team');
    await screen.findByRole('heading', { name: '创建队伍' });
    fireEvent.click(screen.getByRole('button', { name: '创建队伍' }));
    expect(await screen.findByTestId('team-error')).toHaveTextContent('队伍名称需为');
    fireEvent.change(screen.getByLabelText('队伍码'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: '加入队伍' }));
    expect(await screen.findByTestId('team-error')).toHaveTextContent('请输入 8 位队伍码');
    expect(m.request.mock.calls.some((call) => call[1]?.method === 'POST')).toBe(false);
  });

  it('加入队伍：二次确认后 POST /api/teams/:code/join（码不区分大小写）并刷新为队伍视图', async () => {
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/teams/me') return { team: null };
      if (path === '/api/teams/ABCD2345/join' && options?.method === 'POST') {
        return { team: makeTeam() };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/team');
    await screen.findByText('按邀请码加入');
    fireEvent.change(screen.getByLabelText('队伍码'), { target: { value: 'abcd2345' } });
    fireEvent.click(screen.getByRole('button', { name: '加入队伍' }));
    expect(await screen.findByText('确认加入该队伍？')).toBeInTheDocument();
    expect(screen.getByText(/ABCD2345/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    expect(await screen.findByTestId('team-card')).toBeInTheDocument();
    expect(m.request).toHaveBeenCalledWith('/api/teams/ABCD2345/join', { method: 'POST' });
  });

  it('加入第二队被拒：展示 TEAM_ALREADY_IN_TEAM 文案并回读真实队伍状态', async () => {
    let meCalls = 0;
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/teams/me') {
        meCalls += 1;
        return { team: null };
      }
      if (path === '/api/teams/ABCD2345/join' && options?.method === 'POST') {
        throw new ApiError(409, 'TEAM_ALREADY_IN_TEAM');
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/team');
    await screen.findByText('按邀请码加入');
    fireEvent.change(screen.getByLabelText('队伍码'), { target: { value: 'ABCD2345' } });
    fireEvent.click(screen.getByRole('button', { name: '加入队伍' }));
    await screen.findByText('确认加入该队伍？');
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    expect(await screen.findByTestId('team-error')).toHaveTextContent(
      '你已加入其他队伍，每人只能加入 1 支队伍',
    );
    await waitFor(() => expect(meCalls).toBeGreaterThanOrEqual(2));
  });

  it('加入错误码映射：TEAM_FULL / TEAM_NOT_FOUND 分别提示', async () => {
    let mode: 'full' | 'missing' = 'full';
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/teams/me') return { team: null };
      if (path.endsWith('/join') && options?.method === 'POST') {
        throw new ApiError(409, mode === 'full' ? 'TEAM_FULL' : 'TEAM_NOT_FOUND');
      }
      if (path === '/api/features') return flagsOn([FLAG]);
      throw new Error(`Unexpected request ${path}`);
    });
    const view = mount('/team');
    await screen.findByText('按邀请码加入');
    fireEvent.change(screen.getByLabelText('队伍码'), { target: { value: 'ABCD2345' } });
    fireEvent.click(screen.getByRole('button', { name: '加入队伍' }));
    await screen.findByText('确认加入该队伍？');
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    expect(await screen.findByTestId('team-error')).toHaveTextContent('该队伍人数已满');
    view.unmount();

    mode = 'missing';
    mount('/team');
    await screen.findByText('按邀请码加入');
    fireEvent.change(screen.getByLabelText('队伍码'), { target: { value: 'ZZZZ9999' } });
    fireEvent.click(screen.getByRole('button', { name: '加入队伍' }));
    await screen.findByText('确认加入该队伍？');
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    expect(await screen.findByTestId('team-error')).toHaveTextContent('未找到该队伍');
  });

  it('已入队：展示成员、团队进度与可领取奖励，领取需二次确认', async () => {
    const claimedTeam = makeTeam({
      challenges: makeTeam().challenges.map((challenge) =>
        challenge.code === 'team_rounds_10'
          ? { ...challenge, claimed: true, claimedAt: '2026-12-30T04:00:00.000Z' }
          : challenge,
      ),
    });
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/teams/me') return { team: makeTeam() };
      if (path === '/api/teams/team-1/challenges/team_rounds_10/claim' && options?.method === 'POST') {
        return { team: claimedTeam, points: makePoints(), granted: { hp: 5, xp: 10 } };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/team');
    const card = await screen.findByTestId('team-card');
    expect(within(card).getByText('Alice')).toBeInTheDocument();
    expect(within(card).getByText('Bob')).toBeInTheDocument();
    expect(within(card).getByText('队长')).toBeInTheDocument();
    expect(within(card).getByText('队员')).toBeInTheDocument();
    // 不展示 telegramId 等隐私字段
    expect(JSON.stringify(card.textContent)).not.toContain('telegram');

    const challenge = await screen.findByTestId('team-challenge-team_rounds_10');
    expect(within(challenge).getByText('进度 10 / 10')).toBeInTheDocument();
    expect(within(challenge).getByText('+5 HP · +10 XP')).toBeInTheDocument();
    expect(within(challenge).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '10');
    expect(within(challenge).getByText('已达成')).toBeInTheDocument();

    fireEvent.click(within(challenge).getByRole('button', { name: '领取奖励' }));
    expect(await screen.findByText('确认领取团队奖励？')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(m.request.mock.calls.some((call) => call[0].includes('/claim'))).toBe(false);

    fireEvent.click(within(challenge).getByRole('button', { name: '领取奖励' }));
    await screen.findByText('确认领取团队奖励？');
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    // 更新后的挑战已领取：不再展示领取按钮
    await waitFor(() =>
      expect(
        within(screen.getByTestId('team-challenge-team_rounds_10')).queryByRole('button', {
          name: '领取奖励',
        }),
      ).not.toBeInTheDocument(),
    );
    const updated = screen.getByTestId('team-challenge-team_rounds_10');
    expect(within(updated).getByText(/已领取/)).toBeInTheDocument();
    expect(m.request).toHaveBeenCalledWith('/api/teams/team-1/challenges/team_rounds_10/claim', {
      method: 'POST',
    });
    // 未达成的挑战不显示领取按钮
    const pending = screen.getByTestId('team-challenge-team_rounds_30');
    expect(within(pending).queryByRole('button', { name: '领取奖励' })).not.toBeInTheDocument();
  });

  it('领取错误：TASK_ALREADY_CLAIMED 提示并回读', async () => {
    let meCalls = 0;
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/teams/me') {
        meCalls += 1;
        return { team: makeTeam() };
      }
      if (path.endsWith('/claim') && options?.method === 'POST') {
        throw new ApiError(409, 'TASK_ALREADY_CLAIMED');
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/team');
    const challenge = await screen.findByTestId('team-challenge-team_rounds_10');
    fireEvent.click(within(challenge).getByRole('button', { name: '领取奖励' }));
    await screen.findByText('确认领取团队奖励？');
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    expect(await screen.findByTestId('team-error')).toHaveTextContent('该任务奖励已领取');
    await waitFor(() => expect(meCalls).toBeGreaterThanOrEqual(2));
  });

  it('离开队伍：二次确认取消不发 POST；确认后 POST 并回读', async () => {
    let left = false;
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/teams/me') return { team: left ? null : makeTeam() };
      if (path === '/api/teams/team-1/leave' && options?.method === 'POST') {
        left = true;
        return { left: true, teamId: 'team-1', disbanded: false, newOwnerId: 'user-2' };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/team');
    await screen.findByTestId('team-card');
    fireEvent.click(screen.getByRole('button', { name: '离开队伍' }));
    expect(await screen.findByText('确认离开队伍？')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(m.request.mock.calls.some((call) => call[0].includes('/leave'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '离开队伍' }));
    await screen.findByText('确认离开队伍？');
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: '创建队伍' })).toBeInTheDocument());
    expect(m.request).toHaveBeenCalledWith('/api/teams/team-1/leave', { method: 'POST' });
  });

  it('读取失败：错误码文案与重试', async () => {
    let calls = 0;
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/teams/me') {
        if (++calls === 1) throw new ApiError(403, 'FEATURE_DISABLED');
        return { team: null };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/team');
    await screen.findByRole('button', { name: '重试' });
    expect(screen.getByText('该功能暂未开放')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByRole('heading', { name: '创建队伍' })).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it('游戏大厅入口按 v10.team_challenge 开关显隐', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/games') return { items: [] };
      throw new Error(`Unexpected request ${path}`);
    });
    const view = mount('/games');
    expect(await screen.findByTestId('entry-team')).toHaveAttribute('href', '/team');
    expect(screen.queryByTestId('entry-duel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('entry-chest')).not.toBeInTheDocument();
    view.unmount();

    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([]);
      if (path === '/api/games') return { items: [] };
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/games');
    await screen.findByRole('heading', { name: '游戏大厅' });
    expect(screen.queryByTestId('entry-team')).not.toBeInTheDocument();
  });

  it('团队文案中英 key 对齐且无禁词', () => {
    function keys(x: object, p = ''): string[] {
      return Object.entries(x).flatMap(([k, v]) =>
        typeof v === 'object' && v !== null ? keys(v, p + k + '.') : [p + k],
      );
    }
    expect(keys(zh.team)).toEqual(keys(en.team));
    expect(keys(zh.teamChallenges)).toEqual(keys(en.teamChallenges));
    expect(JSON.stringify([zh.team, zh.teamChallenges])).not.toMatch(
      /投注|赔率|奖金|下注|押注|赌注|充值|提现|返现|返佣|转账/,
    );
    expect(JSON.stringify([en.team, en.teamChallenges])).not.toMatch(
      /\b(odds|bet|betting|wager|stake|deposit|withdraw|prize|jackpot|purchase|buy)\b/i,
    );
  });
});
