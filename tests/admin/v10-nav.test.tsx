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

const V10_LABELS = ['客服中心', '风控审计', '游戏工厂'];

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

describe('V1.0 M4-F10 后台导航与入口 flag 门禁', () => {
  it('v10.support / v10.risk 全关：导航不渲染客服中心与风控审计入口', async () => {
    seedAdmin('super_admin');
    installFetch((call) => {
      if (call.url === '/api/admin/features') {
        return jsonResponse({ items: [feature('v10.support', false), feature('v10.risk', false), feature('v10.factory', false)] });
      }
      if (call.url === '/api/admin/dashboard') return jsonResponse(DASHBOARD);
      if (call.url.startsWith('/api/admin/users?')) {
        return jsonResponse({ items: [], page: 1, pageSize: 5, total: 0 });
      }
      return undefined;
    });
    render(<App />);
    expect(await screen.findByTestId('dashboard-metrics')).toBeInTheDocument();
    for (const label of V10_LABELS) {
      expect(screen.queryByRole('link', { name: label })).not.toBeInTheDocument();
    }
  });

  it('v10.support / v10.risk 开启：导航按对应开关渲染入口', async () => {
    seedAdmin('super_admin');
    installFetch((call) => {
      if (call.url === '/api/admin/features') {
        return jsonResponse({ items: [feature('v10.support', true), feature('v10.risk', true), feature('v10.factory', true)] });
      }
      if (call.url === '/api/admin/dashboard') return jsonResponse(DASHBOARD);
      if (call.url.startsWith('/api/admin/users?')) {
        return jsonResponse({ items: [], page: 1, pageSize: 5, total: 0 });
      }
      return undefined;
    });
    render(<App />);
    expect(await screen.findByTestId('dashboard-metrics')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: '客服中心' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: '风控审计' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: '游戏工厂' }).length).toBeGreaterThan(0);
  });

  it('直接访问 /admin/support 但 v10.support 关闭：只显示未开启说明，不发业务请求', async () => {
    seedAdmin('operator');
    window.history.pushState({}, '', '/admin/support');
    const calls = installFetch((call) => {
      if (call.url === '/api/admin/features') return jsonResponse({ items: [feature('v10.support', false)] });
      if (call.url.startsWith('/api/admin/support')) return errorResponse(403, 'FEATURE_DISABLED');
      return undefined;
    });
    render(<App />);
    expect(await screen.findByText('客服中心未开启')).toBeInTheDocument();
    expect(calls.some((call) => call.url.startsWith('/api/admin/support'))).toBe(false);
    expect(calls.map((call) => call.url)).toEqual(['/api/admin/features']);
  });

  it('直接访问 /admin/factory 但 v10.factory 关闭：只显示未开启说明，不发业务请求', async () => {
    seedAdmin('operator');
    window.history.pushState({}, '', '/admin/factory');
    const calls = installFetch((call) => {
      if (call.url === '/api/admin/features') return jsonResponse({ items: [feature('v10.factory', false)] });
      if (call.url.startsWith('/api/admin/factory')) return errorResponse(403, 'FEATURE_DISABLED');
      return undefined;
    });
    render(<App />);
    expect(await screen.findByText('游戏工厂未开启')).toBeInTheDocument();
    expect(calls.some((call) => call.url.startsWith('/api/admin/factory'))).toBe(false);
    expect(calls.map((call) => call.url)).toEqual(['/api/admin/features']);
  });

  it('直接访问 /admin/risk 且 v10.risk 关闭：不请求 /api/admin/risk', async () => {
    seedAdmin('viewer');
    window.history.pushState({}, '', '/admin/risk');
    const calls = installFetch((call) => {
      if (call.url === '/api/admin/features') return jsonResponse({ items: [feature('v10.risk', false)] });
      if (call.url.startsWith('/api/admin/risk')) return errorResponse(403, 'FEATURE_DISABLED');
      return undefined;
    });
    render(<App />);
    expect(await screen.findByText('风控审计未开启')).toBeInTheDocument();
    expect(calls.some((call) => call.url.startsWith('/api/admin/risk'))).toBe(false);
  });
});
