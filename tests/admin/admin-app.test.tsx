// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  AdminAuditLogItem,
  AdminDashboardResponse,
  AdminInviteChannelsResponse,
  AdminLoginResponse,
  AdminRole,
  AdminUserDetail,
  AdminUserListItem,
} from '@hash-play/shared-types';
import App from '@admin/App';
import { ADMIN_INFO_KEY, ADMIN_TOKEN_KEY } from '@admin/lib/storage';
import { USER_TOKEN_KEY } from '@web/lib/storage';
import { errorResponse, installFetch, jsonResponse, lastCallTo, noContentResponse } from '../frontend-helpers';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_UUID = '22222222-2222-4222-8222-222222222222';
const INVITER_UUID = '33333333-3333-4333-8333-333333333333';
const MASKED_TG = '30****02';
const FULL_TG = '300002';

function seedAdmin(role: AdminRole = 'super_admin') {
  sessionStorage.setItem(ADMIN_TOKEN_KEY, 'admin-token');
  sessionStorage.setItem(ADMIN_INFO_KEY, JSON.stringify({ id: ADMIN_ID, username: 'admin', role }));
}

function makeDetail(overrides: Partial<AdminUserDetail> = {}): AdminUserDetail {
  return {
    id: USER_UUID,
    displayName: 'Bob',
    username: 'bob',
    telegramIdMasked: MASKED_TG,
    status: 'active',
    inviteCode: 'H7K2M9Q4',
    invitedBy: INVITER_UUID,
    invitedCount: 2,
    createdAt: '2026-12-29T01:00:00.000Z',
    lastSeenAt: '2026-12-29T02:00:00.000Z',
    languageCode: 'zh',
    nickname: '小波',
    notifyOptIn: true,
    inviteBoundAt: '2026-12-29T01:05:00.000Z',
    invitedByDisplayName: 'Alice',
    channel: 'telegram',
    level: 1,
    tags: [],
    notes: [],
    ...overrides,
  };
}

function toListItem(detail: AdminUserDetail): AdminUserListItem {
  return {
    id: detail.id,
    displayName: detail.displayName,
    username: detail.username,
    telegramIdMasked: detail.telegramIdMasked,
    status: detail.status,
    inviteCode: detail.inviteCode,
    invitedBy: detail.invitedBy,
    invitedCount: detail.invitedCount,
    createdAt: detail.createdAt,
    lastSeenAt: detail.lastSeenAt,
    level: detail.level,
    tags: detail.tags,
  };
}

function makeListItem(index: number, overrides: Partial<AdminUserListItem> = {}): AdminUserListItem {
  const n = String(index).padStart(2, '0');
  return {
    id: `00000000-0000-4000-8000-0000000000${n}`,
    displayName: `User ${n}`,
    username: `user_${n}`,
    telegramIdMasked: `30****${n}`,
    status: 'active',
    inviteCode: `CODE${n}234`,
    invitedBy: null,
    invitedCount: 0,
    createdAt: '2026-12-29T01:00:00.000Z',
    lastSeenAt: '2026-12-29T02:00:00.000Z',
    level: 1,
    tags: [],
    ...overrides,
  };
}

const DASHBOARD: AdminDashboardResponse = {
  totalUsers: 12,
  activeUsers: 10,
  bannedUsers: 2,
  boundInvites: 5,
  todayNewUsers: 3,
  todayBindings: 1,
  inviteConversionRate: 41.67,
  channels: [
    { channel: 'telegram', bindings: 3 },
    { channel: 'share_link', bindings: 2 },
    { channel: 'direct', bindings: 0 },
    { channel: 'unknown', bindings: 0 },
  ],
  generatedAt: '2026-12-29T02:00:00.000Z',
};

const CHANNELS: AdminInviteChannelsResponse = {
  items: [
    { channel: 'telegram', bindings: 3, last7Days: 2, share: 60 },
    { channel: 'share_link', bindings: 2, last7Days: 1, share: 40 },
    { channel: 'direct', bindings: 0, last7Days: 0, share: 0 },
    { channel: 'unknown', bindings: 0, last7Days: 0, share: 0 },
  ],
  total: 5,
};

const AUDIT_ITEM: AdminAuditLogItem = {
  id: 'log-1',
  actorType: 'admin',
  actorId: ADMIN_ID,
  actorLabel: 'admin',
  action: 'admin.user.status_changed',
  targetType: 'user',
  targetId: USER_UUID,
  meta: { from: 'active', to: 'banned', reason: 'spam' },
  ip: '127.0.0.1',
  createdAt: '2026-12-29T02:10:00.000Z',
};

beforeEach(() => {
  cleanup();
  sessionStorage.clear();
  window.history.pushState({}, '', '/admin/');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('管理后台登录与会话', () => {
  it('未登录访问受保护页面 → 跳转 /admin/login；登录后回到原页面，使用独立 sessionStorage key', async () => {
    window.history.pushState({}, '', '/admin/users');
    const loginResp: AdminLoginResponse = {
      token: 'adm-token',
      expiresAt: '2026-12-29T10:00:00.000Z',
      admin: { id: ADMIN_ID, username: 'admin', role: 'super_admin' },
    };
    const calls = installFetch((call) => {
      if (call.url === '/api/admin/login' && call.method === 'POST') return jsonResponse(loginResp);
      if (call.url.startsWith('/api/admin/users?')) {
        return jsonResponse({
          items: [
            toListItem(makeDetail()),
            toListItem(
              makeDetail({
                id: 'other-id',
                displayName: 'Banned User',
                username: 'banned_user',
                status: 'banned',
                telegramIdMasked: '40****09',
              }),
            ),
          ],
          page: 1,
          pageSize: 20,
          total: 2,
        });
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByRole('heading', { name: '管理员登录' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/admin/login');
    expect(calls).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('管理员账号'), { target: { value: 'admin' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'secret-pass' } });
    fireEvent.click(screen.getByRole('button', { name: '登录' }));

    const table = await screen.findByTestId('users-table');
    expect(window.location.pathname).toBe('/admin/users');
    expect(await within(table).findByText('Bob')).toBeInTheDocument();
    expect(within(table).getByText('@bob')).toBeInTheDocument();
    expect(within(table).getByText(MASKED_TG)).toBeInTheDocument();
    expect(within(table).getByText('Banned User')).toBeInTheDocument();
    expect(within(table).getAllByText('已封禁').length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain(FULL_TG);

    // 管理端 token 独立存储，不写用户 token key
    expect(sessionStorage.getItem(ADMIN_TOKEN_KEY)).toBe('adm-token');
    expect(JSON.parse(sessionStorage.getItem(ADMIN_INFO_KEY) ?? '{}')).toMatchObject({
      username: 'admin',
      role: 'super_admin',
    });
    expect(sessionStorage.getItem(USER_TOKEN_KEY)).toBeNull();

    const loginCall = calls.find((c) => c.url === '/api/admin/login');
    expect(loginCall?.body).toEqual({ username: 'admin', password: 'secret-pass' });
    expect(loginCall?.headers.authorization).toBeUndefined();

    const usersCall = calls.find((c) => c.url.startsWith('/api/admin/users?'));
    expect(usersCall?.headers.authorization).toBe('Bearer adm-token');
    expect(usersCall?.url).toBe('/api/admin/users?page=1&pageSize=20');
    expect(calls.every((c) => !c.url.includes('adm-token'))).toBe(true);
  });

  it('空表单不发起登录请求', async () => {
    window.history.pushState({}, '', '/admin/login');
    const calls = installFetch(() => undefined);
    render(<App />);
    expect(await screen.findByRole('heading', { name: '管理员登录' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '登录' }));
    expect(await screen.findByText('请输入管理员账号和密码')).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it.each([
    [401, 'ADMIN_INVALID_CREDENTIALS', '管理员账号或密码错误'],
    [403, 'ADMIN_ACCOUNT_DISABLED', '管理员账号已停用'],
    [429, 'RATE_LIMITED', '操作过于频繁，请稍后再试'],
  ])('登录失败（%s %s）展示中文错误文案且不保存会话', async (status, code, text) => {
    window.history.pushState({}, '', '/admin/login');
    installFetch((call) => {
      if (call.url === '/api/admin/login') return errorResponse(status, code);
      return undefined;
    });

    render(<App />);
    expect(await screen.findByRole('heading', { name: '管理员登录' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('管理员账号'), { target: { value: 'admin' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: '登录' }));

    expect(await screen.findByTestId('login-error')).toHaveTextContent(text);
    expect(sessionStorage.getItem(ADMIN_TOKEN_KEY)).toBeNull();
    expect(sessionStorage.getItem(ADMIN_INFO_KEY)).toBeNull();
    expect(window.location.pathname).toBe('/admin/login');
  });

  it('已管理会话收到 401 → 清除管理会话并跳转登录页，不影响用户 token key', async () => {
    seedAdmin('super_admin');
    sessionStorage.setItem(USER_TOKEN_KEY, 'user-token-untouched');
    window.history.pushState({}, '', '/admin/');
    installFetch((call) => {
      if (call.url.startsWith('/api/admin/dashboard') || call.url.startsWith('/api/admin/users')) {
        expect(call.headers.authorization).toBe('Bearer admin-token');
        return errorResponse(401, 'UNAUTHORIZED');
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByRole('heading', { name: '管理员登录' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/admin/login');
    expect(sessionStorage.getItem(ADMIN_TOKEN_KEY)).toBeNull();
    expect(sessionStorage.getItem(ADMIN_INFO_KEY)).toBeNull();
    // 管理后台退出/失效只清理管理会话，不触碰用户 token
    expect(sessionStorage.getItem(USER_TOKEN_KEY)).toBe('user-token-untouched');
  });

  it('退出登录调用 POST /api/admin/logout 并清理会话', async () => {
    seedAdmin('super_admin');
    const calls = installFetch((call) => {
      if (call.url === '/api/admin/dashboard') return jsonResponse(DASHBOARD);
      if (call.url.startsWith('/api/admin/users?')) {
        return jsonResponse({ items: [], page: 1, pageSize: 5, total: 0 });
      }
      if (call.url === '/api/admin/logout' && call.method === 'POST') return noContentResponse();
      return undefined;
    });

    render(<App />);
    expect(await screen.findByTestId('dashboard-metrics')).toBeInTheDocument();
    const logoutButtons = screen.getAllByRole('button', { name: '退出登录' });
    fireEvent.click(logoutButtons[0]!);

    expect(await screen.findByRole('heading', { name: '管理员登录' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/admin/login');
    expect(sessionStorage.getItem(ADMIN_TOKEN_KEY)).toBeNull();
    expect(sessionStorage.getItem(ADMIN_INFO_KEY)).toBeNull();
    const logoutCall = lastCallTo(calls, '/api/admin/logout', 'POST');
    expect(logoutCall?.headers.authorization).toBe('Bearer admin-token');
  });
});

describe('仪表盘（F08）', () => {
  it('展示真实指标卡片、转化率、渠道分布与最新用户', async () => {
    seedAdmin('super_admin');
    const calls = installFetch((call) => {
      if (call.url === '/api/admin/dashboard') return jsonResponse(DASHBOARD);
      if (call.url === '/api/admin/users?page=1&pageSize=5') {
        return jsonResponse({
          items: [makeListItem(1, { displayName: 'Alice', username: 'alice', telegramIdMasked: '50****01' })],
          page: 1,
          pageSize: 5,
          total: 12,
        });
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByTestId('dashboard-metrics')).toBeInTheDocument();
    expect(screen.getByTestId('metric-totalUsers').textContent).toContain('12');
    expect(screen.getByTestId('metric-activeUsers').textContent).toContain('10');
    expect(screen.getByTestId('metric-bannedUsers').textContent).toContain('2');
    expect(screen.getByTestId('metric-boundInvites').textContent).toContain('5');
    expect(screen.getByTestId('metric-inviteConversionRate').textContent).toContain('41.67%');
    expect(screen.getByTestId('metric-todayNewUsers').textContent).toContain('3');
    expect(screen.getByTestId('metric-todayBindings').textContent).toContain('1');

    // 渠道分布与最新用户
    const content = document.body.textContent ?? '';
    expect(content).toContain('Telegram 直接打开');
    expect(content).toContain('分享链接');
    expect(content).toContain('Alice');
    expect(within(screen.getByTestId('dashboard-metrics')).getByText('总用户数')).toBeInTheDocument();

    expect(lastCallTo(calls, '/api/admin/dashboard')?.headers.authorization).toBe('Bearer admin-token');
    expect(calls.some((c) => c.url === '/api/admin/users?page=1&pageSize=5')).toBe(true);
  });

  it('无绑定数据时渠道分布显示空提示，不虚构数据', async () => {
    seedAdmin('viewer');
    installFetch((call) => {
      if (call.url === '/api/admin/dashboard') {
        return jsonResponse({
          ...DASHBOARD,
          totalUsers: 0,
          activeUsers: 0,
          bannedUsers: 0,
          boundInvites: 0,
          todayNewUsers: 0,
          todayBindings: 0,
          inviteConversionRate: 0,
          channels: [],
        });
      }
      if (call.url.startsWith('/api/admin/users?')) {
        return jsonResponse({ items: [], page: 1, pageSize: 5, total: 0 });
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByText('暂无渠道绑定数据')).toBeInTheDocument();
    expect(screen.getByTestId('metric-totalUsers').textContent).toContain('0');
    expect(screen.getByTestId('metric-inviteConversionRate').textContent).toContain('0%');
    expect(screen.getByTestId('readonly-badge')).toBeInTheDocument();
  });

  it('读取接口返回 403 ADMIN_FORBIDDEN 时显示无权限状态而非崩溃', async () => {
    seedAdmin('operator');
    installFetch((call) => {
      if (call.url.startsWith('/api/admin/')) return errorResponse(403, 'ADMIN_FORBIDDEN');
      return undefined;
    });

    render(<App />);

    expect(await screen.findByText('无权限访问')).toBeInTheDocument();
    expect(screen.getAllByText('权限不足：当前角色无法执行此操作').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /重试/ })).not.toBeInTheDocument();
  });
});

describe('用户列表：搜索 / 筛选 / 分页', () => {
  it('支持翻页、搜索与状态筛选，并保持 URL 查询参数与接口参数一致', async () => {
    seedAdmin('super_admin');
    window.history.pushState({}, '', '/admin/users');
    const all = Array.from({ length: 25 }, (_, index) => makeListItem(index + 1));
    const calls = installFetch((call) => {
      if (!call.url.startsWith('/api/admin/users')) return undefined;
      const params = new URL(call.url, 'http://localhost').searchParams;
      const page = Number(params.get('page') ?? '1');
      const search = params.get('search');
      const status = params.get('status');
      if (search === 'bob') {
        return jsonResponse({
          items: [makeListItem(99, { displayName: 'Bob Searched', username: 'bob', status: 'banned', telegramIdMasked: '60****99' })],
          page: 1,
          pageSize: 20,
          total: 1,
        });
      }
      const source = status === 'banned' ? all.filter((u) => u.status === 'banned') : all;
      return jsonResponse({
        items: source.slice((page - 1) * 20, page * 20),
        page,
        pageSize: 20,
        total: source.length,
      });
    });

    render(<App />);

    const table = await screen.findByTestId('users-table');
    expect(within(table).getByText('User 01')).toBeInTheDocument();
    expect(within(table).getByText('User 20')).toBeInTheDocument();
    expect(within(table).queryByText('User 21')).not.toBeInTheDocument();
    expect(within(table).getAllByRole('row')).toHaveLength(21); // 表头 + 20 行
    expect(screen.getByText('第 1 / 2 页')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(FULL_TG);

    // 翻页
    fireEvent.click(screen.getByRole('button', { name: /下一页/ }));
    expect(await within(table).findByText('User 21')).toBeInTheDocument();
    expect(screen.getByText('第 2 / 2 页')).toBeInTheDocument();
    expect(window.location.search).toContain('page=2');
    expect(calls.some((c) => c.url === '/api/admin/users?page=2&pageSize=20')).toBe(true);

    // 搜索：重置回第 1 页
    const searchInput = screen.getByTestId('user-search-input');
    fireEvent.change(searchInput, { target: { value: 'bob' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    expect(await within(table).findByText('Bob Searched')).toBeInTheDocument();
    expect(screen.getByText('第 1 / 1 页')).toBeInTheDocument();
    expect(window.location.search).toContain('q=bob');
    expect(window.location.search).not.toContain('page=2');
    expect(calls.some((c) => c.url.includes('page=1') && c.url.includes('search=bob'))).toBe(true);

    // 状态筛选：保留搜索词，重置页码
    fireEvent.change(screen.getByTestId('user-status-filter'), { target: { value: 'banned' } });
    await waitFor(() =>
      expect(calls.some((c) => c.url.includes('search=bob') && c.url.includes('status=banned') && c.url.includes('page=1'))).toBe(true),
    );
    expect(window.location.search).toContain('status=banned');
    expect(within(table).getByText('Bob Searched')).toBeInTheDocument();

    // 清除筛选恢复完整列表
    fireEvent.click(screen.getByRole('button', { name: /清除筛选/ }));
    expect(await within(table).findByText('User 01')).toBeInTheDocument();
    expect(window.location.search).toBe('');
    expect(calls.every((c) => c.headers.authorization === 'Bearer admin-token')).toBe(true);
  });

  it('没有用户时展示空状态', async () => {
    seedAdmin('viewer');
    window.history.pushState({}, '', '/admin/users');
    installFetch((call) => {
      if (call.url.startsWith('/api/admin/users?')) {
        return jsonResponse({ items: [], page: 1, pageSize: 20, total: 0 });
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByText('暂无注册用户')).toBeInTheDocument();
    expect(screen.getByText('第 1 / 1 页')).toBeInTheDocument();
  });
});

describe('用户详情与封禁/解封（RBAC + 审计）', () => {
  it('viewer 只读：显示只读标识，封禁按钮禁用且不弹确认框、不发 PATCH', async () => {
    seedAdmin('viewer');
    window.history.pushState({}, '', `/admin/users/${USER_UUID}`);
    const calls = installFetch((call) => {
      if (call.url === `/api/admin/users/${USER_UUID}` && call.method === 'GET') {
        return jsonResponse({ user: makeDetail() });
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByTestId('masked-telegram-id')).toHaveTextContent(MASKED_TG);
    expect(screen.getByTestId('readonly-badge')).toBeInTheDocument();
    expect(screen.getByTestId('readonly-notice')).toHaveTextContent('只读角色（viewer）');
    const banButton = screen.getByTestId('ban-button');
    expect(banButton).toBeDisabled();
    expect(screen.queryByTestId('unban-button')).not.toBeInTheDocument();

    fireEvent.click(banButton);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    expect(calls.every((c) => !c.url.includes('token') && c.headers.authorization === 'Bearer admin-token')).toBe(true);

    // 仅展示脱敏 Telegram ID
    expect(document.body.textContent).not.toContain(FULL_TG);
    expect(screen.getByText('Telegram 直接打开')).toBeInTheDocument();
    const inviterLink = screen.getByRole('link', { name: 'Alice' });
    expect(inviterLink.getAttribute('href')).toBe(`/admin/users/${INVITER_UUID}`);
    expect(screen.getByText('已开启')).toBeInTheDocument();
  });

  it('operator 封禁（带原因）→ 解封（不带原因），PATCH 契约正确并即时更新界面', async () => {
    seedAdmin('operator');
    window.history.pushState({}, '', `/admin/users/${USER_UUID}`);
    let current = makeDetail();
    const calls = installFetch((call) => {
      if (call.url === `/api/admin/users/${USER_UUID}` && call.method === 'GET') {
        return jsonResponse({ user: current });
      }
      if (call.url === `/api/admin/users/${USER_UUID}/status` && call.method === 'PATCH') {
        const body = call.body as { status: 'active' | 'banned'; reason?: string };
        current = { ...current, status: body.status };
        return jsonResponse({ user: toListItem(current) });
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByTestId('masked-telegram-id')).toHaveTextContent(MASKED_TG);
    expect(screen.getByTestId('user-status-badge')).toHaveTextContent('正常');
    expect(screen.queryByTestId('readonly-notice')).not.toBeInTheDocument();

    // 封禁
    fireEvent.click(screen.getByTestId('ban-button'));
    expect(await screen.findByText('确认封禁该用户？')).toBeInTheDocument();
    expect(screen.getByText(/立即失效/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('封禁原因（可选）'), { target: { value: '  spam  ' } });
    fireEvent.click(screen.getByRole('button', { name: '确认封禁' }));

    await waitFor(() => expect(screen.getByTestId('user-status-badge')).toHaveTextContent('已封禁'));
    const banCall = lastCallTo(calls, `/api/admin/users/${USER_UUID}/status`, 'PATCH');
    expect(banCall?.body).toEqual({ status: 'banned', reason: 'spam' });
    expect(banCall?.headers.authorization).toBe('Bearer admin-token');
    expect(screen.getByTestId('unban-button')).toBeInTheDocument();
    expect(screen.queryByTestId('ban-button')).not.toBeInTheDocument();

    // 解封
    fireEvent.click(screen.getByTestId('unban-button'));
    expect(await screen.findByText('确认解除封禁？')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '确认解封' }));

    await waitFor(() => expect(screen.getByTestId('user-status-badge')).toHaveTextContent('正常'));
    const statusCalls = calls.filter((c) => c.url.endsWith('/status'));
    expect(statusCalls).toHaveLength(2);
    expect(statusCalls[1]?.body).toEqual({ status: 'active' });
    expect(screen.getByTestId('ban-button')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // 详情字段在合并列表项后仍然保留
    expect(screen.getByText('Telegram 直接打开')).toBeInTheDocument();
  });

  it('封禁接口返回 403 ADMIN_FORBIDDEN 时在确认框内提示权限不足，不改变用户状态', async () => {
    seedAdmin('operator');
    window.history.pushState({}, '', `/admin/users/${USER_UUID}`);
    installFetch((call) => {
      if (call.url === `/api/admin/users/${USER_UUID}` && call.method === 'GET') {
        return jsonResponse({ user: makeDetail() });
      }
      if (call.url === `/api/admin/users/${USER_UUID}/status` && call.method === 'PATCH') {
        return errorResponse(403, 'ADMIN_FORBIDDEN');
      }
      return undefined;
    });

    render(<App />);

    expect(await screen.findByTestId('ban-button')).toBeEnabled();
    fireEvent.click(screen.getByTestId('ban-button'));
    expect(await screen.findByText('确认封禁该用户？')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '确认封禁' }));

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('权限不足：当前角色无法执行此操作');
    expect(screen.getByTestId('user-status-badge')).toHaveTextContent('正常');
    expect(screen.getByTestId('ban-button')).toBeInTheDocument();
  });

  it('不存在的用户（404 USER_NOT_FOUND）展示未找到状态', async () => {
    seedAdmin('super_admin');
    window.history.pushState({}, '', `/admin/users/${USER_UUID}`);
    installFetch((call) => {
      if (call.url === `/api/admin/users/${USER_UUID}`) return errorResponse(404, 'USER_NOT_FOUND');
      return undefined;
    });

    render(<App />);

    expect((await screen.findAllByText('未找到该用户')).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /返回用户列表/ }).getAttribute('href')).toBe('/admin/users');
  });
});

describe('邀请渠道与审计日志', () => {
  it('邀请渠道页展示四种渠道的真实绑定数、近 7 天与占比', async () => {
    seedAdmin('viewer');
    window.history.pushState({}, '', '/admin/channels');
    const calls = installFetch((call) => {
      if (call.url === '/api/admin/invite-channels') return jsonResponse(CHANNELS);
      return undefined;
    });

    render(<App />);

    const table = await screen.findByTestId('channels-table');
    expect(within(table).getByTestId('channel-row-telegram').textContent).toContain('60%');
    expect(within(table).getByTestId('channel-row-share_link').textContent).toContain('40%');
    expect(within(table).getByTestId('channel-row-direct').textContent).toContain('0%');
    expect(within(table).getByTestId('channel-row-unknown').textContent).toContain('未知来源');
    expect(document.body.textContent).toContain('近 7 天新增绑定');
    expect(calls[0]?.headers.authorization).toBe('Bearer admin-token');
  });

  it('审计日志只读：展示操作人/动作/目标/meta/IP，支持 action 与 actorType 筛选且只发 GET', async () => {
    seedAdmin('super_admin');
    window.history.pushState({}, '', '/admin/audit-logs');
    const calls = installFetch((call) => {
      if (call.url.startsWith('/api/admin/audit-logs')) {
        const params = new URL(call.url, 'http://localhost').searchParams;
        const items = params.get('action') === 'invite.bound' ? [] : [AUDIT_ITEM];
        return jsonResponse({ items, page: 1, pageSize: 20, total: items.length });
      }
      return undefined;
    });

    render(<App />);

    const table = await screen.findByTestId('audit-table');
    expect(await within(table).findByText('修改用户状态')).toBeInTheDocument();
    expect(within(table).getByText('admin.user.status_changed')).toBeInTheDocument();
    expect(within(table).getByText('admin')).toBeInTheDocument();
    expect(within(table).getByText('user')).toBeInTheDocument();
    expect(table.textContent).toContain('"reason": "spam"');
    expect(within(table).getByText('127.0.0.1')).toBeInTheDocument();
    expect(screen.getByText('只读')).toBeInTheDocument();

    // 只读页面不提供任何修改/删除控件
    expect(screen.queryByRole('button', { name: /编辑|删除|保存|新增/ })).not.toBeInTheDocument();
    const formControls = document.querySelectorAll('form');
    expect(formControls).toHaveLength(0);

    // 按操作类型筛选
    fireEvent.change(screen.getByTestId('audit-action-filter'), { target: { value: 'invite.bound' } });
    expect(await screen.findByText('没有符合筛选条件的审计日志')).toBeInTheDocument();
    expect(window.location.search).toContain('action=invite.bound');
    expect(calls.some((c) => c.url.includes('action=invite.bound') && c.url.includes('page=1'))).toBe(true);

    // 按操作人类型筛选；空结果时仍保留筛选条件
    fireEvent.change(screen.getByTestId('audit-actor-filter'), { target: { value: 'admin' } });
    await waitFor(() =>
      expect(calls.some((c) => c.url.includes('action=invite.bound') && c.url.includes('actorType=admin'))).toBe(true),
    );
    expect(window.location.search).toContain('actorType=admin');

    // 清除筛选恢复列表（工具栏与空状态各有一个清除按钮，点第一个）
    fireEvent.click(screen.getAllByRole('button', { name: /清除筛选/ })[0]!);
    expect(await within(table).findByText('修改用户状态')).toBeInTheDocument();
    expect(window.location.search).toBe('');

    expect(calls.every((c) => c.method === 'GET')).toBe(true);
    expect(calls.every((c) => c.headers.authorization === 'Bearer admin-token')).toBe(true);
  });
});
