// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  AuthTelegramResponse,
  InviteOverview,
  MeResponse,
  NotificationItem,
  UserPublic,
} from '@hash-play/shared-types';
import App from '@web/App';
import i18n, { localeLoaders } from '@web/i18n';
import en from '@web/i18n/locales/en';
import { USER_TOKEN_KEY } from '@web/lib/storage';
import { errorResponse, installFetch, jsonResponse, lastCallTo, noContentResponse } from '../frontend-helpers';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const INVITE_CODE = 'ABCD2345';
const INVITE_LINK = `https://t.me/hashtoy_bot?startapp=${INVITE_CODE}`;

function makeUser(overrides: Partial<UserPublic> = {}): UserPublic {
  return {
    id: USER_ID,
    telegramId: 400001,
    username: 'alice',
    firstName: 'Alice',
    lastName: null,
    nickname: null,
    displayName: 'Alice',
    languageCode: 'zh',
    status: 'active',
    inviteCode: INVITE_CODE,
    invitedBy: null,
    inviteBoundAt: null,
    notifyOptIn: true,
    createdAt: '2026-12-29T01:00:00.000Z',
    lastSeenAt: '2026-12-29T02:00:00.000Z',
    ...overrides,
  };
}

function makeInvite(overrides: Partial<InviteOverview> = {}): InviteOverview {
  return {
    code: INVITE_CODE,
    link: INVITE_LINK,
    qrUrl: '/api/invite/qr.png',
    stats: { total: 0, active: 0, banned: 0, last7Days: 0 },
    ...overrides,
  };
}

function makeMe(userOverrides: Partial<UserPublic> = {}, inviteOverrides: Partial<InviteOverview> = {}): MeResponse {
  return { user: makeUser(userOverrides), invite: makeInvite(inviteOverrides) };
}

const EMPTY_NOTIFICATIONS = { items: [], unreadCount: 0 };

const STATUS_RESPONSE = {
  version: '1.1.0',
  stage: 'M5 / V1.1',
  tasks: { total: 10, done: 10, inProgress: 0, failed: 0, blocked: 0, todo: 0 },
  tests: { available: true, total: 0, passed: 0, failed: 0, generatedAt: null },
  uptimeSeconds: 12,
  telegram: { connected: false, botUsername: 'hashtoy_bot', mode: 'test' },
  database: { healthy: true, engine: 'pglite' },
  lastRelease: { tag: null, publishedAt: null },
  generatedAt: '2026-12-29T02:00:00.000Z',
};

const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function setTelegram(initData: string, extra: Record<string, unknown> = {}) {
  (window as unknown as { Telegram?: unknown }).Telegram = {
    WebApp: {
      initData,
      colorScheme: 'dark',
      ready: vi.fn(),
      expand: vi.fn(),
      ...extra,
    },
  };
}

function stubClipboard(): ReturnType<typeof vi.fn> {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
  return writeText;
}

beforeEach(async () => {
  cleanup();
  sessionStorage.clear();
  delete (window as unknown as { Telegram?: unknown }).Telegram;
  window.history.pushState({}, '', '/');
  document.documentElement.className = '';
  await i18n.changeLanguage('zh');
  Object.defineProperty(URL, 'createObjectURL', {
    value: vi.fn(() => 'blob:mock-qr'),
    writable: true,
    configurable: true,
  });
  Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true, configurable: true });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('登录落地页与 dev 登录开关探测', () => {
  it('非 Telegram 环境显示「请在 Telegram 内打开」，且 dev 登录未开启时不渲染开发登录卡片', async () => {
    const calls = installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/status') return jsonResponse(STATUS_RESPONSE);
      return undefined;
    });

    render(<App />);

    expect(await screen.findByText('请在 Telegram 内打开')).toBeInTheDocument();
    expect(screen.getAllByText(/@hashtoy_bot/).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain('@@');
    expect(screen.queryByTestId('dev-login-card')).not.toBeInTheDocument();
    const probe = calls.find((c) => c.url === '/api/auth/dev');
    expect(probe?.method).toBe('POST');
    expect(probe?.rawBody).toBe('{}');
    expect(lastCallTo(calls, '/api/auth/telegram')).toBeUndefined();
  });

  it('探测到 /api/auth/dev 返回 400 时显示开发登录卡片，并可用 dev 签名完成登录', async () => {
    const timestamp = 1_767_000_000_000;
    const signature = 'a'.repeat(64);
    const authResp: AuthTelegramResponse = {
      token: 'dev-token',
      expiresAt: '2026-12-30T02:00:00.000Z',
      isNewUser: true,
      user: makeUser(),
      inviteBinding: { status: 'bound' },
    };
    const calls = installFetch((call) => {
      if (call.url === '/api/auth/dev') {
        const body = call.body as Record<string, unknown> | undefined;
        if (call.method === 'POST' && body && 'telegramId' in body) return jsonResponse(authResp);
        return errorResponse(400, 'VALIDATION_ERROR');
      }
      if (call.url.startsWith('/__dev/sign')) {
        return jsonResponse({ telegramId: 400001, timestamp, signature });
      }
      if (call.url === '/api/status') return jsonResponse(STATUS_RESPONSE);
      if (call.url === '/api/me') return jsonResponse(makeMe());
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url === '/api/invite/qr.png') {
        return new Response(PNG_BYTES, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      return undefined;
    });

    render(<App />);

    const card = await screen.findByTestId('dev-login-card');
    expect(within(card).getByText('开发模式登录')).toBeInTheDocument();
    fireEvent.change(within(card).getByLabelText('Telegram ID'), { target: { value: '400001' } });
    fireEvent.click(within(card).getByRole('button', { name: '开发登录' }));

    expect(await screen.findByTestId('platform-user-id')).toHaveTextContent(USER_ID);
    expect(sessionStorage.getItem(USER_TOKEN_KEY)).toBe('dev-token');

    const signCall = calls.find((c) => c.url.startsWith('/__dev/sign'));
    expect(signCall?.url).toBe('/__dev/sign?telegramId=400001');
    const loginCall = calls.find(
      (c) => c.url === '/api/auth/dev' && c.method === 'POST' && (c.body as Record<string, unknown>)?.telegramId === 400001,
    );
    expect(loginCall?.body).toEqual({ telegramId: 400001, timestamp, signature });
    const meCall = calls.find((c) => c.url === '/api/me' && c.method === 'GET');
    expect(meCall?.headers.authorization).toBe('Bearer dev-token');
  });
});

describe('Telegram initData 登录（F02）', () => {
  it.each(['rejected', 'ignored', 'bound'] as const)('静默登录邀请状态 %s：仅 rejected 提示拒绝', async status => {
    window.history.pushState({}, '', '/games?startapp=ABCD2345');
    setTelegram('query_id=test&hash=abc');
    installFetch(call => {
      if(call.url === '/api/auth/dev') return errorResponse(404,'NOT_FOUND');
      if(call.url === '/api/auth/telegram') return jsonResponse({token:'tg-token',expiresAt:'2026-12-30',isNewUser:false,user:makeUser(),inviteBinding:{status,reason:'INVITE_ALREADY_BOUND'}});
      if(call.url === '/api/me') return jsonResponse(makeMe());
      if(call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if(call.url === '/api/games') return jsonResponse({items:[]});
      return undefined;
    });
    render(<App/>);
    await screen.findByRole('heading',{name:'游戏大厅'});
    if(status === 'rejected') expect(await screen.findByText('你已绑定过邀请人，本次邀请不再生效')).toBeInTheDocument();
    else expect(screen.queryByText('你已绑定过邀请人，本次邀请不再生效')).not.toBeInTheDocument();
  });

  it('携带 ?ref 时把规范化后的 ref 与 initData 一起提交，token 存 sessionStorage，并跟随 Telegram 深色主题', async () => {
    window.history.pushState({}, '', '/?ref=abcd2345');
    const ready = vi.fn();
    const expand = vi.fn();
    setTelegram('query_id=test&user=%7B%22id%22%3A500001%7D&hash=abc', {
      ready,
      expand,
      initDataUnsafe: { user: { id: 500001, first_name: 'Tele', username: 'tele_user' } },
    });
    const authResp: AuthTelegramResponse = {
      token: 'tg-token',
      expiresAt: '2026-12-30T02:00:00.000Z',
      isNewUser: true,
      user: makeUser(),
      inviteBinding: { status: 'bound', inviterUserId: 'inviter-uuid' },
    };
    const calls = installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/auth/telegram' && call.method === 'POST') return jsonResponse(authResp);
      if (call.url === '/api/me') return jsonResponse(makeMe());
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url === '/api/invite/qr.png') {
        return new Response(PNG_BYTES, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByTestId('platform-user-id')).toHaveTextContent(USER_ID);
    expect(sessionStorage.getItem(USER_TOKEN_KEY)).toBe('tg-token');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(ready).toHaveBeenCalled();
    expect(expand).toHaveBeenCalled();

    const authCall = calls.find((c) => c.url === '/api/auth/telegram');
    expect(authCall?.method).toBe('POST');
    expect(authCall?.body).toEqual({
      initData: 'query_id=test&user=%7B%22id%22%3A500001%7D&hash=abc',
      ref: 'ABCD2345',
      channel: 'telegram',
    });
    expect(authCall?.headers.authorization).toBeUndefined();

    const meCall = calls.find((c) => c.url === '/api/me');
    expect(meCall?.headers.authorization).toBe('Bearer tg-token');
    expect(calls.every((c) => !c.url.includes('tg-token'))).toBe(true);
  });

  it.each([
    ['INVALID_INIT_DATA', 401, '登录已失效，请重新打开小程序'],
    ['INIT_DATA_EXPIRED', 401, '登录已失效，请重新打开小程序'],
    ['RATE_LIMITED', 429, '操作过于频繁'],
  ])('登录返回 %s 时展示对应错误状态，且不保存 token', async (code, status, title) => {
    window.history.pushState({}, '', '/');
    setTelegram('query_id=test&hash=abc');
    installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/status') return jsonResponse(STATUS_RESPONSE);
      if (call.url === '/api/auth/telegram') return errorResponse(status, code);
      return undefined;
    });

    render(<App />);

    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(sessionStorage.getItem(USER_TOKEN_KEY)).toBeNull();
    if (status === 401) {
      expect(screen.getByText(/关闭小程序后，从 @hashtoy_bot 重新打开即可/)).toBeInTheDocument();
    } else {
      expect(screen.getByText('请稍后再试。')).toBeInTheDocument();
    }
  });

  it('登录返回 USER_BANNED 时展示封禁页', async () => {
    setTelegram('query_id=test&hash=abc');
    installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/auth/telegram') return errorResponse(403, 'USER_BANNED');
      return undefined;
    });

    render(<App />);

    const matches = await screen.findAllByText('账号已被封禁');
    expect(matches.length).toBeGreaterThan(0);
    expect(screen.getByText(/当前无法使用 HASH PLAY/)).toBeInTheDocument();
    expect(sessionStorage.getItem(USER_TOKEN_KEY)).toBeNull();
  });

  it('sessionStorage 中的 token 已失效（401）时清除 token 并重新用 initData 登录', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'stale-token');
    setTelegram('query_id=fresh&hash=abc');
    const authResp: AuthTelegramResponse = {
      token: 'fresh-token',
      expiresAt: '2026-12-30T02:00:00.000Z',
      isNewUser: false,
      user: makeUser(),
      inviteBinding: { status: 'ignored' },
    };
    const calls = installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') {
        if (call.headers.authorization === 'Bearer stale-token') return errorResponse(401, 'UNAUTHORIZED');
        return jsonResponse(makeMe());
      }
      if (call.url === '/api/auth/telegram') return jsonResponse(authResp);
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url === '/api/invite/qr.png') {
        return new Response(PNG_BYTES, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByTestId('platform-user-id')).toHaveTextContent(USER_ID);
    expect(sessionStorage.getItem(USER_TOKEN_KEY)).toBe('fresh-token');
    const authCall = calls.find((c) => c.url === '/api/auth/telegram');
    expect(authCall?.body).toEqual({ initData: 'query_id=fresh&hash=abc', channel: 'telegram' });
    const meCalls = calls.filter((c) => c.url === '/api/me');
    expect(meCalls[0]?.headers.authorization).toBe('Bearer stale-token');
    expect(meCalls[meCalls.length - 1]?.headers.authorization).toBe('Bearer fresh-token');
  });

  it('已有封禁用户 token 时 /api/me 返回 USER_BANNED → 封禁页并清除 token', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'banned-token');
    installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return errorResponse(403, 'USER_BANNED');
      return undefined;
    });

    render(<App />);

    const matches = await screen.findAllByText('账号已被封禁');
    expect(matches.length).toBeGreaterThan(0);
    expect(sessionStorage.getItem(USER_TOKEN_KEY)).toBeNull();
  });
});

describe('首页（F03）', () => {
  it('展示真实资料/邀请码/统计（来源 /api/me），二维码带 Authorization 获取，缺失的访问数显示 0 且不发假请求', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    const me = makeMe(
      { displayName: 'Alice', nickname: '爱丽丝' },
      {
        code: INVITE_CODE,
        link: INVITE_LINK,
        stats: { total: 3, active: 2, banned: 1, last7Days: 1 },
      },
    );
    const calls = installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse(me);
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url === '/api/invite/qr.png') {
        return new Response(PNG_BYTES, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      return undefined;
    });
    const writeText = stubClipboard();
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    render(<App />);

    expect(await screen.findByTestId('platform-user-id')).toHaveTextContent(USER_ID);
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getAllByText(INVITE_CODE).length).toBeGreaterThan(0);

    // 统计只来自接口真实字段；访问数 V0.1 无接口字段 → 0 + 暂未统计
    expect(screen.getByTestId('stat-invited').textContent).toContain('3');
    expect(screen.getByTestId('stat-invited').textContent).toContain('已邀请人数');
    expect(screen.getByTestId('stat-active').textContent).toContain('2');
    expect(screen.getByTestId('stat-active').textContent).toContain('有效绑定数');
    expect(screen.getByTestId('stat-visits').textContent).toContain('0');
    expect(screen.getByTestId('stat-visits').textContent).toContain('暂未统计');
    expect(screen.getByText('近 7 天新增 1 人')).toBeInTheDocument();
    expect(screen.getByText('其中 1 人已封禁')).toBeInTheDocument();

    // 游戏大厅已开放，入口指向真实大厅
    expect(screen.getByText('已开放')).toBeInTheDocument();
    expect(screen.getByText('游戏大厅').closest('a')).toHaveAttribute('href', '/games');
    expect(screen.queryByText(/暂无邀请数据/)).not.toBeInTheDocument();

    // HIG 底部 Tab Bar 固定 4 项：首页｜游戏｜好友｜我的（分享/成就/权益收入分组页面）
    const nav = screen.getByRole('navigation', { name: '首页' });
    const navLabels = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent?.trim());
    expect(navLabels).toEqual(['首页', '游戏', '好友', '我的']);

    // 二维码：由后端 /api/invite/qr.png 生成，带 Authorization 头获取，不带 token 查询参数
    const img = await screen.findByAltText('我的邀请二维码');
    expect(img.getAttribute('src')).toBe('blob:mock-qr');
    const qrCall = lastCallTo(calls, '/api/invite/qr.png');
    expect(qrCall?.headers.authorization).toBe('Bearer test-token');
    expect(qrCall?.url).toBe('/api/invite/qr.png');
    expect(calls.every((c) => !c.url.includes('test-token'))).toBe(true);
    expect(URL.createObjectURL).toHaveBeenCalled();

    // 复制分享链接
    fireEvent.click(screen.getByRole('button', { name: '复制分享链接' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(INVITE_LINK));
    expect(await screen.findByText('已复制')).toBeInTheDocument();

    // Telegram 分享（浏览器环境退回 window.open）
    fireEvent.click(screen.getByRole('button', { name: '分享给好友' }));
    expect(openSpy).toHaveBeenCalledTimes(1);
    const shareUrl = new URL(String(openSpy.mock.calls[0]?.[0]));
    expect(shareUrl.origin + shareUrl.pathname).toBe('https://t.me/share/url');
    // V0.5 增长：分享链接带细分渠道后缀（--dm），邀请码前缀不变
    expect(shareUrl.searchParams.get('url')).toBe(`${INVITE_LINK}--dm`);
    expect(shareUrl.searchParams.get('text')).toContain(INVITE_CODE);
  });

  it('统计为 0 时如实显示 0', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse(makeMe());
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url === '/api/invite/qr.png') {
        return new Response(PNG_BYTES, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByTestId('stat-invited')).toHaveTextContent('0');
    expect(screen.getByTestId('stat-active').textContent).toContain('0');
    expect(screen.getByTestId('stat-visits').textContent).toContain('0');
    expect(screen.queryByText(/近 7 天新增/)).not.toBeInTheDocument();
  });
});

describe('分享页', () => {
  it('展示大二维码、链接、绑定说明，并提供 Telegram 分享与复制', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse(makeMe());
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url === '/api/invite/qr.png') {
        return new Response(PNG_BYTES, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      return undefined;
    });
    const writeText = stubClipboard();
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    window.history.pushState({}, '', '/share');

    render(<App />);

    expect(await screen.findByAltText('我的邀请二维码')).toBeInTheDocument();
    expect(screen.getAllByText(INVITE_LINK).length).toBeGreaterThan(0);
    expect(screen.getByText('好友首次打开并确认后绑定。')).toBeInTheDocument();
    expect(screen.getByText(/@hashtoy_bot/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '复制链接' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(INVITE_LINK));
    fireEvent.click(screen.getByRole('button', { name: 'Telegram 分享' }));
    expect(openSpy).toHaveBeenCalledTimes(1);
  });
});

describe('好友页（F04）', () => {
  it('展示好友列表：用户名掩码、加入时间、来源渠道，不展示完整用户名', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    window.history.pushState({}, '', '/friends');
    const calls = installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse(makeMe());
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url.startsWith('/api/invites')) {
        return jsonResponse({
          items: [
            {
              userId: 'friend-user-1',
              displayName: 'Bob',
              username: 'bobby_long',
              joinedAt: '2026-12-29T01:30:00.000Z',
              status: 'active',
              channel: 'telegram',
            },
          ],
          page: 1,
          pageSize: 20,
          total: 1,
        });
      }
      return undefined;
    });

    render(<App />);

    const list = await screen.findByTestId('friends-list');
    expect(within(list).getByText('Bob')).toBeInTheDocument();
    expect(within(list).getByText('@b***g')).toBeInTheDocument();
    expect(within(list).getByText('Telegram 直接打开')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('bobby_long');
    expect(screen.getByText('共 1 位好友')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /加载更多/ })).not.toBeInTheDocument();

    const invitesCall = calls.find((c) => c.url.startsWith('/api/invites'));
    expect(invitesCall?.url).toBe('/api/invites?page=1&pageSize=20');
    expect(invitesCall?.headers.authorization).toBe('Bearer test-token');
  });

  it('空状态展示占位文案与去分享入口', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    window.history.pushState({}, '', '/friends');
    installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse(makeMe());
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url.startsWith('/api/invites')) {
        return jsonResponse({ items: [], page: 1, pageSize: 20, total: 0 });
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByText('还没有好友加入')).toBeInTheDocument();
    expect(screen.getByText(/好友首次打开并确认后就会出现在这里/)).toBeInTheDocument();
    const goShare = screen.getByRole('link', { name: /去分享/ });
    expect(goShare.getAttribute('href')).toBe('/share');
  });

  it('分页：加载更多会请求下一页并追加', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    window.history.pushState({}, '', '/friends');
    const allItems = Array.from({ length: 21 }, (_, index) => ({
      userId: `friend-${index + 1}`,
      displayName: `Friend ${String(index + 1).padStart(2, '0')}`,
      username: null,
      joinedAt: '2026-12-29T01:30:00.000Z',
      status: 'active' as const,
      channel: index % 2 === 0 ? ('telegram' as const) : ('share_link' as const),
    }));
    const calls = installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse(makeMe());
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url.startsWith('/api/invites')) {
        const page = Number(new URL(call.url, 'http://localhost').searchParams.get('page'));
        return jsonResponse({
          items: page === 1 ? allItems.slice(0, 20) : allItems.slice(20),
          page,
          pageSize: 20,
          total: 21,
        });
      }
      return undefined;
    });

    render(<App />);

    const list = await screen.findByTestId('friends-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(20);
    const loadMore = screen.getByRole('button', { name: '加载更多（已显示 20 / 21）' });
    fireEvent.click(loadMore);

    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(21));
    const inviteUrls = calls.filter((c) => c.url.startsWith('/api/invites')).map((c) => c.url);
    expect(inviteUrls).toContain('/api/invites?page=2&pageSize=20');
  });
});

describe('通知页（F05）', () => {
  it('显示未读红点与通知内容；单条已读与全部已读调用 POST /api/notifications/read', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    window.history.pushState({}, '', '/notifications');
    const readIds = new Set<string>();
    const baseItems: NotificationItem[] = [
      {
        id: 'n1',
        type: 'friend_joined',
        data: { friendUserId: 'u1', friendName: 'Bob', friendUsername: 'bobby_long', channel: 'telegram' },
        readAt: null,
        createdAt: '2026-12-29T02:05:00.000Z',
      },
      {
        id: 'n2',
        type: 'system',
        data: { event: 'account_unbanned' },
        readAt: null,
        createdAt: '2026-12-29T02:00:00.000Z',
      },
    ];
    const notificationsPayload = () => {
      const items = baseItems.map((item) =>
        readIds.has(item.id) ? { ...item, readAt: '2026-12-29T02:10:00.000Z' } : item,
      );
      return { items, unreadCount: items.filter((item) => !item.readAt).length };
    };
    const calls = installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse(makeMe());
      if (call.url === '/api/notifications/read' && call.method === 'POST') {
        const body = call.body as { ids?: string[] } | undefined;
        const before = notificationsPayload().unreadCount;
        if (body?.ids && body.ids.length > 0) {
          for (const id of body.ids) readIds.add(id);
        } else {
          for (const item of baseItems) readIds.add(item.id);
        }
        const after = notificationsPayload().unreadCount;
        return jsonResponse({ updated: before - after, unreadCount: after });
      }
      if (call.url.startsWith('/api/notifications')) return jsonResponse(notificationsPayload());
      return undefined;
    });

    render(<App />);

    const list = await screen.findByTestId('notifications-list');
    expect(within(list).getByText('Bob（@b***g）通过你的邀请加入了')).toBeInTheDocument();
    expect(within(list).getByText('账号已解除封禁，欢迎回来。')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('bobby_long');
    expect(screen.getByTestId('unread-summary')).toHaveTextContent('2 条未读');
    expect(screen.getByTestId('unread-badge')).toHaveTextContent('2');

    // 未读数来自接口；通知页请求带 token
    const listCall = lastCallTo(calls, '/api/notifications', 'GET');
    expect(listCall?.headers.authorization).toBe('Bearer test-token');

    // 点击未读通知 → POST { ids: ['n1'] }
    fireEvent.click(within(list).getByRole('button', { name: /Bob/ }));
    await waitFor(() => expect(screen.getByTestId('unread-summary')).toHaveTextContent('1 条未读'));
    expect(screen.getByTestId('unread-badge')).toHaveTextContent('1');
    const readOne = calls.filter((c) => c.url === '/api/notifications/read').at(-1);
    expect(readOne?.method).toBe('POST');
    expect(readOne?.body).toEqual({ ids: ['n1'] });

    // 全部已读 → POST {}，红点消失
    const markAll = screen.getByRole('button', { name: '全部已读' });
    fireEvent.click(markAll);
    await waitFor(() => expect(screen.getByTestId('unread-summary')).toHaveTextContent('已全部读完'));
    expect(screen.queryByTestId('unread-badge')).not.toBeInTheDocument();
    const readAll = calls.filter((c) => c.url === '/api/notifications/read').at(-1);
    expect(readAll?.body).toEqual({});
    expect(screen.getByRole('button', { name: '全部已读' })).toBeDisabled();
  });

  it('空通知列表展示空状态', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    window.history.pushState({}, '', '/notifications');
    installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse(makeMe());
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      return undefined;
    });

    render(<App />);

    expect(await screen.findByText('暂时没有通知')).toBeInTheDocument();
    expect(screen.getByTestId('unread-summary')).toHaveTextContent('已全部读完');
    expect(screen.queryByTestId('unread-badge')).not.toBeInTheDocument();
  });
});

describe('我的页（F06）', () => {
  it('通知开关、昵称修改调用 PATCH /api/me/settings；退出登录清 token 并停留在已退出页', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    window.history.pushState({}, '', '/me');
    let currentUser = makeUser();
    const calls = installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse({ user: currentUser, invite: makeInvite() });
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url === '/api/me/settings' && call.method === 'PATCH') {
        const body = call.body as { notifyOptIn?: boolean; nickname?: string | null; languageCode?: 'zh' | 'en' };
        currentUser = {
          ...currentUser,
          ...(body.notifyOptIn !== undefined ? { notifyOptIn: body.notifyOptIn } : {}),
          ...(body.nickname !== undefined ? { nickname: body.nickname } : {}),
          ...(body.languageCode !== undefined ? { languageCode: body.languageCode } : {}),
        };
        return jsonResponse({ user: currentUser });
      }
      if (call.url === '/api/auth/logout' && call.method === 'POST') return noContentResponse();
      return undefined;
    });

    render(<App />);

    expect(await screen.findByText('个人设置')).toBeInTheDocument();
    const notifySwitch = screen.getByRole('switch');
    expect(notifySwitch).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(notifySwitch);
    await waitFor(() => expect(notifySwitch).toHaveAttribute('aria-checked', 'false'));
    expect(lastCallTo(calls, '/api/me/settings', 'PATCH')?.body).toEqual({ notifyOptIn: false });
    expect(lastCallTo(calls, '/api/me/settings', 'PATCH')?.headers.authorization).toBe('Bearer test-token');

    const nicknameInput = screen.getByLabelText('昵称');
    fireEvent.change(nicknameInput, { target: { value: '小明' } });
    fireEvent.click(screen.getByRole('button', { name: '保存昵称' }));
    await waitFor(() => expect(lastCallTo(calls, '/api/me/settings', 'PATCH')?.body).toEqual({ nickname: '小明' }));
    expect((await screen.findAllByText('设置已保存')).length).toBeGreaterThan(0);

    // 页面包含版本、阶段、平台 USER ID
    expect(screen.getByText('v1.1.0')).toBeInTheDocument();
    expect(screen.getByText('M5 / V1.1')).toBeInTheDocument();
    expect(document.body.textContent).toContain(USER_ID);

    // 退出登录需确认
    fireEvent.click(screen.getByRole('button', { name: '退出登录' }));
    expect(await screen.findByText('确认退出登录？')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '退出' }));

    expect(await screen.findByText('你已退出登录')).toBeInTheDocument();
    expect(sessionStorage.getItem(USER_TOKEN_KEY)).toBeNull();
    const logoutCall = lastCallTo(calls, '/api/auth/logout', 'POST');
    expect(logoutCall?.headers.authorization).toBe('Bearer test-token');
    // 退出后不自动重新登录
    expect(calls.filter((c) => c.url === '/api/auth/telegram')).toHaveLength(0);
    expect(calls.filter((c) => c.url === '/api/auth/dev')).toHaveLength(1);
  });

  it('切换语言调用 PATCH { languageCode }，界面文案切换为英文', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    window.history.pushState({}, '', '/me');
    let currentUser = makeUser();
    const calls = installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse({ user: currentUser, invite: makeInvite() });
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url === '/api/me/settings' && call.method === 'PATCH') {
        const body = call.body as { languageCode?: 'zh' | 'en' };
        currentUser = { ...currentUser, ...(body.languageCode ? { languageCode: body.languageCode } : {}) };
        return jsonResponse({ user: currentUser });
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByText('个人设置')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(await screen.findByText('Settings')).toBeInTheDocument();
    expect(lastCallTo(calls, '/api/me/settings', 'PATCH')?.body).toEqual({ languageCode: 'en' });
    expect(screen.getByRole('navigation', { name: 'Home' })).toBeInTheDocument();
    expect(i18n.language).toBe('en');
  });

  it('语言包加载失败时不保存偏好、界面与选中态保持一致，再次点击可重试', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    window.history.pushState({}, '', '/me');
    let currentUser = makeUser();
    const calls = installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse({ user: currentUser, invite: makeInvite() });
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url === '/api/me/settings' && call.method === 'PATCH') {
        currentUser = { ...currentUser, languageCode: 'en' };
        return jsonResponse({ user: currentUser });
      }
      return undefined;
    });
    i18n.removeResourceBundle('en', 'translation');
    const loader = vi.spyOn(localeLoaders, 'en').mockRejectedValueOnce(new Error('chunk 404'));

    render(<App />);
    expect(await screen.findByText('个人设置')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(await screen.findByText('网络连接失败，请检查网络后重试')).toBeInTheDocument();
    expect(lastCallTo(calls, '/api/me/settings', 'PATCH')).toBeUndefined();
    expect(screen.getByRole('button', { name: '中文' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'false');
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(i18n.language).toBe('zh');

    await waitFor(() => expect(screen.getByRole('button', { name: 'English' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'English' }));

    expect(await screen.findByText('Settings')).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(2);
    expect(lastCallTo(calls, '/api/me/settings', 'PATCH')?.body).toEqual({ languageCode: 'en' });
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.lang).toBe('en');
  });

  describe('已存偏好 en、语言包加载失败回退中文（T1）', () => {
    afterEach(() => {
      // i18n 是全用例共享实例：还原本组删掉的 en 语言包。
      i18n.addResourceBundle('en', 'translation', en);
    });

    async function renderFallbackMePage() {
      sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
      window.history.pushState({}, '', '/me');
      let currentUser = makeUser({ languageCode: 'en' });
      const calls = installFetch((call) => {
        if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
        if (call.url === '/api/me') return jsonResponse({ user: currentUser, invite: makeInvite() });
        if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
        if (call.url === '/api/me/settings' && call.method === 'PATCH') {
          const body = call.body as { languageCode: 'zh' | 'en' };
          currentUser = { ...currentUser, languageCode: body.languageCode };
          return jsonResponse({ user: currentUser });
        }
        return undefined;
      });
      i18n.removeResourceBundle('en', 'translation');
      const loader = vi.spyOn(localeLoaders, 'en').mockRejectedValueOnce(new Error('chunk 404'));

      render(<App />);
      expect(await screen.findByText('个人设置')).toBeInTheDocument();
      await waitFor(() => expect(loader).toHaveBeenCalledTimes(1));
      // 等这次失败的请求收尾，之后的点击才是一次新的加载。
      await new Promise((resolve) => setTimeout(resolve, 0));

      const zhButton = screen.getByRole('button', { name: '中文' });
      const enButton = screen.getByRole('button', { name: 'English' });
      expect(zhButton).toHaveAttribute('aria-pressed', 'true');
      expect(enButton).toHaveAttribute('aria-pressed', 'false');
      expect(document.documentElement.lang).toBe('zh-CN');
      expect(i18n.language).toBe('zh');
      return { calls, loader, zhButton, enButton };
    }

    it('回退状态下选中态是中文，点「中文」把偏好存为 zh', async () => {
      const { calls, loader, zhButton, enButton } = await renderFallbackMePage();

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

      expect(await screen.findByText('Settings')).toBeInTheDocument();
      expect(loader).toHaveBeenCalledTimes(2);
      expect(lastCallTo(calls, '/api/me/settings', 'PATCH')?.body).toEqual({ languageCode: 'en' });
      expect(enButton).toHaveAttribute('aria-pressed', 'true');
      expect(zhButton).toHaveAttribute('aria-pressed', 'false');
      expect(document.documentElement.lang).toBe('en');
    });
  });

  it('未绑定邀请人时可输入邀请码绑定，成功后刷新邀请关系', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    window.history.pushState({}, '', '/me');
    let currentUser = makeUser({ invitedBy: null });
    const calls = installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse({ user: currentUser, invite: makeInvite() });
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url === '/api/invite/bind' && call.method === 'POST') {
        currentUser = {
          ...currentUser,
          invitedBy: '22222222-2222-4222-8222-222222222222',
          inviteBoundAt: '2026-12-29T03:00:00.000Z',
        };
        return jsonResponse({ binding: { status: 'bound', inviterUserId: currentUser.invitedBy }, user: currentUser });
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByText('尚未绑定邀请人')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('输入邀请码绑定邀请人'), { target: { value: 'h7k2m9q4' } });
    fireEvent.click(screen.getByRole('button', { name: '绑定' }));

    await waitFor(() => expect(lastCallTo(calls, '/api/invite/bind', 'POST')?.body).toEqual({
      code: 'H7K2M9Q4',
      channel: 'direct',
    }));
    expect(await screen.findByText('已绑定邀请人')).toBeInTheDocument();
    expect(screen.queryByText('尚未绑定邀请人')).not.toBeInTheDocument();
  });
});

describe('占位页与未知路由（F07）', () => {
  it('旧 games 占位入口跳转真实大厅', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    window.history.pushState({}, '', '/coming-soon/games');
    installFetch(call => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse(makeMe());
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url === '/api/games') return jsonResponse({items:[]});
      return undefined;
    });
    render(<App />);
    expect(await screen.findByRole('heading', {name:'游戏大厅'})).toBeInTheDocument();
    expect(window.location.pathname).toBe('/games');
    expect(screen.getByText(/免费娱乐挑战/)).toBeInTheDocument();
  });

  it.each([
    ['/coming-soon/points', '积分中心', '/points'],
    ['/coming-soon/tasks', '任务中心', '/tasks'],
  ])('%s 重定向真实 M3 页面并请求真实接口', async (path, title, target) => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    window.history.pushState({}, '', path);
    const calls = installFetch((call) => {
      if (call.url === '/api/me') return jsonResponse(makeMe());
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      if (call.url === '/api/points/me') return jsonResponse({hp:0,xp:0,level:1,nextLevelXp:100,progressPercent:0,todayEarned:{hp:0,xp:0}});
      if (call.url === '/api/tasks') return jsonResponse({items:[],periodKey:'2026-12-29',timezone:'Asia/Phnom_Penh'});
      if (call.url.startsWith('/api/points/history')) return jsonResponse({items:[],total:0,page:1,pageSize:20});
      return undefined;
    });
    render(<App />);
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
    expect(window.location.pathname).toBe(target);
    expect(await screen.findByText('0 HP')).toBeInTheDocument();
    expect(calls.some(c=>c.url==='/api/points/me')).toBe(true);
  });

  it('未知路由显示 404 页', async () => {
    sessionStorage.setItem(USER_TOKEN_KEY, 'test-token');
    window.history.pushState({}, '', '/no-such-page');
    installFetch((call) => {
      if (call.url === '/api/auth/dev') return errorResponse(404, 'NOT_FOUND');
      if (call.url === '/api/me') return jsonResponse(makeMe());
      if (call.url.startsWith('/api/notifications')) return jsonResponse(EMPTY_NOTIFICATIONS);
      return undefined;
    });

    render(<App />);

    expect(await screen.findByText('页面不存在')).toBeInTheDocument();
  });
});
