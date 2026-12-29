// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FeatureFlagsProvider, useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { GamePage, GamesPage } from '@web/pages/GamesPage';
import { ApiError } from '@web/lib/api';
import { allFlagsOff, gameFlagKey, isGameFlagOn, isGamePlayable, parseFeatureFlags } from '@web/lib/features';
import i18n from '@web/i18n';
import zh from '@web/i18n/locales/zh';
import en from '@web/i18n/locales/en';

const m = vi.hoisted(() => ({
  request: vi.fn(),
  auth: { status: 'authenticated', user: { id: 'user-1' }, invite: null } as Record<string, unknown>,
}));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ ...m.auth, request: m.request }),
}));

const ALL_KEYS = [
  'v04.hash_color',
  'v04.lucky_wheel',
  'v04.hash_flip',
  'v04.achievements',
  'v04.cosmetics',
  'v04.rewards',
] as const;

function features(items: Array<{ key: string; enabled: boolean }>) {
  return { items };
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

const commitment = {
  serverSeedHash: 'a'.repeat(64),
  createdAt: '2026-12-29T00:00:00Z',
  previousRound: null,
};

function Probe() {
  const { flags, enabled, loading, failed, reload } = useFeatureFlags();
  return (
    <div>
      <span data-testid="flags">
        {ALL_KEYS.filter((key) => flags[key]).join(',') || 'none'}
      </span>
      <span data-testid="loading">{String(loading)}</span>
      <span data-testid="unknown">{String(enabled('v04.unknown'))}</span>
      <span data-testid="rewards">{String(enabled('v04.rewards'))}</span>
      {failed && <p role="alert">flags-failed</p>}
      <button onClick={reload}>reload-flags</button>
    </div>
  );
}

function SessionHarness() {
  const [session, setSession] = React.useState<'u1' | 'u2' | 'out'>('u1');
  m.auth =
    session === 'out'
      ? { status: 'loggedOut', user: null, invite: null }
      : { status: 'authenticated', user: { id: session }, invite: null };
  return (
    <>
      <button onClick={() => setSession('u2')}>switch-user</button>
      <button onClick={() => setSession('out')}>logout-user</button>
      <FeatureFlagsProvider>
        <Probe />
      </FeatureFlagsProvider>
    </>
  );
}

function mountGames(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <FeatureFlagsProvider>
        <Routes>
          <Route path="/games" element={<GamesPage />} />
          <Route path="/games/:code" element={<GamePage />} />
        </Routes>
      </FeatureFlagsProvider>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  m.auth = { status: 'authenticated', user: { id: 'user-1' }, invite: null };
  m.request.mockImplementation(async (path: string) => {
    if (path === '/api/features') return features(ALL_KEYS.map((key) => ({ key, enabled: false })));
    if (path === '/api/games') return { items: [] };
    if (path === '/api/games/commitment') return commitment;
    throw new Error(`Unexpected request ${path}`);
  });
});
afterEach(cleanup);

describe('useFeatureFlags（M4-F01 用户态）', () => {
  it('登录后读取 /api/features，六个 key 全部默认关闭', async () => {
    render(
      <FeatureFlagsProvider>
        <Probe />
      </FeatureFlagsProvider>,
    );
    expect(m.request).toHaveBeenCalledWith('/api/features');
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('flags')).toHaveTextContent('none');
    expect(screen.getByTestId('rewards')).toHaveTextContent('false');
    expect(screen.getByTestId('unknown')).toHaveTextContent('false');
  });

  it('只有响应中 enabled === true 的已知 key 才开启；缺失、未知 key、非布尔值一律关闭', async () => {
    m.request.mockResolvedValue({
      items: [
        { key: 'v04.hash_color', enabled: true },
        { key: 'v04.lucky_wheel', enabled: false },
        { key: 'v04.hash_flip', enabled: 'true' },
        { key: 'v04.something_else', enabled: true },
        { key: 'v04.rewards' },
        null,
      ],
    });
    render(
      <FeatureFlagsProvider>
        <Probe />
      </FeatureFlagsProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId('flags')).toHaveTextContent('v04.hash_color'),
    );
    expect(screen.getByTestId('flags').textContent).toBe('v04.hash_color');
    expect(parseFeatureFlags(undefined)).toEqual(allFlagsOff());
    expect(parseFeatureFlags({ items: 'nope' })).toEqual(allFlagsOff());
    expect(parseFeatureFlags(null)).toEqual(allFlagsOff());
  });

  it('读取失败时全部按关闭，可重试；重试成功后按服务端结果生效', async () => {
    let attempts = 0;
    m.request.mockImplementation(async (path: string) => {
      if (path !== '/api/features') throw new Error('unexpected');
      if (++attempts === 1) throw new ApiError(0, 'NETWORK_ERROR');
      return features([{ key: 'v04.rewards', enabled: true }]);
    });
    render(
      <FeatureFlagsProvider>
        <Probe />
      </FeatureFlagsProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('flags-failed');
    expect(screen.getByTestId('flags')).toHaveTextContent('none');
    expect(screen.getByTestId('rewards')).toHaveTextContent('false');
    fireEvent.click(screen.getByRole('button', { name: 'reload-flags' }));
    await waitFor(() => expect(screen.getByTestId('rewards')).toHaveTextContent('true'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(m.request).toHaveBeenCalledTimes(2);
  });

  it('切换用户与登出都会清空旧 flags，新会话重新读取', async () => {
    m.request.mockImplementation(async (path: string, options?: { token?: string }) => {
      if (path !== '/api/features') throw new Error('unexpected');
      const userId = (m.auth.user as { id: string } | null)?.id;
      void options;
      return features([{ key: 'v04.hash_color', enabled: userId === 'u1' }]);
    });
    render(<SessionHarness />);
    await waitFor(() =>
      expect(screen.getByTestId('flags')).toHaveTextContent('v04.hash_color'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'switch-user' }));
    await waitFor(() => expect(screen.getByTestId('flags')).toHaveTextContent('none'));
    expect(m.request).toHaveBeenCalledTimes(2);

    m.request.mockImplementation(async (path: string) => {
      if (path !== '/api/features') throw new Error('unexpected');
      return features([{ key: 'v04.lucky_wheel', enabled: true }]);
    });
    fireEvent.click(screen.getByRole('button', { name: 'logout-user' }));
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('flags')).toHaveTextContent('none');
    // 未登录不发 /api/features
    expect(m.request).toHaveBeenCalledTimes(2);
  });

  it('未登录（无 Provider 之外的匿名态）不呈现为已开启', async () => {
    m.auth = { status: 'needsTelegram', user: null, invite: null };
    render(
      <FeatureFlagsProvider>
        <Probe />
      </FeatureFlagsProvider>,
    );
    expect(screen.getByTestId('flags')).toHaveTextContent('none');
    expect(m.request).not.toHaveBeenCalled();
  });
});

describe('游戏大厅双重判断（feature flag + 模块 enabled）', () => {
  it('flag 关闭时不渲染三款新游戏入口，也不发该游戏业务请求', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return features(ALL_KEYS.map((key) => ({ key, enabled: false })));
      if (path === '/api/games')
        return {
          items: [
            gameModule('parity', true, 0),
            gameModule('hash-color', true, 3),
            gameModule('lucky-wheel', true, 4),
            gameModule('hash-flip', true, 5),
          ],
        };
      throw new ApiError(403, 'FEATURE_DISABLED');
    });
    mountGames('/games');
    expect(await screen.findByText('单双挑战')).toBeInTheDocument();
    expect(screen.queryByText('哈希猜色')).not.toBeInTheDocument();
    expect(screen.queryByText('幸运转盘')).not.toBeInTheDocument();
    expect(screen.queryByText('哈希翻牌')).not.toBeInTheDocument();
    const paths = m.request.mock.calls.map((call) => call[0] as string).sort();
    expect(paths).toEqual(['/api/features', '/api/games']);
    expect(paths.some((p) => p.includes('/play') || p.includes('commitment'))).toBe(false);
  });

  it('flag 开但模块关闭：入口显示为不可用，不能进入', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features')
        return features([
          { key: 'v04.hash_color', enabled: true },
          ...ALL_KEYS.filter((key) => key !== 'v04.hash_color').map((key) => ({ key, enabled: false })),
        ]);
      if (path === '/api/games') return { items: [gameModule('hash-color', false, 3)] };
      throw new ApiError(403, 'FEATURE_DISABLED');
    });
    mountGames('/games');
    expect(await screen.findByText('哈希猜色')).toBeInTheDocument();
    const disabled = screen.getByRole('button', { name: '暂未开放' });
    expect(disabled).toBeDisabled();
    expect(screen.queryByRole('link', { name: '开始挑战' })).not.toBeInTheDocument();
    expect(m.request.mock.calls.map((c) => c[0]).sort()).toEqual(['/api/features', '/api/games']);
  });

  it('flag 与模块同时开启才显示可点的开始挑战入口', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features')
        return features([
          { key: 'v04.hash_flip', enabled: true },
          ...ALL_KEYS.filter((key) => key !== 'v04.hash_flip').map((key) => ({ key, enabled: false })),
        ]);
      if (path === '/api/games')
        return { items: [gameModule('hash-flip', true, 5), gameModule('hash-color', false, 3)] };
      throw new ApiError(403, 'FEATURE_DISABLED');
    });
    mountGames('/games');
    expect(await screen.findByText('哈希翻牌')).toBeInTheDocument();
    expect(screen.queryByText('哈希猜色')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '开始挑战' })).toHaveAttribute(
      'href',
      '/games/hash-flip',
    );
  });

  it('flag 读取失败时新游戏入口不显示并给出重试', async () => {
    let featureCalls = 0;
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') {
        if (++featureCalls === 1) throw new ApiError(500, 'INTERNAL_ERROR');
        return features([{ key: 'v04.hash_color', enabled: true }]);
      }
      if (path === '/api/games') return { items: [gameModule('hash-color', true, 3)] };
      throw new Error('unexpected');
    });
    mountGames('/games');
    expect(await screen.findByText(/功能开关读取失败/)).toBeInTheDocument();
    expect(screen.queryByText('哈希猜色')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新读取开关' }));
    expect(await screen.findByText('哈希猜色')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '开始挑战' })).toHaveAttribute(
      'href',
      '/games/hash-color',
    );
  });

  it('直接打开新游戏页但 flag 关闭：不请求承诺，显示未开放', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return features(ALL_KEYS.map((key) => ({ key, enabled: false })));
      throw new ApiError(403, 'FEATURE_DISABLED');
    });
    mountGames('/games/hash-color');
    expect(await screen.findByText(/该功能暂未开放/)).toBeInTheDocument();
    expect(m.request.mock.calls.map((c) => c[0])).toEqual(['/api/features']);
    expect(screen.getByRole('link', { name: '返回' })).toHaveAttribute('href', '/games');
  });
});

describe('feature 工具函数与 i18n', () => {
  it('三款新游戏对应 flag，旧三款不受 flag 控制', () => {
    expect(gameFlagKey('hash-color')).toBe('v04.hash_color');
    expect(gameFlagKey('lucky-wheel')).toBe('v04.lucky_wheel');
    expect(gameFlagKey('hash-flip')).toBe('v04.hash_flip');
    expect(gameFlagKey('parity')).toBeUndefined();
    const off = allFlagsOff();
    expect(isGameFlagOn('parity', off)).toBe(true);
    expect(isGameFlagOn('hash-color', off)).toBe(false);
    expect(isGamePlayable({ code: 'parity', enabled: true }, off)).toBe(true);
    expect(isGamePlayable({ code: 'parity', enabled: false }, off)).toBe(false);

    const on = { ...off, 'v04.hash_color': true };
    expect(isGamePlayable({ code: 'hash-color', enabled: true }, on)).toBe(true);
    expect(isGamePlayable({ code: 'hash-color', enabled: false }, on)).toBe(false);
    expect(isGamePlayable({ code: 'hash-flip', enabled: true }, on)).toBe(false);
  });

  it('三款新游戏文案与选项 key 中英对齐且无禁词', () => {
    function keys(x: object, p = ''): string[] {
      return Object.entries(x).flatMap(([k, v]) =>
        typeof v === 'object' ? keys(v, p + k + '.') : [p + k],
      );
    }
    expect(keys(zh.games)).toEqual(keys(en.games));
    for (const code of ['hash-color', 'lucky-wheel', 'hash-flip'] as const) {
      expect(keys({ [code]: (zh.games as Record<string, unknown>)[code] })).toEqual(
        keys({ [code]: (en.games as Record<string, unknown>)[code] }),
      );
    }
    expect(JSON.stringify(zh.games)).not.toMatch(/赔率|奖金|下注|投注|充值|提现|赢|输/);
    expect(JSON.stringify(en.games)).not.toMatch(/odds|bet|deposit|withdraw|prize/i);
  });
});
