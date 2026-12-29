// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { ToastProvider } from '@web/components/ui/toast';
import { GamePage } from '@web/pages/GamesPage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';
import type { GameRound } from '@hash-play/shared-types';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: { id: 'user-1' },
    request: mocks.request,
    invite: { link: 'https://t.me/hashtoy_bot?startapp=ABCD2345' },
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
] as const;

const commitment = {
  serverSeedHash: 'a'.repeat(64),
  createdAt: '2026-12-29T00:00:00Z',
  previousRound: null,
};

function allFlagsOn() {
  return { items: ALL_KEYS.map((key) => ({ key, enabled: true })) };
}

function round(
  gameCode: GameRound['gameCode'],
  option: string,
  outcome: string,
  roll: number,
  hit: boolean,
): GameRound {
  return {
    id: `round-${gameCode}`,
    gameCode,
    rulesVersion: 1,
    option,
    outcome,
    roll,
    hit,
    clientSeed: 'client',
    serverSeed: 'b'.repeat(64),
    serverSeedHash: 'a'.repeat(64),
    nonce: 6,
    status: 'revealed',
    createdAt: '2026-12-29T00:00:00Z',
    revealedAt: '2026-12-29T00:00:00Z',
  };
}

const cases = [
  {
    code: 'hash-color',
    flag: 'v04.hash_color',
    name: '哈希猜色',
    labels: ['红', '蓝', '绿', '黄'],
    option: 'red',
    label: '红',
    outcome: 'red',
    roll: 4,
  },
  {
    code: 'lucky-wheel',
    flag: 'v04.lucky_wheel',
    name: '幸运转盘',
    labels: ['扇区 1', '扇区 2', '扇区 3', '扇区 4', '扇区 5', '扇区 6', '扇区 7', '扇区 8'],
    option: 's3',
    label: '扇区 4',
    outcome: 's3',
    roll: 251,
  },
  {
    code: 'hash-flip',
    flag: 'v04.hash_flip',
    name: '哈希翻牌',
    labels: ['正面', '反面'],
    option: 'heads',
    label: '正面',
    outcome: 'heads',
    roll: 2486,
  },
] as const;

function mount(path: string) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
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
  mocks.request.mockImplementation(async (path: string) => {
    if (path === '/api/features') return allFlagsOn();
    if (path === '/api/games/commitment') return commitment;
    throw new Error(`Unexpected request ${path}`);
  });
});
afterEach(cleanup);

describe('M4-F02 三款新游戏页', () => {
  it.each(cases)(
    '$code 按 flag 开启后渲染全部选项，先取承诺再 play 并展示真实结果',
    async ({ code, labels, option, label, outcome, roll, name }) => {
      mocks.request.mockImplementation(async (path: string) => {
        if (path === '/api/features') return allFlagsOn();
        if (path === '/api/games/commitment') return commitment;
        if (path === `/api/games/${code}/play`) {
          return { round: round(code as GameRound['gameCode'], option, outcome, roll, true) };
        }
        throw new Error(`Unexpected request ${path}`);
      });

      mount(`/games/${code}`);
      expect(await screen.findByRole('heading', { name })).toBeInTheDocument();
      await screen.findByText('a'.repeat(16) + '…');

      const optionButtons = screen
        .getAllByRole('button')
        .filter((button) => button.hasAttribute('aria-pressed'));
      expect(optionButtons.map((button) => button.textContent)).toEqual([...labels]);

      fireEvent.click(screen.getByRole('button', { name: label }));
      fireEvent.click(screen.getByRole('button', { name: '开始挑战' }));

      expect(await screen.findByText(`Roll ${roll}`)).toBeInTheDocument();
      expect(screen.getByText(new RegExp(`${name} · 命中`))).toBeInTheDocument();

      const calls = businessCalls();
      expect(calls[0][0]).toBe('/api/games/commitment');
      const body = calls[1][1].body as Record<string, unknown>;
      expect(calls[1][0]).toBe(`/api/games/${code}/play`);
      expect(calls[1][1].method).toBe('POST');
      expect(body.option).toBe(option);
      expect(body.commitmentHash).toBe(commitment.serverSeedHash);
      expect(body.idempotencyKey).toMatch(/^[\da-f-]{36}$/);
    },
  );

  it('flag 关闭的另外两款游戏即使模块开启也进不去', async () => {
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/api/features')
        return { items: ALL_KEYS.map((key) => ({ key, enabled: key === 'v04.hash_color' })) };
      if (path === '/api/games/commitment') return commitment;
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/games/lucky-wheel');
    expect(await screen.findByText(/该功能暂未开放/)).toBeInTheDocument();
    expect(screen.getByText(/幸运转盘/)).toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
  });

  it('play 返回 FEATURE_DISABLED 时给出友好提示，不显示虚假结果', async () => {
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return allFlagsOn();
      if (path === '/api/games/commitment') return commitment;
      throw new ApiError(403, 'FEATURE_DISABLED');
    });
    mount('/games/hash-color');
    await screen.findByText('a'.repeat(16) + '…');
    fireEvent.click(screen.getByRole('button', { name: '红' }));
    fireEvent.click(screen.getByRole('button', { name: '开始挑战' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('该功能暂未开放');
    expect(screen.queryByText(/Roll /)).not.toBeInTheDocument();
  });

  it('模块关闭（GAME_DISABLED）与审批门禁（FEATURE_APPROVAL_REQUIRED）分别提示', async () => {
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return allFlagsOn();
      if (path === '/api/games/commitment') return commitment;
      throw new ApiError(403, 'GAME_DISABLED');
    });
    const view = mount('/games/hash-flip');
    await screen.findByText('a'.repeat(16) + '…');
    fireEvent.click(screen.getByRole('button', { name: '正面' }));
    fireEvent.click(screen.getByRole('button', { name: '开始挑战' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('该游戏暂未开放');
    view.unmount();

    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return allFlagsOn();
      if (path === '/api/games/commitment') return commitment;
      throw new ApiError(403, 'FEATURE_APPROVAL_REQUIRED');
    });
    mount('/games/hash-flip');
    await screen.findByText('a'.repeat(16) + '…');
    fireEvent.click(screen.getByRole('button', { name: '正面' }));
    fireEvent.click(screen.getByRole('button', { name: '开始挑战' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('该功能需先批准才能开启');
  });

  it('网络失败重试复用同一请求体与幂等 key，成功后不再重发', async () => {
    let posts = 0;
    mocks.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return allFlagsOn();
      if (path === '/api/games/commitment') return commitment;
      if (!posts++) throw new ApiError(0, 'NETWORK_ERROR');
      return { round: round('lucky-wheel', 's3', 's3', 251, true) };
    });
    mount('/games/lucky-wheel');
    await screen.findByText('a'.repeat(16) + '…');
    fireEvent.click(screen.getByRole('button', { name: '扇区 4' }));
    fireEvent.click(screen.getByRole('button', { name: '开始挑战' }));
    await screen.findByText(/请求结果待确认/);
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText('Roll 251')).toBeInTheDocument();
    const calls = businessCalls();
    expect(calls[1][1].body).toEqual(calls[2][1].body);
    expect(calls).toHaveLength(3);
    await waitFor(() => expect(screen.getByRole('button', { name: '再来一次' })).toBeInTheDocument());
  });

  it('英文界面下三款新游戏选项与规则可用', async () => {
    await i18n.changeLanguage('en');
    mount('/games/hash-flip');
    expect(await screen.findByRole('heading', { name: 'Hash flip' })).toBeInTheDocument();
    await screen.findByText('a'.repeat(16) + '…');
    expect(screen.getByRole('button', { name: 'Heads' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tails' })).toBeInTheDocument();
    expect(screen.getByText(/Pick heads or tails/)).toBeInTheDocument();
  });
});
