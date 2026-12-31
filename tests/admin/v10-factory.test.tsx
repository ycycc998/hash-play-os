// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AdminGameFactoryDraftItem } from '@hash-play/shared-types';
import { FactoryPage } from '@admin/pages/FactoryPage';
import { ToastProvider } from '@admin/components/ui/toast';
import { ApiError } from '@admin/lib/api';

const m = vi.hoisted(() => ({ request: vi.fn(), role: 'operator' as string, flags: [] as string[], adminId: 'admin-1' }));
vi.mock('@admin/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({
    request: m.request,
    admin: { id: m.adminId, username: 'admin', role: m.role },
  }),
}));
vi.mock('@admin/contexts/AdminFeatureFlagsContext', () => ({
  useAdminFeatureFlags: () => ({
    enabled: (key: string) => m.flags.includes(key),
    loading: false,
    failed: false,
    reload: () => {},
  }),
}));

function makeDraft(overrides: Partial<AdminGameFactoryDraftItem> = {}): AdminGameFactoryDraftItem {
  return {
    id: 'd1',
    gameCode: 'factory_coin',
    templateType: 'coin_flip',
    params: { options: ['heads', 'tails'], version: 1 },
    status: 'draft',
    createdBy: 'admin-1',
    approvedBy: null,
    createdAt: '2026-12-31T01:00:00.000Z',
    updatedAt: '2026-12-31T01:00:00.000Z',
    ...overrides,
  };
}

function writes() {
  return m.request.mock.calls.filter((call) => (call[1]?.method ?? 'GET') !== 'GET');
}

let drafts: AdminGameFactoryDraftItem[];
let createError: Error | null;
let publishError: Error | null;

beforeEach(() => {
  vi.resetAllMocks();
  m.role = 'operator';
  m.flags = ['v10.factory'];
  m.adminId = 'admin-1';
  createError = null;
  publishError = null;
  drafts = [
    makeDraft(),
    makeDraft({
      id: 'd2',
      gameCode: 'factory_bucket',
      templateType: 'mod_bucket',
      params: { modulus: 3, options: ['a', 'b', 'c'], version: 2, sortOrder: 50 },
      status: 'validated',
    }),
  ];
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path === '/api/admin/factory/drafts' && (!options || !options.method || options.method === 'GET')) {
      return { items: drafts.map((draft) => ({ ...draft })) };
    }
    if (path === '/api/admin/factory/drafts' && options?.method === 'POST') {
      if (createError) throw createError;
      const body = options.body as { gameCode: string; templateType: AdminGameFactoryDraftItem['templateType']; params: Record<string, unknown> };
      const created = makeDraft({
        id: 'd-new',
        gameCode: body.gameCode,
        templateType: body.templateType,
        params: body.params,
      });
      drafts = [created, ...drafts];
      return { draft: created };
    }
    if (path.startsWith('/api/admin/factory/drafts/') && path.endsWith('/validate') && options?.method === 'POST') {
      const id = path.split('/')[5]!;
      const draft = drafts.find((item) => item.id === id)!;
      const updated = { ...draft, status: 'validated' as const, updatedAt: '2026-12-31T02:00:00.000Z' };
      drafts = drafts.map((item) => (item.id === id ? updated : item));
      return { draft: updated };
    }
    if (path.startsWith('/api/admin/factory/drafts/') && path.endsWith('/publish') && options?.method === 'POST') {
      if (publishError) throw publishError;
      const id = path.split('/')[5]!;
      const draft = drafts.find((item) => item.id === id)!;
      const updated = { ...draft, status: 'published' as const, approvedBy: m.adminId, updatedAt: '2026-12-31T03:00:00.000Z' };
      drafts = drafts.map((item) => (item.id === id ? updated : item));
      return {
        draft: updated,
        module: {
          code: draft.gameCode,
          name: `games.${draft.gameCode}.name`,
          enabled: false,
          rulesVersion: Number((draft.params as { version?: number }).version ?? 1),
          sortOrder: Number((draft.params as { sortOrder?: number }).sortOrder ?? 100),
        },
      };
    }
    throw new Error(`Unexpected request ${path}`);
  });
});

afterEach(cleanup);

describe('V1.0 M4-F09 后台游戏工厂配置器（v10.factory）', () => {
  it('flag 关闭：显示未开启且不发请求', async () => {
    m.flags = [];
    render(<ToastProvider><FactoryPage /></ToastProvider>);
    expect(await screen.findByText('游戏工厂未开启')).toBeInTheDocument();
    expect(m.request).not.toHaveBeenCalled();
  });

  it('operator：列表、结构化创建草稿（无脚本输入框）、校验，且不能发布', async () => {
    render(<ToastProvider><FactoryPage /></ToastProvider>);
    await screen.findByTestId('factory-table');
    expect(m.request).toHaveBeenCalledWith('/api/admin/factory/drafts');
    expect(screen.getByTestId('factory-row-d1')).toHaveTextContent('factory_coin');
    expect(screen.getByTestId('factory-status-d1')).toHaveTextContent('草稿');
    expect(screen.getByTestId('factory-status-d2')).toHaveTextContent('已校验');
    // 无脚本/代码输入框
    expect(document.querySelectorAll('textarea')).toHaveLength(0);
    expect(screen.queryByTestId('factory-publish-d2')).not.toBeInTheDocument();
    expect(screen.getAllByText('仅超级管理员可发布').length).toBeGreaterThanOrEqual(1);

    fireEvent.change(screen.getByTestId('factory-game-code'), { target: { value: 'factory_mod' } });
    fireEvent.change(screen.getByTestId('factory-template'), { target: { value: 'mod_bucket' } });
    fireEvent.change(screen.getByTestId('factory-modulus'), { target: { value: '3' } });
    fireEvent.change(screen.getByTestId('factory-options'), { target: { value: 'low, mid, high' } });
    fireEvent.change(screen.getByTestId('factory-name-key'), { target: { value: 'games.factory_mod.name' } });
    fireEvent.change(screen.getByTestId('factory-sort-order'), { target: { value: '66' } });
    fireEvent.change(screen.getByTestId('factory-version'), { target: { value: '2' } });
    fireEvent.click(screen.getByTestId('factory-create-submit'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/factory/drafts', {
        method: 'POST',
        body: {
          gameCode: 'factory_mod',
          templateType: 'mod_bucket',
          params: {
            modulus: 3,
            options: ['low', 'mid', 'high'],
            nameKey: 'games.factory_mod.name',
            sortOrder: 66,
            version: 2,
          },
        },
      }),
    );
    expect(await screen.findByTestId('factory-row-d-new')).toHaveTextContent('factory_mod');
    expect(screen.getByTestId('factory-notice')).toHaveTextContent('草稿已创建');

    // 校验草稿
    fireEvent.click(screen.getByTestId('factory-validate-d1'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/factory/drafts/d1/validate', {
        method: 'POST',
        body: {},
      }),
    );
    expect(await screen.findByTestId('factory-status-d1')).toHaveTextContent('已校验');
    expect(screen.getByTestId('factory-notice')).toHaveTextContent('校验通过');
  });

  it('创建错误：FACTORY_CONFIG_INVALID 提示且保留表单', async () => {
    createError = new ApiError(400, 'FACTORY_CONFIG_INVALID');
    render(<ToastProvider><FactoryPage /></ToastProvider>);
    await screen.findByTestId('factory-table');
    fireEvent.change(screen.getByTestId('factory-game-code'), { target: { value: 'factory_bad' } });
    fireEvent.change(screen.getByTestId('factory-options'), { target: { value: 'only-one' } });
    fireEvent.click(screen.getByTestId('factory-create-submit'));
    expect(await screen.findByTestId('factory-error')).toHaveTextContent('游戏工厂配置无效');
    expect((screen.getByTestId('factory-game-code') as HTMLInputElement).value).toBe('factory_bad');
  });

  it('super_admin：未校验不可发布；发布需二次确认并展示已发布模块；错误码映射', async () => {
    m.role = 'super_admin';
    render(<ToastProvider><FactoryPage /></ToastProvider>);
    await screen.findByTestId('factory-table');
    expect(screen.getByTestId('factory-publish-d1')).toBeDisabled();
    expect(screen.getByTestId('factory-publish-d2')).toBeEnabled();

    fireEvent.click(screen.getByTestId('factory-publish-d2'));
    expect(await screen.findByText('确认发布该工厂草稿？')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByText('确认发布该工厂草稿？')).not.toBeInTheDocument());
    expect(writes()).toHaveLength(0);

    fireEvent.click(screen.getByTestId('factory-publish-d2'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认发布' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/factory/drafts/d2/publish', {
        method: 'POST',
        body: {},
      }),
    );
    expect(await screen.findByTestId('factory-status-d2')).toHaveTextContent('已发布');
    const moduleCard = await screen.findByTestId('factory-published-module');
    expect(moduleCard).toHaveTextContent('factory_bucket');
    expect(moduleCard).toHaveTextContent('规则版本 v2');
    expect(moduleCard).toHaveTextContent('默认停用');
    expect(screen.getByTestId('factory-notice')).toHaveTextContent('已发布模块 factory_bucket');

    // 发布冲突 FACTORY_MODULE_EXISTS
    cleanup();
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/admin/factory/drafts') return { items: [makeDraft({ id: 'd3', status: 'validated' })] };
      if (options?.method === 'POST' && path.endsWith('/publish')) {
        throw new ApiError(409, 'FACTORY_MODULE_EXISTS');
      }
      throw new Error(`Unexpected request ${path}`);
    });
    render(<ToastProvider><FactoryPage /></ToastProvider>);
    await screen.findByTestId('factory-table');
    fireEvent.click(screen.getByTestId('factory-publish-d3'));
    const dialog2 = await screen.findByRole('dialog');
    fireEvent.click(within(dialog2).getByRole('button', { name: '确认发布' }));
    expect(await screen.findByTestId('factory-error')).toHaveTextContent('该游戏模块编码已存在');
  });

  it('viewer 只读：可看草稿但没有创建/校验/发布控件且零写请求', async () => {
    m.role = 'viewer';
    render(<ToastProvider><FactoryPage /></ToastProvider>);
    await screen.findByTestId('factory-table');
    expect(screen.getByTestId('factory-readonly-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('factory-create-card')).not.toBeInTheDocument();
    expect(screen.queryByTestId('factory-validate-d1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('factory-publish-d2')).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it('加载 FEATURE_DISABLED 显示未开启说明', async () => {
    m.request.mockRejectedValue(new ApiError(403, 'FEATURE_DISABLED'));
    render(<ToastProvider><FactoryPage /></ToastProvider>);
    expect(await screen.findByText('游戏工厂未开启')).toBeInTheDocument();
    expect(screen.getByText(/v10\.factory/)).toBeInTheDocument();
  });
});
