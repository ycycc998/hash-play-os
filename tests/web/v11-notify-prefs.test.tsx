// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  InviteOverview,
  NotificationPrefsResponse,
  UserPublic,
} from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { MePage } from '@web/pages/MePage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';

const m = vi.hoisted(() => ({
  request: vi.fn(),
  flags: [] as string[],
  auth: {} as Record<string, unknown>,
}));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ ...m.auth, request: m.request }),
}));

const ALL_KEYS = [
  'v11.notify_prefs',
  'v11.collection',
  'v11.seasons',
  'v11.leaderboard',
  'v04.cosmetics',
  'v04.achievements',
  'v04.rewards',
  'v05.campaigns',
  'v05.feedback',
  'v10.games.puzzle',
  'v10.support',
] as const;

function flagsResponse(keys: string[]) {
  return { items: ALL_KEYS.map((key) => ({ key, enabled: keys.includes(key) })) };
}

const USER: UserPublic = {
  id: 'me-user',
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

function mount(path = '/me') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/me" element={<MePage />} />
          </Routes>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

function prefCalls(method?: string) {
  return m.request.mock.calls.filter((call) => {
    if (call[0] !== '/api/me/notification-prefs') return false;
    if (!method) return true;
    return ((call[1] as { method?: string } | undefined)?.method ?? 'GET') === method;
  });
}

let prefsResponse: NotificationPrefsResponse;
let patchImpl: (body: Record<string, boolean>) => Promise<NotificationPrefsResponse>;
let getError: Error | null;
let patchError: Error | null;
let patchGate: { promise: Promise<void>; resolve: () => void } | null;

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  m.flags = ['v11.notify_prefs'];
  prefsResponse = {
    taskEnabled: true,
    socialEnabled: true,
    seasonEnabled: true,
    systemEnabled: true,
  };
  getError = null;
  patchError = null;
  patchGate = null;
  patchImpl = async (body) => {
    prefsResponse = { ...prefsResponse, ...body, systemEnabled: true };
    return { ...prefsResponse };
  };
  m.auth = {
    status: 'authenticated',
    user: USER,
    invite: INVITE,
    inviterPreview: null,
    sessionVersion: 0,
    updateUser: vi.fn(),
    refreshMe: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn(),
  };
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path === '/api/features') return flagsResponse(m.flags);
    if (path === '/api/me/notification-prefs') {
      const method = options?.method ?? 'GET';
      if (method === 'GET') {
        if (getError) throw getError;
        return { ...prefsResponse };
      }
      if (method === 'PATCH') {
        if (patchGate) await patchGate.promise;
        if (patchError) throw patchError;
        return patchImpl(options?.body as Record<string, boolean>);
      }
    }
    if (path === '/api/me/settings' && options?.method === 'PATCH') {
      const body = options.body as { notifyOptIn?: boolean };
      return { user: { ...USER, notifyOptIn: body.notifyOptIn ?? USER.notifyOptIn } };
    }
    throw new Error(`Unexpected request ${path}`);
  });
  delete (window as unknown as { Telegram?: unknown }).Telegram;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as unknown as { Telegram?: unknown }).Telegram;
});

describe('V1.1 M5-F06「我的 → 通知设置」分类开关（v11.notify_prefs）', () => {
  it('flag 关闭：不渲染分类开关且零请求，既有总开关仍可用', async () => {
    m.flags = [];
    mount('/me');
    await screen.findByText('个人设置');
    expect(screen.queryByTestId('notify-prefs')).not.toBeInTheDocument();
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    expect(prefCalls()).toHaveLength(0);

    const master = screen.getByRole('switch', { name: '好友加入通知' });
    expect(master).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(master);
    await waitFor(() =>
      expect(m.request.mock.calls.filter((call) => call[0] === '/api/me/settings')).toHaveLength(1),
    );
    const settingsPatch = m.request.mock.calls.filter((call) => call[0] === '/api/me/settings');
    expect(settingsPatch[0]![1]?.method).toBe('PATCH');
    expect(settingsPatch[0]![1]?.body).toEqual({ notifyOptIn: false });
    expect(prefCalls()).toHaveLength(0);
  });

  it('flag 开启：读取 GET，渲染 4 个分类开关（系统类置灰不可关并显示说明），保留总开关', async () => {
    mount('/me');
    await screen.findByTestId('notify-prefs');
    expect(prefCalls('GET')).toHaveLength(1);
    expect(screen.getAllByRole('switch')).toHaveLength(5);
    expect(screen.getByTestId('notify-prefs')).toHaveTextContent('通知设置');
    const group = screen.getByRole('group', { name: '通知分类' });
    expect(within(group).getByTestId('notify-pref-row-task')).toHaveTextContent('任务与奖励');
    expect(within(group).getByTestId('notify-pref-row-social')).toHaveTextContent('好友、对战与团队');
    expect(within(group).getByTestId('notify-pref-row-season')).toHaveTextContent('赛季与精选');
    expect(within(group).getByTestId('notify-pref-row-system')).toHaveTextContent('系统、客服与安全');

    const taskSwitch = screen.getByTestId('notify-pref-switch-task');
    const socialSwitch = screen.getByTestId('notify-pref-switch-social');
    const seasonSwitch = screen.getByTestId('notify-pref-switch-season');
    const systemSwitch = screen.getByTestId('notify-pref-switch-system');
    for (const sw of [taskSwitch, socialSwitch, seasonSwitch]) {
      expect(sw).toHaveAttribute('aria-checked', 'true');
      expect(sw).not.toBeDisabled();
    }
    expect(systemSwitch).toHaveAttribute('aria-checked', 'true');
    expect(systemSwitch).toBeDisabled();
    expect(screen.getByTestId('notify-pref-system-locked')).toHaveTextContent('系统类通知固定开启，无法关闭');
    expect(systemSwitch).toHaveAttribute('aria-describedby', 'notify-pref-system-locked');

    // 既有总开关保留
    expect(screen.getByLabelText('好友加入通知')).toBeInTheDocument();
  });

  it('关闭 task：PATCH 只传变化的 taskEnabled，成功 toast 并更新开关', async () => {
    mount('/me');
    const taskSwitch = await screen.findByTestId('notify-pref-switch-task');
    fireEvent.click(taskSwitch);
    await waitFor(() => expect(taskSwitch).toHaveAttribute('aria-checked', 'false'));
    await waitFor(() => expect(screen.getByText('通知偏好已保存')).toBeInTheDocument());
    const patches = prefCalls('PATCH');
    expect(patches).toHaveLength(1);
    expect(patches[0]![1]?.body).toEqual({ taskEnabled: false });
    expect(JSON.stringify(patches[0]![1]?.body)).not.toContain('systemEnabled');
  });

  it('social / season 分别只传对应字段（含从 false 打开为 true）', async () => {
    prefsResponse = {
      taskEnabled: true,
      socialEnabled: false,
      seasonEnabled: false,
      systemEnabled: true,
    };
    mount('/me');
    const socialSwitch = await screen.findByTestId('notify-pref-switch-social');
    const seasonSwitch = screen.getByTestId('notify-pref-switch-season');
    expect(socialSwitch).toHaveAttribute('aria-checked', 'false');
    expect(seasonSwitch).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(socialSwitch);
    await waitFor(() => expect(socialSwitch).toHaveAttribute('aria-checked', 'true'));
    fireEvent.click(seasonSwitch);
    await waitFor(() => expect(seasonSwitch).toHaveAttribute('aria-checked', 'true'));

    const patches = prefCalls('PATCH');
    expect(patches).toHaveLength(2);
    expect(patches[0]![1]?.body).toEqual({ socialEnabled: true });
    expect(patches[1]![1]?.body).toEqual({ seasonEnabled: true });
  });

  it('保存失败（VALIDATION_ERROR）：回滚本地开关并 toast 错误码文案', async () => {
    patchError = new ApiError(400, 'VALIDATION_ERROR');
    mount('/me');
    const taskSwitch = await screen.findByTestId('notify-pref-switch-task');
    expect(taskSwitch).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(taskSwitch);
    await waitFor(() =>
      expect(screen.getByText('提交的内容不符合要求，请检查后重试')).toBeInTheDocument(),
    );
    expect(taskSwitch).toHaveAttribute('aria-checked', 'true');
    expect(taskSwitch).not.toBeDisabled();
    expect(prefCalls('PATCH')).toHaveLength(1);
  });

  it('防连点：保存中开关禁用，连续点击只发一次 PATCH', async () => {
    let resolveGate: () => void = () => {};
    const gatePromise = new Promise<void>((resolve) => {
      resolveGate = resolve;
    });
    patchGate = { promise: gatePromise, resolve: resolveGate };
    mount('/me');
    const taskSwitch = await screen.findByTestId('notify-pref-switch-task');
    fireEvent.click(taskSwitch);
    await waitFor(() => expect(screen.getByText('保存中…')).toBeInTheDocument());
    expect(taskSwitch).toBeDisabled();
    expect(screen.getByTestId('notify-pref-switch-social')).toBeDisabled();
    fireEvent.click(taskSwitch);
    fireEvent.click(taskSwitch);
    expect(prefCalls('PATCH')).toHaveLength(1);
    resolveGate();
    await waitFor(() => expect(taskSwitch).toHaveAttribute('aria-checked', 'false'));
    await waitFor(() => expect(taskSwitch).not.toBeDisabled());
    expect(prefCalls('PATCH')).toHaveLength(1);
  });

  it('读取失败：复用 InlineError 展示错误码并可重试', async () => {
    let fail = true;
    const base = m.request.getMockImplementation()!;
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/me/notification-prefs' && (options?.method ?? 'GET') === 'GET') {
        if (fail) throw new ApiError(0, 'NETWORK_ERROR');
        return { ...prefsResponse };
      }
      return base(path, options);
    });
    mount('/me');
    expect(await screen.findByText('网络连接失败，请检查网络后重试')).toBeInTheDocument();
    expect(screen.queryByTestId('notify-pref-switch-task')).not.toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByTestId('notify-pref-switch-task')).toBeInTheDocument();
    expect(screen.getByTestId('notify-prefs')).toBeInTheDocument();
  });
});
