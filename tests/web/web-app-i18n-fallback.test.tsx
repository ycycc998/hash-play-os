// @vitest-environment jsdom
// M4-F12 T1：已存偏好 en、语言包加载失败回退中文。
// loadLanguage 的 inFlight 是模块级状态，所以每个用例重置模块、换全新的 i18next 实例，
// 并单独成文件：react-i18next 的全局实例被替换后不会串到别的用例。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { InviteOverview, UserPublic } from '@hash-play/shared-types';
import { USER_TOKEN_KEY } from '@web/lib/storage';
import { errorResponse, installFetch, jsonResponse, lastCallTo } from '../frontend-helpers';

type I18n = typeof import('@web/i18n').default;

const USER: UserPublic = {
  id: '11111111-1111-4111-8111-111111111111',
  telegramId: 400001,
  username: 'alice',
  firstName: 'Alice',
  lastName: null,
  nickname: null,
  displayName: 'Alice',
  languageCode: 'en',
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

/** 以中文浏览器启动（导入时不请求 en 包），登录后由服务端偏好 en 触发首次加载并让它失败。 */
async function renderFallbackMePage() {
  vi.resetModules();
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('zh-CN');
  const { default: base } = await vi.importActual<{ default: I18n }>('i18next');
  vi.doMock('i18next', () => ({ default: base.createInstance() }));
  const { default: i18n, localeLoaders } = await import('@web/i18n');
  const { default: App } = await import('@web/App');
  const loader = vi.spyOn(localeLoaders, 'en').mockRejectedValueOnce(new Error('chunk 404'));

  sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
  window.history.pushState({}, '', '/me');
  let currentUser = USER;
  const calls = installFetch((call) => {
    if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
    if (call.url === '/api/me') return jsonResponse({ user: currentUser, invite: INVITE });
    if (call.url.startsWith('/api/notifications')) return jsonResponse({ items: [], unreadCount: 0 });
    if (call.url === '/api/me/settings' && call.method === 'PATCH') {
      const body = call.body as { languageCode: 'zh' | 'en' };
      currentUser = { ...currentUser, languageCode: body.languageCode };
      return jsonResponse({ user: currentUser });
    }
    return undefined;
  });

  render(<App />);
  expect(await screen.findByText('个人设置', {}, { timeout: 5000 })).toBeInTheDocument();
  await waitFor(() => expect(loader).toHaveBeenCalledTimes(1));
  // 等这次失败的请求收尾，之后的点击才是一次新的加载。
  await new Promise((resolve) => setTimeout(resolve, 0));

  const zhButton = screen.getByRole('button', { name: '中文' });
  const enButton = screen.getByRole('button', { name: 'English' });
  expect(zhButton).toHaveAttribute('aria-pressed', 'true');
  expect(enButton).toHaveAttribute('aria-pressed', 'false');
  expect(document.documentElement.lang).toBe('zh-CN');
  expect(i18n.language).toBe('zh');
  return { i18n, calls, loader, zhButton, enButton };
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.doUnmock('i18next');
});

describe('已存偏好 en、语言包加载失败回退中文（T1）', () => {
  it('回退状态下选中态是中文，点「中文」把偏好存为 zh', async () => {
    const { i18n, calls, loader, zhButton, enButton } = await renderFallbackMePage();

    fireEvent.click(zhButton);

    expect(await screen.findByText('设置已保存')).toBeInTheDocument();
    expect(lastCallTo(calls, '/api/me/settings', 'PATCH')?.body).toEqual({ languageCode: 'zh' });
    expect(zhButton).toHaveAttribute('aria-pressed', 'true');
    expect(enButton).toHaveAttribute('aria-pressed', 'false');
    expect(i18n.language).toBe('zh');
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('回退状态下点 English 重新请求语言包并切到英文', async () => {
    const { calls, loader, zhButton, enButton } = await renderFallbackMePage();

    fireEvent.click(enButton);

    // 先断言重新请求：失败结果被缓存时，直接报调用次数，而不是找不到英文文案。
    await waitFor(() =>
      expect(loader, '点 English 后应重新请求 en 语言包（失败的请求是否仍留在缓存里？）').toHaveBeenCalledTimes(2),
    );
    expect(await screen.findByText('Settings')).toBeInTheDocument();
    expect(lastCallTo(calls, '/api/me/settings', 'PATCH')?.body).toEqual({ languageCode: 'en' });
    expect(enButton).toHaveAttribute('aria-pressed', 'true');
    expect(zhButton).toHaveAttribute('aria-pressed', 'false');
    expect(document.documentElement.lang).toBe('en');
  });
});
