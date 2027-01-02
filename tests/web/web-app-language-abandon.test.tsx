// @vitest-environment jsdom
// M4-F12 F1 / F2：等 en 语言包期间登出或离开「我的」，这次切换应作废。
// 与 web-app-i18n-fallback 一样，每个用例换全新的 i18next 实例，让 en 包重新处于未加载状态。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { InviteOverview, UserPublic } from '@hash-play/shared-types';
import { USER_TOKEN_KEY } from '@web/lib/storage';
import { installFetch, jsonResponse, errorResponse, noContentResponse } from '../frontend-helpers';

type I18n = typeof import('@web/i18n').default;

const USER: UserPublic = {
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

const INVITE: InviteOverview = {
  code: 'ABCD2345',
  link: 'https://t.me/hashtoy_bot?startapp=ABCD2345',
  qrUrl: '/api/invite/qr.png',
  stats: { total: 0, active: 0, banned: 0, last7Days: 0 },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

/** Telegram 环境下停在 /me，en 语言包挂起，由用例决定何时放行或失败。 */
async function renderPendingMePage(options: { logoutGate?: Promise<void> } = {}) {
  vi.resetModules();
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('zh-CN');
  const { default: base } = await vi.importActual<{ default: I18n }>('i18next');
  vi.doMock('i18next', () => ({ default: base.createInstance() }));
  const { default: i18n, localeLoaders } = await import('@web/i18n');
  const { default: App } = await import('@web/App');
  const enModule = await import('@web/i18n/locales/en');
  const chunk = deferred<typeof enModule>();
  const loader = vi.spyOn(localeLoaders, 'en').mockImplementation(() => chunk.promise);

  (window as unknown as { Telegram?: unknown }).Telegram = {
    WebApp: { initData: 'query_id=test&hash=abc', colorScheme: 'light', ready: vi.fn(), expand: vi.fn() },
  };
  sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
  window.history.pushState({}, '', '/me');
  let currentUser = USER;
  const calls = installFetch(async (call) => {
    if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
    if (call.url === '/api/auth/telegram') {
      return jsonResponse({
        token: 'again',
        expiresAt: '2026-12-30',
        isNewUser: false,
        user: currentUser,
        inviteBinding: { status: 'ignored' },
      });
    }
    if (call.url === '/api/auth/logout') {
      await options.logoutGate;
      return noContentResponse();
    }
    if (call.url === '/api/me') return jsonResponse({ user: currentUser, invite: INVITE });
    if (call.url.startsWith('/api/notifications')) return jsonResponse({ items: [], unreadCount: 0 });
    if (call.url === '/api/me/settings' && call.method === 'PATCH') {
      const body = call.body as { languageCode: 'zh' | 'en' };
      currentUser = { ...currentUser, languageCode: body.languageCode };
      return jsonResponse({ user: currentUser });
    }
    // 首页等页面的其它请求与本用例无关。
    return errorResponse(404, 'NOT_FOUND');
  });

  render(<App />);
  expect(await screen.findByText('个人设置', {}, { timeout: 5000 })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'English' }));
  await waitFor(() => expect(loader).toHaveBeenCalledTimes(1));

  const release = async () => {
    chunk.resolve(enModule);
    await waitFor(() => expect(i18n.hasResourceBundle('en', 'translation')).toBe(true));
    await tick();
  };
  const fail = async () => {
    chunk.reject(new Error('chunk 404'));
    await tick();
  };
  const patches = () => calls.filter((c) => c.url === '/api/me/settings' && c.method === 'PATCH');
  const logins = () => calls.filter((c) => c.url === '/api/auth/telegram');
  return { i18n, loader, release, fail, patches, logins };
}

async function confirmLogout() {
  fireEvent.click(screen.getByRole('button', { name: '退出登录' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: '退出' }));
}

async function leaveAndReturn() {
  fireEvent.click(document.querySelector('a[href="/"]')!);
  await waitFor(() => expect(screen.queryByText('个人设置')).not.toBeInTheDocument());
  fireEvent.click(document.querySelector('a[href="/me"]')!);
  expect(await screen.findByText('个人设置')).toBeInTheDocument();
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  delete (window as unknown as { Telegram?: unknown }).Telegram;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.doUnmock('i18next');
});

describe('等语言包期间登出（F1）', () => {
  it('登出完成后语言包才到：保持登出，不发 PATCH、不重新登录', async () => {
    const { i18n, release, patches, logins } = await renderPendingMePage();

    await confirmLogout();
    expect(await screen.findByText('你已退出登录')).toBeInTheDocument();
    await release();

    expect(patches()).toHaveLength(0);
    expect(logins()).toHaveLength(0);
    expect(sessionStorage.getItem(USER_TOKEN_KEY)).toBeNull();
    expect(screen.getByText('你已退出登录')).toBeInTheDocument();
    expect(i18n.language).toBe('zh');
  });

  it('登出请求还没返回时语言包到了：同样不发 PATCH', async () => {
    const gate = deferred<void>();
    const { release, patches, logins } = await renderPendingMePage({ logoutGate: gate.promise });

    await confirmLogout();
    await release();
    expect(patches()).toHaveLength(0);

    gate.resolve();
    expect(await screen.findByText('你已退出登录')).toBeInTheDocument();
    expect(logins()).toHaveLength(0);
  });
});

describe('等语言包期间离开「我的」（F2）', () => {
  it('回来改点「中文」后放行，旧的英文切换不再生效', async () => {
    const { i18n, release, patches } = await renderPendingMePage();

    await leaveAndReturn();
    fireEvent.click(screen.getByRole('button', { name: '中文' }));
    await release();

    expect(patches()).toHaveLength(0);
    expect(i18n.language).toBe('zh');
    expect(screen.getByRole('button', { name: '中文' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('回来再点 English，只有这一次生效', async () => {
    const { loader, release, patches } = await renderPendingMePage();

    await leaveAndReturn();
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    await release();

    expect(await screen.findByText('Settings')).toBeInTheDocument();
    expect(patches().map((c) => c.body)).toEqual([{ languageCode: 'en' }]);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('离开后语言包加载失败：不再弹过期的网络错误', async () => {
    const { fail, patches } = await renderPendingMePage();

    await leaveAndReturn();
    await fail();

    expect(patches()).toHaveLength(0);
    expect(screen.queryByText('网络连接失败，请检查网络后重试')).not.toBeInTheDocument();
  });
});
