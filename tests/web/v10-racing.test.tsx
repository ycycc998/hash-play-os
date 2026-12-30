// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { ToastProvider } from '@web/components/ui/toast';
import { GamePage, GamesPage } from '@web/pages/GamesPage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';
import type { GameRound, RacingTrace } from '@hash-play/shared-types';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: { id: 'user-1' },
    request: mocks.request,
    invite: null,
  }),
}));
vi.mock('@web/lib/telegram', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@web/lib/telegram')>()),
  openTelegramShare: vi.fn(),
}));

const ALL_KEYS = [
  'v04.hash_color',
  'v04.lucky_wheel',
  'v04.hash_flip',
  'v04.achievements',
  'v04.cosmetics',
  'v04.rewards',
  'v10.games.racing',
  'v10.games.puzzle',
] as const;

function flags(enabledKeys: string[]) {
  return { items: ALL_KEYS.map((key) => ({ key, enabled: enabledKeys.includes(key) })) };
}

const commitment = {
  serverSeedHash: 'a'.repeat(64),
  createdAt: '2026-12-30T00:00:00Z',
  previousRound: null,
};

const round: GameRound = {
  id: 'round-racing-1',
  gameCode: 'hash-racing',
  rulesVersion: 1,
  option: 'track_3',
  outcome: 'track_3',
  roll: 4,
  hit: true,
  clientSeed: 'client',
  serverSeed: 'b'.repeat(64),
  serverSeedHash: 'a'.repeat(64),
  nonce: 0,
  status: 'revealed',
  createdAt: '2026-12-30T00:00:00Z',
  revealedAt: '2026-12-30T00:00:00Z',
};

function frames(score: number): number[] {
  return Array.from({ length: 12 }, (_, i) => Math.max(1, Math.round((score * (i + 1)) / 12)));
}

function makeTrace(): RacingTrace {
  const scores: Array<[string, number]> = [
    ['track_3', 1020],
    ['track_1', 60],
    ['track_2', 55],
    ['track_4', 50],
    ['track_5', 45],
  ];
  return {
    trackCount: 5,
    steps: 12,
    winner: 'track_3',
    ranking: scores.map(([track]) => track as RacingTrace['winner']),
    tracks: scores.map(([track, score], index) => ({
      track: track as RacingTrace['winner'],
      rank: index + 1,
      score,
      frames: frames(score),
    })),
  };
}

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

function mount(path: string) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/games" element={<GamesPage />} />
            <Route path="/games/:code" element={<GamePage />} />
          </Routes>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

function businessCalls() {
  return mocks.request.mock.calls.filter((call) => call[0] !== '/api/features');
}

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, value: 8 });
  mocks.request.mockImplementation(async (path: string) => {
    if (path === '/api/features') return flags(['v10.games.racing']);
    if (path === '/api/games/commitment') return commitment;
    if (path === '/api/games/racing/rounds/round-racing-1/trace') {
      return { round, trace: makeTrace(), valid: true };
    }
    throw new Error(`Unexpected request ${path}`);
  });
});
afterEach(cleanup);

describe('V1.0 M4-F07 哈希赛车（hash-racing）', () => {
  it('flag 关闭：直达页面锁定，不发承诺/挑战/轨迹请求', async () => {
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flags([]);
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/games/hash-racing');
    expect(await screen.findByText(/该功能暂未开放/)).toBeInTheDocument();
    expect(screen.getByText(/哈希赛车/)).toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
    expect(mocks.request.mock.calls.map((c) => c[0])).toEqual(['/api/features']);
  });

  it('flag 开启：5 条赛道选项、先取承诺再 play、结果与轨迹复算展示并链接验证', async () => {
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flags(['v10.games.racing']);
      if (path === '/api/games/commitment') return commitment;
      if (path === '/api/games/hash-racing/play') return { round };
      if (path === '/api/games/racing/rounds/round-racing-1/trace') {
        return { round, trace: makeTrace(), valid: true };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/games/hash-racing');
    expect(await screen.findByRole('heading', { name: '哈希赛车' })).toBeInTheDocument();
    await screen.findByText('a'.repeat(16) + '…');

    const optionButtons = screen
      .getAllByRole('button')
      .filter((button) => button.hasAttribute('aria-pressed'));
    expect(optionButtons.map((button) => button.textContent)).toEqual([
      '赛道 1',
      '赛道 2',
      '赛道 3',
      '赛道 4',
      '赛道 5',
    ]);

    fireEvent.click(screen.getByRole('button', { name: '赛道 3' }));
    fireEvent.click(screen.getByRole('button', { name: '开始挑战' }));

    expect(await screen.findByText('Roll 4')).toBeInTheDocument();
    const calls = businessCalls();
    expect(calls[0][0]).toBe('/api/games/commitment');
    expect(calls[1][0]).toBe('/api/games/hash-racing/play');
    expect(calls[1][1].method).toBe('POST');
    expect(calls[1][1].body).toMatchObject({
      option: 'track_3',
      commitmentHash: commitment.serverSeedHash,
    });
    expect((calls[1][1].body as { idempotencyKey: string }).idempotencyKey).toMatch(
      /^[\da-f-]{36}$/,
    );

    // 轨迹面板：5 条赛道进度条，动画结束值与服务端 trace 一致
    await screen.findByText(/冠军赛道：赛道 3/);
    expect(mocks.request).toHaveBeenCalledWith('/api/games/racing/rounds/round-racing-1/trace');
    expect(screen.getByTestId('racing-track-track_1')).toBeInTheDocument();
    expect(screen.getByTestId('racing-track-track_5')).toBeInTheDocument();
    expect(screen.getByText(/冠军赛道：赛道 3/)).toBeInTheDocument();
    const winner = screen.getByTestId('racing-track-track_3');
    expect(within(winner).getByText(/第 1 名/)).toBeInTheDocument();
    await waitFor(
      () =>
        expect(within(winner).getByRole('progressbar')).toHaveAttribute(
          'aria-valuenow',
          '1020',
        ),
      { timeout: 2500 },
    );
    expect(screen.getByRole('link', { name: '查看复算详情' })).toHaveAttribute(
      'href',
      '/games/rounds/round-racing-1',
    );
    expect(screen.getByRole('link', { name: '验证' })).toHaveAttribute(
      'href',
      '/games/rounds/round-racing-1',
    );
  });

  it('低端/减少动态效果：降级为静态进度条，直接显示最终分数', async () => {
    (window as unknown as { matchMedia: unknown }).matchMedia = vi.fn().mockReturnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flags(['v10.games.racing']);
      if (path === '/api/games/commitment') return commitment;
      if (path === '/api/games/hash-racing/play') return { round };
      if (path === '/api/games/racing/rounds/round-racing-1/trace') {
        return { round, trace: makeTrace(), valid: true };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/games/hash-racing');
    await screen.findByText('a'.repeat(16) + '…');
    fireEvent.click(screen.getByRole('button', { name: '赛道 3' }));
    fireEvent.click(screen.getByRole('button', { name: '开始挑战' }));
    await screen.findByTestId('racing-trace');
    await waitFor(() =>
      expect(screen.getByTestId('racing-trace')).toHaveAttribute('data-reduced-motion', 'true'),
    );
    const trace = screen.getByTestId('racing-trace');
    expect(within(trace).getByText(/已切换为轻量进度条/)).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(screen.getByTestId('racing-track-track_3')).getByRole('progressbar'),
      ).toHaveAttribute('aria-valuenow', '1020'),
    );
    expect(
      within(screen.getByTestId('racing-track-track_1')).getByRole('progressbar'),
    ).toHaveAttribute('aria-valuenow', '60');
  });

  it('play 返回 GAME_DISABLED 时提示模块未开放且不请求轨迹', async () => {
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flags(['v10.games.racing']);
      if (path === '/api/games/commitment') return commitment;
      if (path === '/api/games/hash-racing/play') throw new ApiError(403, 'GAME_DISABLED');
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/games/hash-racing');
    await screen.findByText('a'.repeat(16) + '…');
    fireEvent.click(screen.getByRole('button', { name: '赛道 1' }));
    fireEvent.click(screen.getByRole('button', { name: '开始挑战' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('该游戏暂未开放');
    expect(screen.queryByTestId('racing-trace')).not.toBeInTheDocument();
    expect(businessCalls().some((call) => String(call[0]).includes('/trace'))).toBe(false);
  });

  it('大厅双开关：flag 与模块 enabled 同时开启才可进入', async () => {
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flags(['v10.games.racing']);
      if (path === '/api/games') return { items: [gameModule('hash-racing', false, 7)] };
      throw new Error(`Unexpected request ${path}`);
    });
    const view = mount('/games');
    expect(await screen.findByText('哈希赛车')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '暂未开放' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: '开始挑战' })).not.toBeInTheDocument();
    view.unmount();

    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flags(['v10.games.racing']);
      if (path === '/api/games') return { items: [gameModule('hash-racing', true, 7)] };
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/games');
    const link = await screen.findByRole('link', { name: '开始挑战' });
    expect(link).toHaveAttribute('href', '/games/hash-racing');
  });

  it('大厅 flag 关闭：即使模块开启也不展示哈希赛车入口', async () => {
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flags([]);
      if (path === '/api/games') return { items: [gameModule('hash-racing', true, 7)] };
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/games');
    expect(await screen.findByRole('heading', { name: '游戏大厅' })).toBeInTheDocument();
    await waitFor(() =>
      expect(mocks.request.mock.calls.map((c) => c[0]).sort()).toEqual([
        '/api/features',
        '/api/games',
      ]),
    );
    await waitFor(() => expect(screen.queryByText('哈希赛车')).not.toBeInTheDocument());
  });
});
