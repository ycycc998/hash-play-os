// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  PointsMeResponse,
  PuzzleItem,
  PuzzleTodayResponse,
  SubmitPuzzleResponse,
} from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { PuzzlesPage } from '@web/pages/PuzzlesPage';
import { MePage } from '@web/pages/MePage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';
import zh from '@web/i18n/locales/zh';
import en from '@web/i18n/locales/en';

const m = vi.hoisted(() => ({
  request: vi.fn(),
  auth: {} as Record<string, unknown>,
  flags: [] as string[],
}));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ ...m.auth, request: m.request }),
}));

const FLAG = 'v10.games.puzzle';
const ALL_KEYS = [
  'v04.achievements',
  'v04.rewards',
  'v05.campaigns',
  'v05.feedback',
  'v10.games.racing',
  'v10.games.puzzle',
] as const;

function flagsOn(keys: string[]) {
  return { items: ALL_KEYS.map((key) => ({ key, enabled: keys.includes(key) })) };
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

function makePuzzle(overrides: Partial<PuzzleItem> = {}): PuzzleItem {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    periodKey: '2026-12-30',
    difficulty: 'normal',
    promptKey: 'puzzles.hash_prefix.prompt',
    params: {
      algorithm: 'sha256-prefix-v1',
      salt: '2026-12-30',
      prefix: 'abc',
      rangeMin: 0,
      rangeMax: 9999,
    },
    rewardHp: 3,
    rewardXp: 8,
    solved: false,
    solvedAt: null,
    attemptsUsed: 0,
    attemptsRemaining: 5,
    attemptsExhausted: false,
    timezone: 'Asia/Phnom_Penh',
    ...overrides,
  };
}

function todayResponse(puzzle: PuzzleItem): PuzzleTodayResponse {
  return { puzzle, timezone: 'Asia/Phnom_Penh' };
}

function businessCalls() {
  return m.request.mock.calls.filter((call) => call[0] !== '/api/features');
}

function mount(path = '/puzzles') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/puzzles" element={<PuzzlesPage />} />
            <Route path="/me" element={<MePage />} />
          </Routes>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

let currentPuzzle: PuzzleItem;
let pointsState: PointsMeResponse;

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  currentPuzzle = makePuzzle();
  pointsState = makePoints();
  m.flags = [FLAG];
  m.auth = {
    status: 'authenticated',
    user: {
      id: 'user-1',
      displayName: 'Alice',
      username: 'alice',
      languageCode: 'zh',
      notifyOptIn: true,
    },
    invite: null,
    sessionVersion: 0,
    updateUser: vi.fn(),
    refreshMe: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn(),
  };
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path === '/api/features') return flagsOn(m.flags);
    if (path === '/api/puzzles/today') return todayResponse({ ...currentPuzzle });
    if (path === '/api/points/me') return { ...pointsState };
    if (path.startsWith('/api/puzzles/') && path.endsWith('/submit') && options?.method === 'POST') {
      const answer = (options.body as { answer: string }).answer;
      const next = makePuzzle({
        solved: true,
        solvedAt: '2026-12-30T03:00:00.000Z',
        attemptsUsed: 1,
        attemptsRemaining: 4,
      });
      currentPuzzle = next;
      pointsState = makePoints({ hp: 40, xp: 158 });
      const res: SubmitPuzzleResponse = {
        correct: true,
        solved: true,
        attemptsUsed: 1,
        attemptsRemaining: 4,
        puzzle: next,
        points: pointsState,
        granted: { hp: 3, xp: 8 },
      };
      void answer;
      return res;
    }
    throw new Error(`Unexpected request ${path}`);
  });
});

afterEach(cleanup);

describe('V1.0 M4-F07 每日哈希解谜（hash-puzzle）', () => {
  it('flag 关闭：不请求题目/积分，页面显示未开放', async () => {
    m.flags = [];
    mount('/puzzles');
    expect(await screen.findByText('该功能暂未开放')).toBeInTheDocument();
    expect(m.request).toHaveBeenCalledWith('/api/features');
    expect(businessCalls()).toHaveLength(0);
  });

  it('flag 开启：展示公开参数/奖励/次数并成功提交答案、刷新积分、防止重复提交', async () => {
    mount('/puzzles');
    const card = await screen.findByTestId('puzzle-card');
    expect(m.request).toHaveBeenCalledWith('/api/puzzles/today');
    expect(m.request).toHaveBeenCalledWith('/api/points/me');
    expect(within(card).getAllByText('2026-12-30').length).toBeGreaterThanOrEqual(1);
    expect(within(card).getByText(/在 0–9999 中找出最小的整数/)).toBeInTheDocument();
    expect(within(card).getByText('abc')).toBeInTheDocument();
    expect(within(card).getByText('0–9999')).toBeInTheDocument();
    expect(within(card).getByText(/\+3 HP · \+8 XP/)).toBeInTheDocument();
    expect(within(card).getByText(/剩余尝试次数：5 \/ 5/)).toBeInTheDocument();
    expect(within(card).queryByText(/answerHash|answer_hash/)).not.toBeInTheDocument();

    const input = within(card).getByLabelText('提交你的答案');
    fireEvent.change(input, { target: { value: ' 123 ' } });
    const submit = within(card).getByRole('button', { name: '提交答案' });
    fireEvent.click(submit);
    fireEvent.click(submit);

    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith(
        '/api/puzzles/11111111-1111-4111-8111-111111111111/submit',
        { method: 'POST', body: { answer: '123' } },
      ),
    );
    const posts = m.request.mock.calls.filter((call) => call[1]?.method === 'POST');
    expect(posts).toHaveLength(1);

    expect(await screen.findByTestId('puzzle-correct')).toBeInTheDocument();
    expect(screen.getByTestId('puzzle-solved')).toBeInTheDocument();
    expect(screen.queryByTestId('puzzle-form')).not.toBeInTheDocument();
    expect(screen.getByText('40 HP')).toBeInTheDocument();
    expect(screen.getByText('158 XP')).toBeInTheDocument();
  });

  it('非法答案前端拦截不发请求；错答显示剩余次数并更新', async () => {
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/puzzles/today') return todayResponse({ ...currentPuzzle });
      if (path === '/api/points/me') return makePoints();
      if (path.endsWith('/submit') && options?.method === 'POST') {
        const next = makePuzzle({ attemptsUsed: 1, attemptsRemaining: 4 });
        currentPuzzle = next;
        return {
          correct: false,
          solved: false,
          attemptsUsed: 1,
          attemptsRemaining: 4,
          puzzle: next,
          points: makePoints(),
        };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/puzzles');
    const card = await screen.findByTestId('puzzle-card');
    const input = within(card).getByLabelText('提交你的答案');
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.click(within(card).getByRole('button', { name: '提交答案' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('请输入 0–9999 之间的整数答案');
    expect(m.request.mock.calls.some((call) => call[1]?.method === 'POST')).toBe(false);

    fireEvent.change(input, { target: { value: '42' } });
    fireEvent.click(within(card).getByRole('button', { name: '提交答案' }));
    expect(await screen.findByTestId('puzzle-wrong')).toHaveTextContent('还剩 4 次机会');
    expect(within(card).getByText(/剩余尝试次数：4 \/ 5/)).toBeInTheDocument();
    expect(screen.queryByTestId('puzzle-solved')).not.toBeInTheDocument();
  });

  it('次数用尽状态：不显示提交表单', async () => {
    currentPuzzle = makePuzzle({ attemptsUsed: 5, attemptsRemaining: 0, attemptsExhausted: true });
    mount('/puzzles');
    expect(await screen.findByTestId('puzzle-exhausted')).toBeInTheDocument();
    expect(screen.queryByTestId('puzzle-form')).not.toBeInTheDocument();
    expect(screen.getByText('次数已用尽')).toBeInTheDocument();
  });

  it('提交返回 PUZZLE_ALREADY_SOLVED：提示并重取真实题目状态', async () => {
    let todayCalls = 0;
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/puzzles/today') {
        todayCalls += 1;
        if (todayCalls === 1) return todayResponse(makePuzzle());
        return todayResponse(
          makePuzzle({
            solved: true,
            solvedAt: '2026-12-30T03:00:00.000Z',
            attemptsUsed: 1,
            attemptsRemaining: 4,
          }),
        );
      }
      if (path === '/api/points/me') return makePoints();
      if (path.endsWith('/submit') && options?.method === 'POST') {
        throw new ApiError(409, 'PUZZLE_ALREADY_SOLVED');
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/puzzles');
    const card = await screen.findByTestId('puzzle-card');
    fireEvent.change(within(card).getByLabelText('提交你的答案'), { target: { value: '1' } });
    fireEvent.click(within(card).getByRole('button', { name: '提交答案' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('该解谜今日已解答');
    await waitFor(() => expect(screen.getByTestId('puzzle-solved')).toBeInTheDocument());
    expect(todayCalls).toBe(2);
  });

  it('提交返回 PUZZLE_ATTEMPTS_EXHAUSTED / RATE_LIMITED 分别提示', async () => {
    let mode: 'exhausted' | 'rate' = 'exhausted';
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/puzzles/today') {
        if (mode === 'exhausted' && screen.queryByTestId('puzzle-exhausted')) {
          return todayResponse(makePuzzle({ attemptsUsed: 5, attemptsRemaining: 0, attemptsExhausted: true }));
        }
        return todayResponse(makePuzzle());
      }
      if (path === '/api/points/me') return makePoints();
      if (path.endsWith('/submit') && options?.method === 'POST') {
        throw new ApiError(409, mode === 'exhausted' ? 'PUZZLE_ATTEMPTS_EXHAUSTED' : 'RATE_LIMITED');
      }
      throw new Error(`Unexpected request ${path}`);
    });
    const view = mount('/puzzles');
    const card = await screen.findByTestId('puzzle-card');
    fireEvent.change(within(card).getByLabelText('提交你的答案'), { target: { value: '1' } });
    fireEvent.click(within(card).getByRole('button', { name: '提交答案' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('今日尝试次数已用尽');
    view.unmount();

    mode = 'rate';
    mount('/puzzles');
    const card2 = await screen.findByTestId('puzzle-card');
    fireEvent.change(within(card2).getByLabelText('提交你的答案'), { target: { value: '1' } });
    fireEvent.click(within(card2).getByRole('button', { name: '提交答案' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('操作过于频繁');
  });

  it('读取失败（PUZZLE_NOT_FOUND）显示错误与重试，重试成功后展示题目', async () => {
    let attempts = 0;
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/puzzles/today') {
        if (++attempts === 1) throw new ApiError(404, 'PUZZLE_NOT_FOUND');
        return todayResponse(makePuzzle());
      }
      if (path === '/api/points/me') return makePoints();
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/puzzles');
    expect(await screen.findByText('未找到该解谜题目')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByTestId('puzzle-card')).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it('「我的」入口按 v10.games.puzzle 开关显示/隐藏', async () => {
    const view = mount('/me');
    expect(await screen.findByTestId('me-link-puzzles')).toHaveAttribute('href', '/puzzles');
    view.unmount();

    m.flags = [];
    mount('/me');
    await waitFor(() => expect(m.request).toHaveBeenCalledWith('/api/features'));
    expect(screen.queryByTestId('me-link-puzzles')).not.toBeInTheDocument();
  });

  it('解谜文案中英 key 对齐且无禁词', () => {
    function keys(x: object, p = ''): string[] {
      return Object.entries(x).flatMap(([k, v]) =>
        typeof v === 'object' && v !== null ? keys(v, p + k + '.') : [p + k],
      );
    }
    expect(keys(zh.puzzles)).toEqual(keys(en.puzzles));
    expect(JSON.stringify(zh.puzzles)).not.toMatch(/赔率|奖金|下注|投注|充值|提现/);
    expect(JSON.stringify(en.puzzles)).not.toMatch(/odds|bet|deposit|withdraw|prize/i);
  });
});
