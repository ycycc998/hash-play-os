// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { DuelItem, DuelRevealResponse } from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { GamesPage } from '@web/pages/GamesPage';
import { DuelPage, parseDuelCodeInput } from '@web/pages/DuelPage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';
import zh from '@web/i18n/locales/zh';
import en from '@web/i18n/locales/en';

const m = vi.hoisted(() => ({
  request: vi.fn(),
  share: vi.fn(),
  auth: {} as Record<string, unknown>,
}));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ ...m.auth, request: m.request }),
}));
vi.mock('@web/lib/telegram', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@web/lib/telegram')>()),
  openTelegramShare: m.share,
}));

const FLAG = 'v10.games.duel';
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

const HASH = 'a'.repeat(64);
const SERVER_SEED = 'e'.repeat(64);

function makeDuel(overrides: Partial<DuelItem> = {}): DuelItem {
  return {
    id: 'duel-1',
    code: 'ABCD2345',
    gameCode: 'duel',
    status: 'waiting',
    creatorId: 'user-1',
    opponentId: null,
    serverSeedHash: HASH,
    creatorRoll: null,
    opponentRoll: null,
    winnerId: null,
    outcome: null,
    expiresAt: '2026-12-31T00:00:00.000Z',
    createdAt: '2026-12-30T00:00:00.000Z',
    revealedAt: null,
    ...overrides,
  };
}

function makeRevealResponse(overrides: Partial<DuelRevealResponse> = {}): DuelRevealResponse {
  const duel = makeDuel({
    status: 'revealed',
    opponentId: 'user-2',
    creatorRoll: 8000,
    opponentRoll: 3000,
    winnerId: 'user-1',
    outcome: 'creator',
    revealedAt: '2026-12-30T05:00:00.000Z',
    serverSeed: SERVER_SEED,
    creatorSeed: 'creator-seed',
    opponentSeed: 'opp-seed',
  });
  return {
    duel,
    verification: {
      computedCreatorRoll: 8000,
      computedOpponentRoll: 3000,
      hashMatches: true,
      rollsMatch: true,
      winnerMatches: true,
      valid: true,
    },
    rewarded: true,
    granted: { hp: 1, xp: 2 },
    ...overrides,
  };
}

function mount(path = '/duel') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/duel" element={<DuelPage />} />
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
    if (path === '/api/duels/me') return { items: [] };
    throw new Error(`Unexpected request ${path}`);
  });
});
afterEach(cleanup);

describe('V1.0 M4-F07/M4-F08 好友对战（v10.games.duel）', () => {
  it('flag 关闭：显示暂未开放，不发任何业务请求', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([]);
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/duel');
    expect(await screen.findByText(/该功能暂未开放/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '好友对战' })).toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/features']);
  });

  it('空态显示 0；建房：POST /api/duels 后展示房间码、邀请链接、等待对手状态', async () => {
    let postBody: unknown;
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/duels/me') return { items: [] };
      if (path === '/api/duels' && options?.method === 'POST') {
        postBody = options.body;
        return { duel: makeDuel() };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/duel');
    expect(await screen.findByText('暂无对战记录（0）')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('自定义种子（可选）'), { target: { value: 'my-seed' } });
    fireEvent.click(screen.getByTestId('duel-create'));
    const current = await screen.findByTestId('duel-current');
    expect(postBody).toEqual({ seed: 'my-seed' });
    expect(m.request).toHaveBeenCalledWith('/api/duels', { method: 'POST', body: { seed: 'my-seed' } });
    expect(within(current).getByTestId('duel-code')).toHaveTextContent('ABCD2345');
    expect(within(current).getByTestId('duel-status')).toHaveTextContent('等待对手加入');
    expect(within(current).getByText('玩家 1 / 2')).toBeInTheDocument();
    expect(within(current).getByTestId('duel-invite-link').textContent).toContain('/duel?code=ABCD2345');
    expect(within(current).getByTestId('duel-copy-link')).toBeInTheDocument();
    expect(within(current).getByTestId('duel-waiting-hint')).toBeInTheDocument();
    expect(within(current).getByTestId('duel-cancel')).toBeInTheDocument();
    expect(within(current).queryByTestId('duel-reveal')).not.toBeInTheDocument();
    // 新房间出现在「我的对战」列表
    expect(await screen.findByTestId('duel-item-duel-1')).toBeInTheDocument();
  });

  it('加入：按邀请码或链接加入（房间码不区分大小写），就绪后可揭示', async () => {
    const readyDuel = makeDuel({
      status: 'ready',
      creatorId: 'user-2',
      opponentId: 'user-1',
    });
    const joinBodies: unknown[] = [];
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/duels/me') return { items: [] };
      if (path === '/api/duels/ABCD2345/join' && options?.method === 'POST') {
        joinBodies.push(options.body);
        return { duel: readyDuel };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    const view = mount('/duel?code=abcd2345');
    const input = await screen.findByLabelText('房间码或链接');
    expect(input).toHaveValue('ABCD2345');
    fireEvent.click(screen.getByTestId('duel-join'));
    const current = await screen.findByTestId('duel-current');
    expect(within(current).getByTestId('duel-status')).toHaveTextContent('对手已加入，可揭示结果');
    expect(within(current).getByText('玩家 2 / 2')).toBeInTheDocument();
    expect(within(current).getByTestId('duel-reveal')).toBeInTheDocument();
    // 非创建者不显示取消按钮
    expect(within(current).queryByTestId('duel-cancel')).not.toBeInTheDocument();
    expect(m.request).toHaveBeenCalledWith('/api/duels/ABCD2345/join', { method: 'POST', body: {} });
    expect(joinBodies[0]).toEqual({});
    view.unmount();

    // 粘贴完整对战链接也可加入
    const origin = window.location.origin;
    mount('/duel');
    await screen.findByLabelText('房间码或链接');
    fireEvent.change(screen.getByLabelText('房间码或链接'), {
      target: { value: `${origin}/duel?code=ABCD2345` },
    });
    fireEvent.click(screen.getByTestId('duel-join'));
    await screen.findByTestId('duel-current');
    expect(joinBodies).toHaveLength(2);
  });

  it('揭示流程：POST reveal 后展示双方 Roll、胜负、验证、双 seed 与可复算链接并可分享', async () => {
    const readyDuel = makeDuel({
      status: 'ready',
      creatorId: 'user-1',
      opponentId: 'user-2',
    });
    const reveal = makeRevealResponse();
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/duels/me') return { items: [readyDuel] };
      if (path === '/api/duels/ABCD2345/reveal' && options?.method === 'POST') return reveal;
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/duel');
    fireEvent.click(await screen.findByTestId('duel-item-duel-1'));
    await screen.findByTestId('duel-current');
    expect(screen.getByTestId('duel-reveal')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('duel-reveal'));
    const result = await screen.findByTestId('duel-result');
    expect(m.request).toHaveBeenCalledWith('/api/duels/ABCD2345/reveal', { method: 'POST' });
    expect(within(result).getByTestId('duel-creator-roll')).toHaveTextContent('8000');
    expect(within(result).getByTestId('duel-opponent-roll')).toHaveTextContent('3000');
    expect(within(result).getByText(/创建者胜/)).toBeInTheDocument();
    expect(within(result).getByTestId('duel-reward')).toHaveTextContent('+1 HP +2 XP');
    const verify = within(result).getByTestId('duel-verify');
    expect(verify).toHaveTextContent('验证通过');
    expect(verify).toHaveTextContent('哈希匹配 ✓');
    expect(verify).toHaveTextContent('双方 Roll 一致 ✓');
    expect(verify).toHaveTextContent('胜负判定一致 ✓');
    expect(within(result).getByTestId('duel-server-seed')).toHaveTextContent(SERVER_SEED);
    expect(within(result).getByTestId('duel-creator-seed')).toHaveTextContent('creator-seed');
    expect(within(result).getByTestId('duel-opponent-seed')).toHaveTextContent('opp-seed');
    expect(within(result).getByTestId('duel-recompute-link').textContent).toContain('/duel?id=duel-1');
    expect(screen.getByTestId('duel-status')).toHaveTextContent('已揭示');

    fireEvent.click(screen.getByRole('button', { name: '分享结果' }));
    expect(m.share).toHaveBeenCalledTimes(1);
    const url = decodeURIComponent(String(m.share.mock.calls[0][0]));
    expect(url).toContain('https://t.me/share/url?');
    expect(url).toContain('8000');
    expect(url).toContain('3000');
    expect(url).toContain(SERVER_SEED);
  });

  it('取消：仅创建者可取消，需二次确认；取消后状态为已取消', async () => {
    const cancelled = makeDuel({ status: 'cancelled' });
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/duels/me') return { items: [makeDuel()] };
      if (path === '/api/duels/ABCD2345/cancel' && options?.method === 'POST') return { duel: cancelled };
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/duel');
    fireEvent.click(await screen.findByTestId('duel-item-duel-1'));
    await screen.findByTestId('duel-current');
    fireEvent.click(screen.getByTestId('duel-cancel'));
    expect(await screen.findByText('确认取消对战？')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    await waitFor(() => expect(screen.queryByText('确认取消对战？')).not.toBeInTheDocument());
    expect(m.request.mock.calls.some((call) => call[0].includes('/cancel'))).toBe(false);

    fireEvent.click(screen.getByTestId('duel-cancel'));
    await screen.findByText('确认取消对战？');
    fireEvent.click(screen.getByTestId('duel-confirm-cancel'));
    await waitFor(() => expect(screen.getByTestId('duel-status')).toHaveTextContent('已取消'));
    expect(m.request).toHaveBeenCalledWith('/api/duels/ABCD2345/cancel', { method: 'POST' });
    expect(screen.queryByTestId('duel-reveal')).not.toBeInTheDocument();
    expect(screen.queryByTestId('duel-cancel')).not.toBeInTheDocument();
  });

  it('过期房间：展示已过期提示且不可揭示/取消', async () => {
    const expired = makeDuel({ status: 'expired' });
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/duels/me') return { items: [expired] };
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/duel');
    fireEvent.click(await screen.findByTestId('duel-item-duel-1'));
    await screen.findByTestId('duel-current');
    expect(screen.getByTestId('duel-status')).toHaveTextContent('已过期');
    expect(screen.getByTestId('duel-expired-hint')).toHaveTextContent('24 小时');
    expect(screen.queryByTestId('duel-reveal')).not.toBeInTheDocument();
    expect(screen.queryByTestId('duel-cancel')).not.toBeInTheDocument();
  });

  it('错误码映射：DUEL_SELF_NOT_ALLOWED / DUEL_FULL / DUEL_NOT_FOUND / FEATURE_DISABLED 与非法输入', async () => {
    let mode: 'self' | 'full' | 'missing' | 'feature' = 'self';
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/duels/me') return { items: [] };
      if (path.endsWith('/join') && options?.method === 'POST') {
        if (mode === 'self') throw new ApiError(400, 'DUEL_SELF_NOT_ALLOWED');
        if (mode === 'full') throw new ApiError(409, 'DUEL_FULL');
        throw new ApiError(404, 'DUEL_NOT_FOUND');
      }
      if (path === '/api/duels' && options?.method === 'POST') {
        if (mode === 'feature') throw new ApiError(403, 'FEATURE_DISABLED');
        return { duel: makeDuel() };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    const view = mount('/duel');
    await screen.findByLabelText('房间码或链接');
    // 非法输入不发 POST
    fireEvent.change(screen.getByLabelText('房间码或链接'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByTestId('duel-join'));
    expect(await screen.findByTestId('duel-error')).toHaveTextContent('请输入 8 位房间码或有效的对战链接');
    expect(m.request.mock.calls.some((call) => call[1]?.method === 'POST')).toBe(false);

    fireEvent.change(screen.getByLabelText('房间码或链接'), { target: { value: 'ABCD2345' } });
    fireEvent.click(screen.getByTestId('duel-join'));
    expect(await screen.findByTestId('duel-error')).toHaveTextContent('不能加入自己创建的对战');
    view.unmount();

    mode = 'full';
    let v = mount('/duel');
    fireEvent.change(await screen.findByLabelText('房间码或链接'), { target: { value: 'ABCD2345' } });
    fireEvent.click(screen.getByTestId('duel-join'));
    expect(await screen.findByTestId('duel-error')).toHaveTextContent('该对战房间已被加入');
    v.unmount();

    mode = 'missing';
    v = mount('/duel');
    fireEvent.change(await screen.findByLabelText('房间码或链接'), { target: { value: 'ZZZZ9999' } });
    fireEvent.click(screen.getByTestId('duel-join'));
    expect(await screen.findByTestId('duel-error')).toHaveTextContent('未找到该对战房间');
    v.unmount();

    mode = 'feature';
    mount('/duel');
    await screen.findByTestId('duel-create');
    fireEvent.click(screen.getByTestId('duel-create'));
    expect(await screen.findByTestId('duel-error')).toHaveTextContent('该功能暂未开放');
  });

  it('揭示失败 DUEL_INVALID_STATE：提示并回读对局与列表', async () => {
    const readyDuel = makeDuel({ status: 'ready', opponentId: 'user-2' });
    let listCalls = 0;
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/duels/me') {
        listCalls += 1;
        return { items: [readyDuel] };
      }
      if (path === '/api/duels/duel-1') return { duel: readyDuel };
      if (path.endsWith('/reveal') && options?.method === 'POST') {
        throw new ApiError(409, 'DUEL_INVALID_STATE');
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/duel');
    fireEvent.click(await screen.findByTestId('duel-item-duel-1'));
    await screen.findByTestId('duel-current');
    fireEvent.click(screen.getByTestId('duel-reveal'));
    expect(await screen.findByTestId('duel-error')).toHaveTextContent('该对战当前状态不可操作');
    await waitFor(() => expect(listCalls).toBeGreaterThanOrEqual(2));
  });

  it('按 ?id= 复算链接进入：GET /api/duels/:id 展示已揭示结果', async () => {
    const revealed = makeRevealResponse().duel;
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/duels/me') return { items: [] };
      if (path === '/api/duels/duel-1') return { duel: revealed };
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/duel?id=duel-1');
    const current = await screen.findByTestId('duel-current');
    expect(m.request).toHaveBeenCalledWith('/api/duels/duel-1');
    expect(within(current).getByTestId('duel-status')).toHaveTextContent('已揭示');
    expect(within(current).getByTestId('duel-server-seed')).toHaveTextContent(SERVER_SEED);
    expect(within(current).getByText('8000')).toBeInTheDocument();
    expect(within(current).getByText('3000')).toBeInTheDocument();
  });

  it('parseDuelCodeInput 支持 8 位码与链接', () => {
    expect(parseDuelCodeInput('abcd2345')).toBe('ABCD2345');
    expect(parseDuelCodeInput('https://www.hashtoy.shop/duel?code=abcd2345')).toBe('ABCD2345');
    expect(parseDuelCodeInput('/duel?code=ABCD2345')).toBe('ABCD2345');
    expect(parseDuelCodeInput('abc')).toBeNull();
    expect(parseDuelCodeInput('https://www.hashtoy.shop/duel')).toBeNull();
  });

  it('游戏大厅入口按 v10.games.duel 开关显隐', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/games') return { items: [] };
      throw new Error(`Unexpected request ${path}`);
    });
    const view = mount('/games');
    expect(await screen.findByTestId('entry-duel')).toHaveAttribute('href', '/duel');
    expect(screen.queryByTestId('entry-team')).not.toBeInTheDocument();
    view.unmount();

    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([]);
      if (path === '/api/games') return { items: [] };
      throw new Error(`Unexpected request ${path}`);
    });
    mount('/games');
    await screen.findByRole('heading', { name: '游戏大厅' });
    expect(screen.queryByTestId('entry-duel')).not.toBeInTheDocument();
  });

  it('对战文案中英 key 对齐、无押注/转账表述且无禁词', () => {
    function keys(x: object, p = ''): string[] {
      return Object.entries(x).flatMap(([k, v]) =>
        typeof v === 'object' && v !== null ? keys(v, p + k + '.') : [p + k],
      );
    }
    expect(keys(zh.duel)).toEqual(keys(en.duel));
    expect(JSON.stringify(zh.duel)).not.toMatch(/投注|赔率|奖金|下注|押注|赌注|充值|提现|返现|返佣|转账/);
    expect(JSON.stringify(en.duel)).not.toMatch(
      /\b(odds|bet|betting|wager|stake|stakes|deposit|withdraw|prize|jackpot|purchase|buy)\b/i,
    );
    // 双方固定参与奖励说明（与输赢无关）存在
    expect(zh.duel.subtitle).toContain('+1 HP / +2 XP');
    expect(zh.duel.subtitle).toContain('与输赢无关');
  });
});
