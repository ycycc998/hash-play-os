// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { AdminDashboardResponse, AdminFeatureItem, AdminRole } from '@hash-play/shared-types';
import App from '@admin/App';
import { ADMIN_INFO_KEY, ADMIN_TOKEN_KEY } from '@admin/lib/storage';
import { errorResponse, installFetch, jsonResponse } from '../frontend-helpers';

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function seedAdmin(role: AdminRole = 'super_admin') {
  sessionStorage.setItem(ADMIN_TOKEN_KEY, 'admin-token');
  sessionStorage.setItem(ADMIN_INFO_KEY, JSON.stringify({ id: ADMIN_ID, username: 'admin', role }));
}

function feature(key: string, enabled: boolean): AdminFeatureItem {
  return {
    key,
    description: key,
    enabled,
    requiresApproval: false,
    approvedBy: null,
    approvedAt: null,
    updatedAt: '2026-12-29T02:00:00.000Z',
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
  generatedAt: '2026-12-29T02:00:00.000Z',
};

const NAV_LABELS = ['用户标签', '运营统计', '活动管理', '消息派发', '用户反馈'];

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

describe('V0.5 后台导航与入口 flag 门禁', () => {
  it('V0.5 开关全关：导航不渲染任何 V0.5 入口', async () => {
    seedAdmin('super_admin');
    const calls = installFetch((call) => {
      if (call.url === '/api/admin/features') {
        return jsonResponse({
          items: ['v05.crm', 'v05.analytics', 'v05.campaigns', 'v05.feedback'].map((key) => feature(key, false)),
        });
      }
      if (call.url === '/api/admin/dashboard') return jsonResponse(DASHBOARD);
      if (call.url.startsWith('/api/admin/users?')) {
        return jsonResponse({ items: [], page: 1, pageSize: 5, total: 0 });
      }
      return undefined;
    });
    render(<App />);
    expect(await screen.findByTestId('dashboard-metrics')).toBeInTheDocument();
    for (const label of NAV_LABELS) {
      expect(screen.queryByRole('link', { name: label })).not.toBeInTheDocument();
    }
    expect(calls.some((call) => call.url === '/api/admin/features')).toBe(true);
  });

  it('V0.5 开关开启：导航按对应开关渲染入口', async () => {
    seedAdmin('super_admin');
    installFetch((call) => {
      if (call.url === '/api/admin/features') {
        return jsonResponse({
          items: [
            feature('v05.crm', true),
            feature('v05.analytics', true),
            feature('v05.campaigns', true),
            feature('v05.feedback', true),
          ],
        });
      }
      if (call.url === '/api/admin/dashboard') return jsonResponse(DASHBOARD);
      if (call.url.startsWith('/api/admin/users?')) {
        return jsonResponse({ items: [], page: 1, pageSize: 5, total: 0 });
      }
      return undefined;
    });
    render(<App />);
    expect(await screen.findByTestId('dashboard-metrics')).toBeInTheDocument();
    for (const label of NAV_LABELS) {
      expect(screen.getAllByRole('link', { name: label }).length).toBeGreaterThan(0);
    }
  });

  it('直接访问 V0.5 页面但对应开关关闭：只显示未开启说明，不发业务请求', async () => {
    seedAdmin('super_admin');
    window.history.pushState({}, '', '/admin/analytics');
    const calls = installFetch((call) => {
      if (call.url === '/api/admin/features') return jsonResponse({ items: [feature('v05.analytics', false)] });
      if (call.url.startsWith('/api/admin/analytics')) {
        return errorResponse(403, 'FEATURE_DISABLED');
      }
      return undefined;
    });
    render(<App />);
    expect(await screen.findByText('运营统计未开启')).toBeInTheDocument();
    expect(calls.some((call) => call.url.startsWith('/api/admin/analytics'))).toBe(false);
    expect(calls.map((call) => call.url)).toEqual(['/api/admin/features']);
  });

  it('直接访问 /admin/tags 且 v05.crm 关闭：不请求 /api/admin/tags', async () => {
    seedAdmin('viewer');
    window.history.pushState({}, '', '/admin/tags');
    const calls = installFetch((call) => {
      if (call.url === '/api/admin/features') return jsonResponse({ items: [feature('v05.crm', false)] });
      return undefined;
    });
    render(<App />);
    expect(await screen.findByText('用户标签未开启')).toBeInTheDocument();
    expect(calls.some((call) => call.url.startsWith('/api/admin/tags'))).toBe(false);
  });
});
