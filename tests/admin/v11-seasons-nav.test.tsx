// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { AdminDashboardResponse, AdminFeatureItem } from '@hash-play/shared-types';
import App from '@admin/App';
import { ADMIN_INFO_KEY, ADMIN_TOKEN_KEY } from '@admin/lib/storage';
import { errorResponse, installFetch, jsonResponse } from '../frontend-helpers';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function seedAdmin() {
  sessionStorage.setItem(ADMIN_TOKEN_KEY, 'admin-token');
  sessionStorage.setItem(ADMIN_INFO_KEY, JSON.stringify({ id: ADMIN_ID, username: 'admin', role: 'super_admin' }));
}

function feature(key: string, enabled: boolean): AdminFeatureItem {
  return {
    key,
    description: key,
    enabled,
    requiresApproval: false,
    approvedBy: null,
    approvedAt: null,
    updatedAt: '2027-01-01T02:00:00.000Z',
  };
}

const DASHBOARD: AdminDashboardResponse = {
  totalUsers: 0,
  activeUsers: 0,
  bannedUsers: 0,
  boundInvites: 0,
  todayNewUsers: 0,
  todayBindings: 0,
  inviteConversionRate: 0,
  channels: [],
  generatedAt: '2027-01-01T02:00:00.000Z',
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

describe('V1.1 M5-F01 后台导航与 /admin/seasons 路由门禁', () => {
  it('v11.seasons 关闭：导航不渲染赛季管理，直链 /admin/seasons 显示未开启且零业务请求', async () => {
    seedAdmin();
    window.history.pushState({}, '', '/admin/seasons');
    const calls = installFetch((call) => {
      if (call.url === '/api/admin/features') return jsonResponse({ items: [feature('v11.seasons', false)] });
      if (call.url.startsWith('/api/admin/seasons')) return errorResponse(403, 'FEATURE_DISABLED');
      return undefined;
    });
    render(<App />);
    expect(await screen.findByText('赛季管理未开启')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '赛季管理' })).not.toBeInTheDocument();
    expect(calls.some((call) => call.url.startsWith('/api/admin/seasons'))).toBe(false);
    expect(calls.map((call) => call.url)).toEqual(['/api/admin/features']);
  });

  it('v11.seasons 开启：导航渲染赛季管理入口，直链可加载列表', async () => {
    seedAdmin();
    window.history.pushState({}, '', '/admin/seasons');
    const calls = installFetch((call) => {
      if (call.url === '/api/admin/features') return jsonResponse({ items: [feature('v11.seasons', true)] });
      if (call.url.startsWith('/api/admin/seasons?')) {
        return jsonResponse({ items: [], page: 1, pageSize: 20, total: 0 });
      }
      return undefined;
    });
    render(<App />);
    expect(await screen.findByTestId('seasons-table')).toBeInTheDocument();
    expect(screen.getByText('暂无赛季')).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: '赛季管理' });
    expect(links.length).toBeGreaterThan(0);
    expect(links[0]).toHaveAttribute('href', '/admin/seasons');
    expect(calls.some((call) => call.url === '/api/admin/seasons?page=1&pageSize=20')).toBe(true);
  });

  it('v11.seasons 开启：导航在仪表盘可见', async () => {
    seedAdmin();
    window.history.pushState({}, '', '/admin/');
    installFetch((call) => {
      if (call.url === '/api/admin/features') return jsonResponse({ items: [feature('v11.seasons', true)] });
      if (call.url === '/api/admin/dashboard') return jsonResponse(DASHBOARD);
      if (call.url.startsWith('/api/admin/users?')) {
        return jsonResponse({ items: [], page: 1, pageSize: 5, total: 0 });
      }
      return undefined;
    });
    render(<App />);
    expect(await screen.findByTestId('dashboard-metrics')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: '赛季管理' }).length).toBeGreaterThan(0);
  });
});
