// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { GameModule } from '@hash-play/shared-types';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { GamesPage } from '@web/pages/GamesPage';
import { ToastProvider } from '@web/components/ui/toast';
import { ApiError } from '@web/lib/api';
import { POINTS_CHANGED_EVENT } from '@web/lib/points';
import i18n from '@web/i18n';
import zh from '@web/i18n/locales/zh';
import en from '@web/i18n/locales/en';

const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ status: 'authenticated', user: { id: 'user-1' }, request: mocks.request }),
}));

const BUILTIN = ['parity', 'high-low', 'lucky-number', 'hash-color', 'lucky-wheel', 'hash-flip', 'hash-racing'];
const LAUNCH = '/api/third-party/apps/partner_one/launch';
const GAME_FLAGS = ['v04.hash_color', 'v04.lucky_wheel', 'v04.hash_flip', 'v10.games.racing'];

/** 旧版服务端形状：没有 provider/entry/category/badgeKey/iconKey */
const legacy = BUILTIN.map((code, i) => ({
  code, name: code, nameKey: `games.${code}.name`, enabled: true, rulesVersion: 1, sortOrder: i,
  rules: { derivation: 'x', options: [], summaryKey: `games.${code}.rules` },
}));

const partner: GameModule = {
  code: 'partner_one', name: 'Partner Puzzle', nameKey: 'thirdParty.partner_one.name', enabled: true, rulesVersion: 1, sortOrder: 50,
  rules: { derivation: 'third-party-callback-v1', options: [], summaryKey: 'games.thirdParty.rules' },
  provider: 'third_party', entry: 'ticket', category: 'third_party', badgeKey: 'games.badge.thirdParty', iconKey: 'unknown_icon',
};

let thirdPartyFlag: boolean;
let items: unknown[];
let launch: () => unknown;

const calls = (path: string) => mocks.request.mock.calls.filter((call) => call[0] === path);
const mount = () => render(
  <ToastProvider><MemoryRouter><FeatureFlagsProvider><GamesPage /></FeatureFlagsProvider></MemoryRouter></ToastProvider>,
);
const openButton = () => within(screen.getByTestId('game-card-third-partner_one')).getByRole('button');

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  thirdPartyFlag = true;
  items = [...legacy, partner];
  launch = () => ({ appCode: 'partner_one', name: 'Partner Puzzle', nameKey: partner.nameKey, originUrl: 'https://partner.example.com', ticket: 'tick et/1', expiresAt: '2027-01-02T00:05:00Z' });
  mocks.request.mockImplementation(async (path: string) => {
    if (path === '/api/features') {
      return { items: [...GAME_FLAGS.map((key) => ({ key, enabled: true })), { key: 'v10.third_party', enabled: thirdPartyFlag }] };
    }
    if (path === '/api/games') return { items };
    if (path === LAUNCH) return launch();
    throw new ApiError(404, 'NOT_FOUND');
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('M4-B21 大厅第三方卡片与沙盒', () => {
  it('旧接口缺 provider/entry 时 7 款内置照旧以站内链接进入', async () => {
    items = legacy;
    mount();
    await screen.findByTestId('game-card-parity');
    await waitFor(() => expect(screen.getByTestId('game-card-hash-racing')).toBeTruthy());
    for (const code of BUILTIN) {
      expect(within(screen.getByTestId(`game-card-${code}`)).getByRole('link').getAttribute('href')).toBe(`/games/${code}`);
    }
    expect(screen.queryByText('第三方')).toBeNull();
  });

  it('渲染角标、回退图标与名称、说明文案', async () => {
    mount();
    const card = await screen.findByTestId('game-card-third-partner_one');
    expect(card.textContent).toContain('Partner Puzzle');
    expect(card.textContent).toContain('第三方');
    expect(card.textContent).toContain(zh.games.thirdParty.rules);
    expect(card.querySelector('svg.lucide-blocks')).toBeTruthy();
    expect(within(card).queryByRole('link')).toBeNull();
  });

  it('nameKey 存在时优先使用翻译', async () => {
    items = [{ ...partner, nameKey: 'games.title' }];
    mount();
    expect((await screen.findByTestId('game-card-third-partner_one')).textContent).toContain(zh.games.title);
  });

  it('flag 关闭：无第三方卡片、无 launch 请求', async () => {
    thirdPartyFlag = false;
    mount();
    await screen.findByTestId('game-card-parity');
    expect(screen.queryByTestId('game-card-third-partner_one')).toBeNull();
    expect(screen.queryByText('Partner Puzzle')).toBeNull();
    expect(calls(LAUNCH)).toHaveLength(0);
  });

  it('点击 → launch 一次 → 受限 iframe；关闭后移除并广播积分刷新', async () => {
    const changed = vi.fn();
    window.addEventListener(POINTS_CHANGED_EVENT, changed);
    mount();
    await screen.findByTestId('game-card-third-partner_one');
    const button = openButton();
    fireEvent.click(button);
    fireEvent.click(button);
    const dialog = await screen.findByTestId('third-party-frame');
    expect(calls(LAUNCH)).toHaveLength(1);
    const frame = dialog.querySelector('iframe')!;
    expect(frame.getAttribute('src')).toBe('https://partner.example.com?ticket=tick%20et%2F1');
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(frame.getAttribute('allow')).toBe('');
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭游戏' }));
    await waitFor(() => expect(document.querySelector('iframe')).toBeNull());
    expect(screen.getByTestId('third-party-closed').textContent).toContain('服务端记录');
    expect(changed).toHaveBeenCalledTimes(1);
    expect(mocks.request.mock.calls.every((call) => (call[1] as { method?: string } | undefined)?.method === undefined)).toBe(true);
    window.removeEventListener(POINTS_CHANGED_EVENT, changed);
  });

  it('iframe 超时未加载时给出提示，关闭按钮始终可用', async () => {
    mount();
    await screen.findByTestId('game-card-third-partner_one');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(openButton());
    const dialog = await screen.findByTestId('third-party-frame');
    await act(async () => {}); // 先让挂载 effect 注册定时器
    await act(async () => { await vi.advanceTimersByTimeAsync(12_100); });
    expect(within(dialog).getByRole('alert').textContent).toBe(zh.games.thirdParty.slow);
    expect(within(dialog).getByRole('button', { name: '关闭游戏' })).toBeTruthy();
  });

  it.each(['THIRD_PARTY_NOT_ALLOWED', 'THIRD_PARTY_SIGNATURE_INVALID', 'FEATURE_DISABLED'] as const)('launch 返回 %s 显示文案且不开 iframe', async (code) => {
    launch = () => { if (code === 'FEATURE_DISABLED') thirdPartyFlag = false; throw new ApiError(403, code); };
    mount();
    await screen.findByTestId('game-card-third-partner_one');
    fireEvent.click(openButton());
    expect((await screen.findByTestId('third-party-error')).textContent).toBe(zh.errors[code]);
    expect(document.querySelector('iframe')).toBeNull();
    if (code === 'FEATURE_DISABLED') await waitFor(() => expect(screen.queryByTestId('game-card-third-partner_one')).toBeNull());
  });

  it.each([window.location.origin, 'http://partner.example.com', 'javascript:alert(1)'])('拒绝不安全的 originUrl %s', async (originUrl) => {
    launch = () => ({ originUrl, ticket: 't' });
    mount();
    await screen.findByTestId('game-card-third-partner_one');
    fireEvent.click(openButton());
    expect((await screen.findByTestId('third-party-error')).textContent).toBe(zh.errors.THIRD_PARTY_NOT_ALLOWED);
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('zh/en 全量 key 对齐且第三方文案无禁词', () => {
    const keys = (value: object, prefix = ''): string[] => Object.entries(value).flatMap(([key, child]) =>
      child && typeof child === 'object' ? keys(child, `${prefix}${key}.`) : [`${prefix}${key}`]);
    expect(keys(en).sort()).toEqual(keys(zh).sort());
    const text = JSON.stringify([zh.games.thirdParty, en.games.thirdParty, zh.games.badge, en.games.badge]);
    expect(text).not.toMatch(/提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注|withdraw|cash ?out|deposit|\bbet|odds|jackpot|cashback|commission|wager/i);
  });
});
