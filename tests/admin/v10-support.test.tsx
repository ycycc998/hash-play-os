// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AdminSupportTicketItem, SupportTicketMessageItem } from '@hash-play/shared-types';
import { SupportPage } from '@admin/pages/SupportPage';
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

const XSS_USER = '<img src=x onerror="alert(1)"><script>window.__spAdminXss=1</script> 登录问题';
const XSS_REPLY = '<script>window.__spReplyXss=1</script><b>已处理</b>';

function makeMessage(overrides: Partial<SupportTicketMessageItem> = {}): SupportTicketMessageItem {
  return {
    id: 'msg-1',
    ticketId: 't1',
    senderType: 'user',
    senderId: 'user-1',
    body: XSS_USER,
    createdAt: '2026-12-31T01:00:00.000Z',
    ...overrides,
  };
}

function makeTicket(overrides: Partial<AdminSupportTicketItem> = {}): AdminSupportTicketItem {
  return {
    id: 't1',
    userId: 'user-1',
    userDisplayName: '小波',
    body: XSS_USER,
    status: 'open',
    category: 'account',
    priority: 'normal',
    assignedAdminId: null,
    rating: null,
    createdAt: '2026-12-31T01:00:00.000Z',
    updatedAt: '2026-12-31T01:00:00.000Z',
    messages: [makeMessage()],
    ...overrides,
  };
}

function writes() {
  return m.request.mock.calls.filter((call) => {
    const method = call[1]?.method ?? 'GET';
    return method !== 'GET';
  });
}

let tickets: AdminSupportTicketItem[];
let actionError: Error | null;

beforeEach(() => {
  vi.resetAllMocks();
  m.role = 'operator';
  m.flags = ['v10.support'];
  m.adminId = 'admin-1';
  actionError = null;
  tickets = [
    makeTicket(),
    makeTicket({
      id: 't2',
      userDisplayName: 'Alice',
      body: '积分未到账',
      category: 'points',
      priority: 'high',
      status: 'replied',
      messages: [
        makeMessage({ id: 'msg-2a', ticketId: 't2', body: '积分未到账' }),
        makeMessage({ id: 'msg-2b', ticketId: 't2', senderType: 'admin', senderId: 'admin-1', body: XSS_REPLY }),
      ],
    }),
  ];
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path.startsWith('/api/admin/support/tickets?') && (!options || !options.method || options.method === 'GET')) {
      const params = new URL(path, 'http://localhost').searchParams;
      const status = params.get('status');
      const priority = params.get('priority');
      const category = params.get('category');
      const items = tickets.filter(
        (ticket) =>
          (!status || ticket.status === status) &&
          (!priority || ticket.priority === priority) &&
          (!category || ticket.category === category),
      );
      return { items: items.map((item) => ({ ...item })), page: 1, pageSize: 20, total: items.length };
    }
    if (path.endsWith('/reply') && options?.method === 'POST') {
      if (actionError) throw actionError;
      const id = path.split('/')[5]!;
      const body = options.body as { body: string };
      const ticket = tickets.find((item) => item.id === id)!;
      const updated = {
        ...ticket,
        status: 'replied' as const,
        updatedAt: '2026-12-31T02:00:00.000Z',
        messages: [
          ...ticket.messages,
          makeMessage({ id: 'msg-new', ticketId: id, senderType: 'admin', senderId: 'admin-1', body: body.body }),
        ],
      };
      tickets = tickets.map((item) => (item.id === id ? updated : item));
      return { ticket: updated };
    }
    if (path.startsWith('/api/admin/support/tickets/') && options?.method === 'PATCH') {
      if (actionError) throw actionError;
      const id = path.split('/')[5]!;
      const body = options.body as Partial<AdminSupportTicketItem>;
      const ticket = tickets.find((item) => item.id === id)!;
      const updated = { ...ticket, ...body, updatedAt: '2026-12-31T03:00:00.000Z' };
      tickets = tickets.map((item) => (item.id === id ? updated : item));
      return { ticket: updated };
    }
    throw new Error(`Unexpected request ${path}`);
  });
});

afterEach(cleanup);

describe('V1.0 M4-F10 后台客服工作台（v10.support）', () => {
  it('flag 关闭：显示未开启且不发请求', async () => {
    m.flags = [];
    render(<ToastProvider><SupportPage /></ToastProvider>);
    expect(await screen.findByText('客服中心未开启')).toBeInTheDocument();
    expect(m.request).not.toHaveBeenCalled();
  });

  it('operator：列表加载、筛选、详情纯文本防 XSS、回复与更新工单', async () => {
    render(<ToastProvider><SupportPage /></ToastProvider>);
    await screen.findByTestId('support-table');
    expect(m.request).toHaveBeenCalledWith('/api/admin/support/tickets?page=1&pageSize=20');
    expect(screen.getByTestId('support-row-t1')).toHaveTextContent('小波');
    expect(screen.getByTestId('support-row-status-t1')).toHaveTextContent('待处理');
    expect(document.body.textContent).not.toMatch(/telegramId/i);

    fireEvent.change(screen.getByTestId('support-status-filter'), { target: { value: 'replied' } });
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/support/tickets?page=1&pageSize=20&status=replied'),
    );
    expect(screen.queryByTestId('support-row-t1')).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId('support-status-filter'), { target: { value: '' } });
    fireEvent.change(screen.getByTestId('support-priority-filter'), { target: { value: 'high' } });
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/support/tickets?page=1&pageSize=20&priority=high'),
    );
    fireEvent.change(screen.getByTestId('support-priority-filter'), { target: { value: '' } });
    fireEvent.change(screen.getByTestId('support-category-filter'), { target: { value: 'points' } });
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/support/tickets?page=1&pageSize=20&category=points'),
    );
    fireEvent.change(screen.getByTestId('support-category-filter'), { target: { value: '' } });
    await screen.findByTestId('support-row-t1');

    fireEvent.click(screen.getByTestId('support-view-t1'));
    const detail = await screen.findByTestId('support-detail');
    const messageEl = within(detail).getByTestId('support-message-msg-1');
    expect(messageEl.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(messageEl.textContent).toContain('<script>window.__spAdminXss=1</script>');
    expect(detail.querySelectorAll('img')).toHaveLength(0);
    expect(detail.querySelectorAll('script')).toHaveLength(0);
    expect((window as unknown as { __spAdminXss?: number }).__spAdminXss).toBeUndefined();

    // 空回复不发请求
    const before = writes().length;
    fireEvent.click(screen.getByTestId('support-reply-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('请输入回复内容');
    expect(writes().length).toBe(before);

    const replyText = '<script>window.__spReplyXss=1</script> 已处理';
    fireEvent.change(screen.getByTestId('support-reply-input'), { target: { value: replyText } });
    fireEvent.click(screen.getByTestId('support-reply-submit'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/support/tickets/t1/reply', {
        method: 'POST',
        body: { body: replyText },
      }),
    );
    expect(await screen.findByTestId('support-notice')).toHaveTextContent('support_reply');
    const replyEl = await screen.findByTestId('support-message-msg-new');
    expect(replyEl.textContent).toContain(replyText);
    expect(replyEl.querySelectorAll('script')).toHaveLength(0);
    expect((window as unknown as { __spReplyXss?: number }).__spReplyXss).toBeUndefined();
    expect(screen.getByTestId('support-detail-status')).toHaveTextContent('已回复');

    // 状态/优先级/分类保存（仅发送变更字段）
    expect(screen.getByTestId('support-save-ticket')).toBeDisabled();
    fireEvent.change(screen.getByTestId('support-priority-select'), { target: { value: 'high' } });
    fireEvent.change(screen.getByTestId('support-category-select'), { target: { value: 'game' } });
    fireEvent.click(screen.getByTestId('support-save-ticket'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/support/tickets/t1', {
        method: 'PATCH',
        body: { priority: 'high', category: 'game' },
      }),
    );
    expect(await screen.findByTestId('support-detail')).toHaveTextContent('游戏与闯关');

    // 分配给我
    fireEvent.click(screen.getByTestId('support-assign-me'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/support/tickets/t1', {
        method: 'PATCH',
        body: { assignedAdminId: 'admin-1' },
      }),
    );
    expect(await screen.findByTestId('support-assigned')).toHaveTextContent('已分派管理员：我');
  });

  it('关闭工单需二次确认；已关闭工单不可回复', async () => {
    render(<ToastProvider><SupportPage /></ToastProvider>);
    await screen.findByTestId('support-table');
    fireEvent.click(screen.getByTestId('support-view-t1'));
    await screen.findByTestId('support-detail');
    fireEvent.change(screen.getByTestId('support-status-select'), { target: { value: 'closed' } });
    fireEvent.click(screen.getByTestId('support-save-ticket'));
    expect(await screen.findByText('确认关闭该工单？')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '确认关闭' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/support/tickets/t1', {
        method: 'PATCH',
        body: { status: 'closed' },
      }),
    );
    expect(await screen.findByTestId('support-detail-status')).toHaveTextContent('已关闭');
    expect(screen.queryByTestId('support-reply-input')).not.toBeInTheDocument();
    expect(screen.getByText(/该工单已关闭/)).toBeInTheDocument();
  });

  it('错误码提示：TICKET_CLOSED / FEATURE_DISABLED', async () => {
    render(<ToastProvider><SupportPage /></ToastProvider>);
    await screen.findByTestId('support-table');
    fireEvent.click(screen.getByTestId('support-view-t1'));
    await screen.findByTestId('support-detail');
    actionError = new ApiError(409, 'TICKET_CLOSED');
    fireEvent.change(screen.getByTestId('support-reply-input'), { target: { value: '回复' } });
    fireEvent.click(screen.getByTestId('support-reply-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('该工单已关闭，无法继续追加消息');
    cleanup();

    m.request.mockRejectedValue(new ApiError(403, 'FEATURE_DISABLED'));
    render(<ToastProvider><SupportPage /></ToastProvider>);
    expect(await screen.findByText('客服中心未开启')).toBeInTheDocument();
    expect(screen.getByText(/v10\.support/)).toBeInTheDocument();
    cleanup();

    m.request.mockRejectedValue(new ApiError(404, 'TICKET_NOT_FOUND'));
    render(<ToastProvider><SupportPage /></ToastProvider>);
    expect(await screen.findByText('未找到该客服工单')).toBeInTheDocument();
  });

  it('viewer 只读：可看列表与消息记录，但没有回复/保存/分配控件且零写请求', async () => {
    m.role = 'viewer';
    render(<ToastProvider><SupportPage /></ToastProvider>);
    await screen.findByTestId('support-table');
    expect(screen.getByTestId('support-readonly-notice')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('support-view-t2'));
    const detail = await screen.findByTestId('support-detail');
    expect(within(detail).getByTestId('support-message-msg-2b').textContent).toContain(XSS_REPLY);
    expect(screen.queryByTestId('support-reply-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('support-save-ticket')).not.toBeInTheDocument();
    expect(screen.queryByTestId('support-assign-me')).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });
});
