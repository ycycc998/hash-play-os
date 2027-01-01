// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  AdminSeasonItem,
  AdminSeasonTaskInput,
} from '@hash-play/shared-types';
import { SeasonsPage } from '@admin/pages/SeasonsPage';
import { ToastProvider } from '@admin/components/ui/toast';
import { ApiError } from '@admin/lib/api';
import { AUDIT_ACTION_LABELS } from '@admin/lib/labels';
import { ERROR_MESSAGES } from '@admin/lib/errors';
import {
  formatUtc7DateTime,
  fromUtc7InputValue,
  seasonDurationDays,
  toUtc7InputValue,
} from '@admin/lib/v11';

const m = vi.hoisted(() => ({
  request: vi.fn(),
  role: 'operator' as string,
  flags: [] as string[],
  adminId: 'admin-1',
}));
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

function makeSeason(overrides: Partial<AdminSeasonItem> = {}): AdminSeasonItem {
  return {
    id: 's-draft',
    code: 'v11_s1_free',
    name: '免费赛季 S1',
    status: 'draft',
    effectiveStatus: 'upcoming',
    startsAt: '2027-01-04T00:00:00.000Z',
    endsAt: '2027-01-18T00:00:00.000Z',
    timezone: 'Asia/Phnom_Penh',
    taskCount: 1,
    createdBy: 'admin-1',
    createdAt: '2027-01-01T01:00:00.000Z',
    updatedAt: '2027-01-01T01:00:00.000Z',
    tasks: [
      {
        id: 't1',
        code: 's_play_5',
        metric: 'game_rounds',
        target: 5,
        rewardHp: 3,
        rewardXp: 6,
        sortOrder: 10,
      },
    ],
    stats: { participantCount: 0, claimCount: 0, grantedHp: 0, grantedXp: 0 },
    ...overrides,
  };
}

function makeActive(): AdminSeasonItem {
  return makeSeason({
    id: 's-active',
    code: 'v11_s2_live',
    name: '进行中赛季',
    status: 'active',
    effectiveStatus: 'active',
    stats: { participantCount: 12, claimCount: 30, grantedHp: 74, grantedXp: 150 },
  });
}

function writes() {
  return m.request.mock.calls.filter((call) => (call[1]?.method ?? 'GET') !== 'GET');
}

let seasons: AdminSeasonItem[];
let publishError: Error | null;
let endError: Error | null;
let createError: Error | null;

function parseQuery(path: string): URLSearchParams {
  return new URLSearchParams(path.split('?')[1] ?? '');
}

beforeEach(() => {
  vi.resetAllMocks();
  m.role = 'operator';
  m.flags = ['v11.seasons'];
  m.adminId = 'admin-1';
  publishError = null;
  endError = null;
  createError = null;
  seasons = [makeSeason(), makeActive()];
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    const method = options?.method ?? 'GET';
    if (path.startsWith('/api/admin/seasons?') && method === 'GET') {
      const query = parseQuery(path);
      const status = query.get('status');
      const page = Number(query.get('page') ?? '1');
      const pageSize = Number(query.get('pageSize') ?? '20');
      const filtered = status ? seasons.filter((item) => item.status === status) : seasons;
      return { items: filtered.map((item) => ({ ...item })), page, pageSize, total: filtered.length };
    }
    if (path === '/api/admin/seasons' && method === 'POST') {
      if (createError) throw createError;
      const body = options?.body as {
        code?: string;
        name: string;
        startsAt: string;
        endsAt: string;
        tasks: AdminSeasonTaskInput[];
      };
      const created = makeSeason({
        id: 's-new',
        code: body.code ?? 'v11_auto1234',
        name: body.name,
        startsAt: body.startsAt,
        endsAt: body.endsAt,
        tasks: body.tasks.map((task, index) => ({
          id: `nt-${index}`,
          code: task.code,
          metric: task.metric,
          target: task.target,
          rewardHp: task.rewardHp,
          rewardXp: task.rewardXp,
          sortOrder: task.sortOrder ?? (index + 1) * 10,
        })),
      });
      seasons = [created, ...seasons];
      return { season: created };
    }
    if (path.startsWith('/api/admin/seasons/') && path.endsWith('/publish') && method === 'POST') {
      if (publishError) throw publishError;
      const id = path.split('/')[4]!;
      const updated: AdminSeasonItem = {
        ...seasons.find((item) => item.id === id)!,
        status: 'active',
        effectiveStatus: 'active',
      };
      seasons = seasons.map((item) => (item.id === id ? updated : item));
      return { season: updated };
    }
    if (path.startsWith('/api/admin/seasons/') && path.endsWith('/end') && method === 'POST') {
      if (endError) throw endError;
      const id = path.split('/')[4]!;
      const updated: AdminSeasonItem = {
        ...seasons.find((item) => item.id === id)!,
        status: 'ended',
        effectiveStatus: 'ended',
      };
      seasons = seasons.map((item) => (item.id === id ? updated : item));
      return { season: updated };
    }
    if (path.startsWith('/api/admin/seasons/') && method === 'PATCH') {
      const id = path.split('/')[4]!;
      const body = options?.body as {
        name: string;
        startsAt: string;
        endsAt: string;
        tasks: AdminSeasonTaskInput[];
      };
      const updated: AdminSeasonItem = {
        ...seasons.find((item) => item.id === id)!,
        name: body.name,
        startsAt: body.startsAt,
        endsAt: body.endsAt,
        tasks: body.tasks.map((task, index) => ({
          id: `et-${index}`,
          code: task.code,
          metric: task.metric,
          target: task.target,
          rewardHp: task.rewardHp,
          rewardXp: task.rewardXp,
          sortOrder: task.sortOrder ?? (index + 1) * 10,
        })),
      };
      seasons = seasons.map((item) => (item.id === id ? updated : item));
      return { season: updated };
    }
    throw new Error(`Unexpected request ${method} ${path}`);
  });
});

afterEach(cleanup);

describe('V1.1 M5-F01 后台赛季管理（v11.seasons）', () => {
  it('flag 关闭：显示未开启且不发任何请求', async () => {
    m.flags = [];
    render(<ToastProvider><SeasonsPage /></ToastProvider>);
    expect(await screen.findByText('赛季管理未开启')).toBeInTheDocument();
    expect(m.request).not.toHaveBeenCalled();
  });

  it('列表：按状态筛选/分页请求，展示真实统计、UTC+7 时间与状态操作', async () => {
    render(<ToastProvider><SeasonsPage /></ToastProvider>);
    await screen.findByTestId('seasons-table');
    expect(m.request).toHaveBeenCalledWith('/api/admin/seasons?page=1&pageSize=20');

    const draftRow = screen.getByTestId('season-row-s-draft');
    expect(draftRow).toHaveTextContent('免费赛季 S1');
    expect(draftRow).toHaveTextContent('v11_s1_free');
    expect(screen.getByTestId('season-status-s-draft')).toHaveTextContent('草稿');
    expect(draftRow).toHaveTextContent('2027-01-04 07:00');
    expect(draftRow).toHaveTextContent('2027-01-18 07:00');
    expect(draftRow).toHaveTextContent('参与 0 人 · 领取 0 次');
    expect(screen.getByTestId('season-edit-s-draft')).toBeInTheDocument();
    expect(screen.getByTestId('season-publish-s-draft')).toBeInTheDocument();
    expect(screen.queryByTestId('season-end-s-draft')).not.toBeInTheDocument();

    const activeRow = screen.getByTestId('season-row-s-active');
    expect(screen.getByTestId('season-status-s-active')).toHaveTextContent('进行中');
    expect(activeRow).toHaveTextContent('参与 12 人 · 领取 30 次');
    expect(activeRow).toHaveTextContent('+74 HP · +150 XP');
    expect(screen.getByTestId('season-end-s-active')).toBeInTheDocument();
    expect(screen.queryByTestId('season-edit-s-active')).not.toBeInTheDocument();
    expect(screen.queryByTestId('season-publish-s-active')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('seasons-filter-draft'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/seasons?status=draft&page=1&pageSize=20'),
    );
    expect(await screen.findByTestId('season-row-s-draft')).toBeInTheDocument();
    expect(screen.queryByTestId('season-row-s-active')).not.toBeInTheDocument();
  });

  it('分页：total>pageSize 时可翻页并请求对应 page', async () => {
    m.request.mockImplementation(async (path: string) => {
      const query = parseQuery(path);
      const page = Number(query.get('page') ?? '1');
      return { items: seasons, page, pageSize: 20, total: 25 };
    });
    render(<ToastProvider><SeasonsPage /></ToastProvider>);
    await screen.findByTestId('seasons-table');
    expect(screen.getByText('第 1 / 2 页')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/seasons?page=2&pageSize=20'),
    );
    expect(await screen.findByText('第 2 / 2 页')).toBeInTheDocument();
  });

  it('新建草稿：UTC+7 时间转 ISO 8601 + 任务校验并提交严格结构', async () => {
    render(<ToastProvider><SeasonsPage /></ToastProvider>);
    await screen.findByTestId('seasons-table');

    fireEvent.change(screen.getByTestId('season-name'), { target: { value: '冬季免费赛季' } });
    fireEvent.change(screen.getByTestId('season-code'), { target: { value: 'v11_winter_1' } });
    fireEvent.change(screen.getByTestId('season-starts'), { target: { value: '2027-01-04T00:00' } });
    fireEvent.change(screen.getByTestId('season-ends'), { target: { value: '2027-01-18T00:00' } });
    fireEvent.change(screen.getByTestId('season-task-code-0'), { target: { value: 's_play_5' } });
    fireEvent.change(screen.getByTestId('season-task-metric-0'), { target: { value: 'game_rounds' } });
    fireEvent.change(screen.getByTestId('season-task-target-0'), { target: { value: '5' } });
    fireEvent.change(screen.getByTestId('season-task-hp-0'), { target: { value: '3' } });
    fireEvent.change(screen.getByTestId('season-task-xp-0'), { target: { value: '6' } });
    fireEvent.change(screen.getByTestId('season-task-sort-0'), { target: { value: '10' } });

    fireEvent.click(screen.getByTestId('season-add-task'));
    expect(screen.getByTestId('season-task-row-1')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('season-task-code-1'), { target: { value: 's_signin_3' } });
    fireEvent.change(screen.getByTestId('season-task-metric-1'), { target: { value: 'daily_signin' } });
    fireEvent.change(screen.getByTestId('season-task-target-1'), { target: { value: '3' } });
    fireEvent.change(screen.getByTestId('season-task-hp-1'), { target: { value: '2' } });
    fireEvent.change(screen.getByTestId('season-task-xp-1'), { target: { value: '4' } });

    fireEvent.click(screen.getByTestId('season-submit'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/seasons', {
        method: 'POST',
        body: {
          code: 'v11_winter_1',
          name: '冬季免费赛季',
          startsAt: '2027-01-03T17:00:00.000Z',
          endsAt: '2027-01-17T17:00:00.000Z',
          tasks: [
            { code: 's_play_5', metric: 'game_rounds', target: 5, rewardHp: 3, rewardXp: 6, sortOrder: 10 },
            { code: 's_signin_3', metric: 'daily_signin', target: 3, rewardHp: 2, rewardXp: 4 },
          ],
        },
      }),
    );
    expect(await screen.findByTestId('season-row-s-new')).toHaveTextContent('冬季免费赛季');
    expect(screen.getByTestId('seasons-notice')).toHaveTextContent('赛季草稿已创建');
    // 成功后表单重置
    expect(screen.getByTestId('season-name')).toHaveValue('');
    expect(screen.queryByTestId('season-task-row-1')).not.toBeInTheDocument();
  });

  it('表单校验：时长不足/超上限、奖励超限、重复任务编码均在本地拦截且不发写请求', async () => {
    render(<ToastProvider><SeasonsPage /></ToastProvider>);
    await screen.findByTestId('seasons-table');
    fireEvent.change(screen.getByTestId('season-name'), { target: { value: '非法赛季' } });
    fireEvent.change(screen.getByTestId('season-starts'), { target: { value: '2027-01-04T00:00' } });
    fireEvent.change(screen.getByTestId('season-ends'), { target: { value: '2027-01-05T00:00' } });
    fireEvent.change(screen.getByTestId('season-task-code-0'), { target: { value: 's_play_5' } });
    fireEvent.change(screen.getByTestId('season-task-target-0'), { target: { value: '5' } });
    fireEvent.change(screen.getByTestId('season-task-hp-0'), { target: { value: '3' } });
    fireEvent.change(screen.getByTestId('season-task-xp-0'), { target: { value: '6' } });
    fireEvent.click(screen.getByTestId('season-submit'));
    expect(await screen.findByTestId('seasons-error')).toHaveTextContent('赛季时长需为 3–60 天');

    fireEvent.change(screen.getByTestId('season-ends'), { target: { value: '2027-01-18T00:00' } });
    fireEvent.change(screen.getByTestId('season-task-hp-0'), { target: { value: '21' } });
    fireEvent.click(screen.getByTestId('season-submit'));
    expect(await screen.findByTestId('seasons-error')).toHaveTextContent('HP 奖励需为 1–20 的整数');

    fireEvent.change(screen.getByTestId('season-task-hp-0'), { target: { value: '3' } });
    fireEvent.change(screen.getByTestId('season-task-code-0'), { target: { value: 'Bad Code!' } });
    fireEvent.click(screen.getByTestId('season-submit'));
    expect(await screen.findByTestId('seasons-error')).toHaveTextContent('任务编码需为 2–64 位');
    expect(writes()).toHaveLength(0);
  });

  it('编辑草稿：预填 UTC+7 时间，提交 PATCH 并更新列表；可取消编辑', async () => {
    render(<ToastProvider><SeasonsPage /></ToastProvider>);
    await screen.findByTestId('seasons-table');
    fireEvent.click(screen.getByTestId('season-edit-s-draft'));
    expect(screen.getByTestId('season-code')).toBeDisabled();
    expect(screen.getByTestId('season-name')).toHaveValue('免费赛季 S1');
    expect(screen.getByTestId('season-starts')).toHaveValue('2027-01-04T07:00');
    expect(screen.getByTestId('season-ends')).toHaveValue('2027-01-18T07:00');
    expect(screen.getByTestId('season-task-code-0')).toHaveValue('s_play_5');
    expect(screen.getByTestId('season-submit')).toHaveTextContent('保存修改');

    fireEvent.click(screen.getByTestId('season-cancel-edit'));
    expect(screen.getByTestId('season-submit')).toHaveTextContent('创建草稿');
    expect(screen.getByTestId('season-name')).toHaveValue('');

    fireEvent.click(screen.getByTestId('season-edit-s-draft'));
    fireEvent.change(screen.getByTestId('season-name'), { target: { value: '免费赛季 S1（修订）' } });
    fireEvent.click(screen.getByTestId('season-submit'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/seasons/s-draft', {
        method: 'PATCH',
        body: {
          name: '免费赛季 S1（修订）',
          startsAt: '2027-01-04T00:00:00.000Z',
          endsAt: '2027-01-18T00:00:00.000Z',
          tasks: [{ code: 's_play_5', metric: 'game_rounds', target: 5, rewardHp: 3, rewardXp: 6, sortOrder: 10 }],
        },
      }),
    );
    expect(await screen.findByTestId('season-row-s-draft')).toHaveTextContent('免费赛季 S1（修订）');
    expect(screen.getByTestId('season-submit')).toHaveTextContent('创建草稿');
  });

  it('发布：二次确认（取消零写），确认后 POST publish 并更新状态', async () => {
    render(<ToastProvider><SeasonsPage /></ToastProvider>);
    await screen.findByTestId('seasons-table');
    fireEvent.click(screen.getByTestId('season-publish-s-draft'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('确认发布该赛季？');
    expect(dialog).toHaveTextContent('免费赛季 S1');
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(writes()).toHaveLength(0);

    fireEvent.click(screen.getByTestId('season-publish-s-draft'));
    const confirmDialog = await screen.findByRole('dialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: '确认发布' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/seasons/s-draft/publish', {
        method: 'POST',
        body: {},
      }),
    );
    await waitFor(() => expect(screen.getByTestId('season-status-s-draft')).toHaveTextContent('进行中'));
    expect(screen.getByTestId('seasons-notice')).toHaveTextContent('已发布赛季');
    expect(screen.queryByTestId('season-publish-s-draft')).not.toBeInTheDocument();
    expect(screen.getByTestId('season-end-s-draft')).toBeInTheDocument();
  });

  it('发布冲突：SEASON_OVERLAP 展示映射文案并回读列表', async () => {
    publishError = new ApiError(409, 'SEASON_OVERLAP');
    render(<ToastProvider><SeasonsPage /></ToastProvider>);
    await screen.findByTestId('seasons-table');
    const listCallsBefore = m.request.mock.calls.filter((call) => String(call[0]).startsWith('/api/admin/seasons?')).length;
    fireEvent.click(screen.getByTestId('season-publish-s-draft'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '确认发布' }));
    expect(await screen.findByTestId('seasons-error')).toHaveTextContent('与进行中的赛季时间重叠');
    await waitFor(() =>
      expect(
        m.request.mock.calls.filter((call) => String(call[0]).startsWith('/api/admin/seasons?')).length,
      ).toBeGreaterThan(listCallsBefore),
    );
    expect(screen.getByTestId('season-status-s-draft')).toHaveTextContent('草稿');
  });

  it('结束：二次确认（取消零写），确认后 POST end 并置为只读；SEASON_INVALID_STATE 映射文案', async () => {
    render(<ToastProvider><SeasonsPage /></ToastProvider>);
    await screen.findByTestId('seasons-table');
    fireEvent.click(screen.getByTestId('season-end-s-active'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('确认结束该赛季？');
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(writes()).toHaveLength(0);

    fireEvent.click(screen.getByTestId('season-end-s-active'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '确认结束' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/seasons/s-active/end', {
        method: 'POST',
        body: {},
      }),
    );
    await waitFor(() => expect(screen.getByTestId('season-status-s-active')).toHaveTextContent('已结束'));
    expect(screen.queryByTestId('season-end-s-active')).not.toBeInTheDocument();
    expect(within(screen.getByTestId('season-row-s-active')).getByText('只读')).toBeInTheDocument();
  });

  it('结束冲突：SEASON_INVALID_STATE 映射文案', async () => {
    endError = new ApiError(409, 'SEASON_INVALID_STATE');
    render(<ToastProvider><SeasonsPage /></ToastProvider>);
    await screen.findByTestId('seasons-table');
    fireEvent.click(screen.getByTestId('season-end-s-active'));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '确认结束' }));
    expect(await screen.findByTestId('seasons-error')).toHaveTextContent('当前赛季状态不允许该操作');
  });

  it('viewer：只读提示、无表单/无写按钮、全程零写请求', async () => {
    m.role = 'viewer';
    render(<ToastProvider><SeasonsPage /></ToastProvider>);
    await screen.findByTestId('seasons-table');
    expect(screen.getByTestId('seasons-readonly-notice')).toHaveTextContent('只读角色（viewer）');
    expect(screen.queryByTestId('season-form-card')).not.toBeInTheDocument();
    expect(screen.queryByTestId('season-edit-s-draft')).not.toBeInTheDocument();
    expect(screen.queryByTestId('season-publish-s-draft')).not.toBeInTheDocument();
    expect(screen.queryByTestId('season-end-s-active')).not.toBeInTheDocument();
    expect(screen.getAllByText('只读').length).toBeGreaterThanOrEqual(2);
    expect(writes()).toEqual([]);
    // 列表数据仍可见
    expect(screen.getByTestId('season-row-s-draft')).toHaveTextContent('免费赛季 S1');
  });

  it('错误码与审计动作文案已映射（SEASON_*）', () => {
    expect(ERROR_MESSAGES.SEASON_NOT_FOUND).toBe('未找到该赛季');
    expect(ERROR_MESSAGES.SEASON_ENDED).toBe('赛季未开始或已结束');
    expect(ERROR_MESSAGES.SEASON_OVERLAP).toBe('与进行中的赛季时间重叠');
    expect(ERROR_MESSAGES.SEASON_TASK_NOT_FOUND).toBe('未找到该赛季任务');
    expect(ERROR_MESSAGES.SEASON_TASK_NOT_COMPLETED).toBe('赛季任务尚未完成');
    expect(ERROR_MESSAGES.SEASON_ALREADY_CLAIMED).toBe('该赛季任务奖励已领取');
    expect(ERROR_MESSAGES.SEASON_ALREADY_EXISTS).toBe('赛季编码已存在');
    expect(ERROR_MESSAGES.SEASON_INVALID_STATE).toBe('当前赛季状态不允许该操作');
    expect(AUDIT_ACTION_LABELS['admin.season.created']).toBe('创建赛季草稿');
    expect(AUDIT_ACTION_LABELS['admin.season.updated']).toBe('更新赛季草稿');
    expect(AUDIT_ACTION_LABELS['admin.season.published']).toBe('发布赛季');
    expect(AUDIT_ACTION_LABELS['admin.season.ended']).toBe('结束赛季');
    expect(AUDIT_ACTION_LABELS['admin.season.write_denied']).toBe('赛季写入被拒绝');
  });

  it('UTC+7 日期辅助函数：转换、往返与非法值', () => {
    expect(toUtc7InputValue('2027-01-04T00:00:00.000Z')).toBe('2027-01-04T07:00');
    expect(fromUtc7InputValue('2027-01-04T07:00')).toBe('2027-01-04T00:00:00.000Z');
    expect(fromUtc7InputValue('2027-01-04 07:00')).toBeNull();
    expect(fromUtc7InputValue('2027-02-30T07:00')).toBeNull();
    expect(formatUtc7DateTime('2027-01-04T00:00:00.000Z')).toBe('2027-01-04 07:00');
    expect(formatUtc7DateTime(null)).toBe('—');
    expect(seasonDurationDays('2027-01-04T00:00:00.000Z', '2027-01-18T00:00:00.000Z')).toBe(14);
    expect(seasonDurationDays('2027-01-18T00:00:00.000Z', '2027-01-04T00:00:00.000Z')).toBeNull();
  });
});
