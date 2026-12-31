// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { InviteOverview, MeResponse, PointsMeResponse, UserPublic } from '@hash-play/shared-types';
import { HomePage, RHINOXCOIN_URL } from '@web/pages/HomePage';
import { ToastProvider } from '@web/components/ui/toast';
import i18n from '@web/i18n';
import en from '@web/i18n/locales/en';
import zh from '@web/i18n/locales/zh';

const mocks = vi.hoisted(() => ({ request: vi.fn(), refreshMe: vi.fn() }));

const user: UserPublic = {
  id: '11111111-1111-4111-8111-111111111111',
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

const invite: InviteOverview = {
  code: 'ABCD2345',
  link: 'https://t.me/hashtoy_bot?startapp=ABCD2345',
  qrUrl: '/api/invite/qr.png',
  stats: { total: 3, active: 2, banned: 1, last7Days: 1 },
};

const me: MeResponse = { user, invite };
const points: PointsMeResponse = {
  hp: 10,
  xp: 20,
  level: 1,
  nextLevelXp: 100,
  progressPercent: 20,
  todayEarned: { hp: 0, xp: 0 },
};

vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: me.user,
    invite: me.invite,
    inviterPreview: null,
    request: mocks.request,
    refreshMe: mocks.refreshMe,
  }),
}));

function mount() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/']}>
        <HomePage />
      </MemoryRouter>
    </ToastProvider>,
  );
}

beforeEach(async () => {
  vi.resetAllMocks();
  mocks.refreshMe.mockResolvedValue(undefined);
  mocks.request.mockImplementation(async (path: string) => {
    if (path === '/api/points/me') return points;
    if (path.includes('qr.png')) return new Blob(['png'], { type: 'image/png' });
    throw new Error(`Unexpected request ${path}`);
  });
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:mock-qr'), revokeObjectURL: vi.fn() }));
  delete (window as unknown as { Telegram?: unknown }).Telegram;
  await i18n.changeLanguage('zh');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as unknown as { Telegram?: unknown }).Telegram;
});

describe('首页外部链接卡片（rhinoxcoin）', () => {
  it('在游戏大厅卡片下方恢复外部链接卡片，结构与样式同大厅卡片一致', () => {
    mount();

    const lobby = screen.getByTestId('home-game-lobby-link');
    const external = screen.getByTestId('home-rhinoxcoin-link');
    expect(lobby).toHaveAttribute('href', '/games');
    expect(external).toHaveAttribute('href', RHINOXCOIN_URL);
    expect(RHINOXCOIN_URL).toBe('https://www.rhinoxcoin.com');
    expect(external).toHaveAttribute('target', '_blank');
    expect(external.getAttribute('rel')).toContain('noopener');

    // 外链卡片位于游戏大厅卡片之后（紧随其后）
    expect(lobby.compareDocumentPosition(external) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(lobby.nextElementSibling).toBe(external);

    // 与游戏大厅卡片共用同一套类名（圆角/内边距/边框/按压/悬停/焦点环）
    expect(external.className).toBe(lobby.className);
    expect(external.className).toContain('apple-press');
    expect(external.className).toContain('rounded-[22px]');
    expect(external.className).toContain('p-4');

    expect(screen.getByText('RhinoxCoin 官网')).toBeInTheDocument();
    expect(screen.getByText('外部链接')).toBeInTheDocument();
    expect(screen.getByText('打开外部站点 www.rhinoxcoin.com 了解更多项目信息')).toBeInTheDocument();
  });

  it('浏览器环境点击外链走 window.open(_blank, noopener,noreferrer) 且不报错', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    mount();

    const external = screen.getByTestId('home-rhinoxcoin-link');
    expect(() => fireEvent.click(external)).not.toThrow();
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith(RHINOXCOIN_URL, '_blank', 'noopener,noreferrer');
  });

  it('Telegram 环境点击外链用 SDK openLink 外部打开，不调用 window.open', () => {
    const openLink = vi.fn();
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    (window as unknown as { Telegram?: unknown }).Telegram = { WebApp: { openLink } };
    mount();

    expect(() => fireEvent.click(screen.getByTestId('home-rhinoxcoin-link'))).not.toThrow();
    expect(openLink).toHaveBeenCalledWith(RHINOXCOIN_URL);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('中文/英文文案齐全且 zh/en key 对齐、无禁词', async () => {
    mount();
    expect(screen.getByText(zh.home.externalSite.title)).toBeInTheDocument();
    expect(screen.getByText(zh.home.externalSite.description)).toBeInTheDocument();

    await i18n.changeLanguage('en');
    expect(await screen.findByText(en.home.externalSite.title)).toBeInTheDocument();
    expect(screen.getByText(en.home.externalSite.description)).toBeInTheDocument();
    expect(screen.getByText(en.home.externalSite.badge)).toBeInTheDocument();
    expect(screen.getByText(en.home.entriesTitle)).toBeInTheDocument();
    expect(screen.getByTestId('home-rhinoxcoin-link')).toHaveAttribute('href', RHINOXCOIN_URL);

    const keys = (obj: Record<string, unknown>, prefix = ''): string[] =>
      Object.entries(obj).flatMap(([key, value]) =>
        value && typeof value === 'object'
          ? keys(value as Record<string, unknown>, `${prefix}${key}.`)
          : [`${prefix}${key}`],
      );
    expect(keys(zh.home.externalSite).sort()).toEqual(keys(en.home.externalSite).sort());
    expect(typeof zh.home.entriesTitle).toBe('string');
    expect(typeof en.home.entriesTitle).toBe('string');
    expect(JSON.stringify(zh.home)).not.toMatch(/提现|充值|下注|押注|赔率|返现|返佣/);
    expect(JSON.stringify(en.home)).not.toMatch(/withdraw|deposit|betting|odds/i);
  });

  it('页面结构顺序：成长卡片 / 身份 / 邀请码 / 统计 / 游戏大厅 / 外部链接', async () => {
    mount();
    await screen.findByText(zh.points.level);
    const text = document.body.textContent ?? '';
    const order = [
      text.indexOf(zh.points.level),
      text.indexOf('Alice'),
      text.indexOf(zh.home.inviteCode),
      text.indexOf(zh.home.statsTitle),
      text.indexOf(zh.home.gameLobby),
      text.indexOf(zh.home.externalSite.title),
    ];
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});
