// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AdminFeedbackTicketItem } from '@hash-play/shared-types';
import { FeedbackPage } from '@admin/pages/FeedbackPage';
import { ToastProvider } from '@admin/components/ui/toast';
import { ApiError } from '@admin/lib/api';

const m = vi.hoisted(() => ({ request: vi.fn(), role: 'operator' as string, flags: [] as string[] }));
vi.mock('@admin/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({ request: m.request, admin: { role: m.role } }),
}));
vi.mock('@admin/contexts/AdminFeatureFlagsContext', () => ({
  useAdminFeatureFlags: () => ({
    enabled: (key: string) => m.flags.includes(key),
    loading: false,
    failed: false,
    reload: () => {},
  }),
}));

const XSS_BODY = '<img src=x onerror="alert(1)"><script>window.__fbAdminXss=1</script> 用户反馈';
const XSS_REPLY = '<script>window.__fbReplyXss=1</script><b>回复内容</b>';

function makeTicket(overrides: Partial<AdminFeedbackTicketItem> = {}): AdminFeedbackTicketItem {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    userId: '22222222-2222-4222-8222-222222222222',
    userDisplayName: '小波',
    body: XSS_BODY,
    status: 'open',
    createdAt: '2026-12-29T02:00:00.000Z',
    updatedAt: '2026-12-29T02:00:00.000Z',
    replies: [],
    ...overrides,
  };
}

function writes() {
  return m.request.mock.calls.filter((call) => {
    const method = call[1]?.method ?? 'GET';
    return method !== 'GET';
  });
}

afterEach(cleanup);

describe('M4-F06 后台反馈处理页', () => {
  let tickets: AdminFeedbackTicketItem[];
  let patchError: Error | null;

  beforeEach(() => {
    vi.resetAllMocks();
    m.role = 'operator';
    m.flags = ['v05.feedback'];
    patchError = null;
    tickets = [
      makeTicket(),
      makeTicket({
        id: 'ticket-replied',
        userDisplayName: 'Alice',
        body: '另一个反馈',
        status: 'replied',
        replies: [
          {
            id: 'reply-1',
            ticketId: 'ticket-replied',
            adminId: 'admin-1',
            body: XSS_REPLY,
            createdAt: '2026-12-29T03:00:00.000Z',
          },
        ],
      }),
      makeTicket({ id: 'ticket-closed', userDisplayName: 'Carol', body: '已关闭反馈', status: 'closed' }),
    ];
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path.startsWith('/api/admin/feedback?') && (!options || !options.method || options.method === 'GET')) {
        const params = new URL(path, 'http://localhost').searchParams;
        const status = params.get('status');
        const items = status ? tickets.filter((ticket) => ticket.status === status) : tickets;
        return { items: items.map((item) => ({ ...item })), page: 1, pageSize: 20, total: items.length };
      }
      if (path.startsWith('/api/admin/feedback/') && options?.method === 'PATCH') {
        if (patchError) throw patchError;
        const id = path.split('/')[4]!;
        const body = options.body as { status?: AdminFeedbackTicketItem['status']; reply?: string };
        let updated = tickets.find((ticket) => ticket.id === id)!;
        if (body.reply !== undefined) {
          updated = {
            ...updated,
            status: body.status ?? 'replied',
            updatedAt: '2026-12-29T05:00:00.000Z',
            replies: [
              ...updated.replies,
              {
                id: 'reply-new',
                ticketId: id,
                adminId: 'admin-1',
                body: body.reply,
                createdAt: '2026-12-29T05:00:00.000Z',
              },
            ],
          };
        } else if (body.status !== undefined) {
          updated = { ...updated, status: body.status, updatedAt: '2026-12-29T05:00:00.000Z' };
        }
        tickets = tickets.map((ticket) => (ticket.id === id ? updated : ticket));
        return { ticket: updated };
      }
      throw new Error(`Unexpected request ${path}`);
    });
  });

  it('flag 关闭：显示未开启且不发请求', async () => {
    m.flags = [];
    render(<ToastProvider><FeedbackPage /></ToastProvider>);
    expect(await screen.findByText('反馈处理未开启')).toBeInTheDocument();
    expect(m.request).not.toHaveBeenCalled();
  });

  it('operator：列表与状态筛选；详情/回复/回复记录按纯文本渲染防 XSS；回复触发 support_reply 说明', async () => {
    render(<ToastProvider><FeedbackPage /></ToastProvider>);
    await screen.findByTestId('feedback-table');
    expect(m.request).toHaveBeenCalledWith('/api/admin/feedback?page=1&pageSize=20');
    expect(screen.getByTestId(`feedback-row-${'11111111-1111-4111-8111-111111111111'}`)).toHaveTextContent('小波');
    expect(document.body.textContent).not.toMatch(/telegramId/i);

    fireEvent.change(screen.getByTestId('feedback-status-filter'), { target: { value: 'open' } });
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/feedback?page=1&pageSize=20&status=open'),
    );
    expect(screen.queryByTestId('feedback-row-ticket-replied')).not.toBeInTheDocument();
    expect(screen.getByTestId('feedback-row-status-11111111-1111-4111-8111-111111111111')).toHaveTextContent('待处理');

    fireEvent.click(screen.getByTestId('feedback-view-11111111-1111-4111-8111-111111111111'));
    const detail = await screen.findByTestId('feedback-detail');
    const bodyEl = within(detail).getByTestId('feedback-detail-body');
    expect(bodyEl.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(bodyEl.textContent).toContain('<script>window.__fbAdminXss=1</script>');
    expect(detail.querySelectorAll('img')).toHaveLength(0);
    expect(detail.querySelectorAll('script')).toHaveLength(0);
    expect((window as unknown as { __fbAdminXss?: number }).__fbAdminXss).toBeUndefined();

    // 空回复不发请求
    const writesBefore = writes().length;
    fireEvent.click(screen.getByTestId('feedback-reply-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('请输入回复内容');
    expect(writes().length).toBe(writesBefore);

    const replyText = '<script>window.__fbReplyXss=1</script> 已处理';
    fireEvent.change(screen.getByTestId('feedback-reply-input'), { target: { value: replyText } });
    fireEvent.click(screen.getByTestId('feedback-reply-submit'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith(
        '/api/admin/feedback/11111111-1111-4111-8111-111111111111',
        { method: 'PATCH', body: { reply: replyText } },
      ),
    );
    expect(await screen.findByText('已回复该反馈，并向用户写入 support_reply 站内通知')).toBeInTheDocument();
    const replyEl = await screen.findByTestId('feedback-detail-reply-reply-new');
    expect(replyEl.textContent).toContain('<script>window.__fbReplyXss=1</script> 已处理');
    expect(replyEl.querySelectorAll('script')).toHaveLength(0);
    expect((window as unknown as { __fbReplyXss?: number }).__fbReplyXss).toBeUndefined();
    expect(screen.getByTestId('feedback-detail-status')).toHaveTextContent('已回复');
  });

  it('状态更新：仅 PATCH { status } 并更新展示', async () => {
    render(<ToastProvider><FeedbackPage /></ToastProvider>);
    await screen.findByTestId('feedback-table');
    fireEvent.click(screen.getByTestId('feedback-view-11111111-1111-4111-8111-111111111111'));
    await screen.findByTestId('feedback-detail');
    expect(screen.getByTestId('feedback-status-save')).toBeDisabled();
    fireEvent.change(screen.getByTestId('feedback-status-select'), { target: { value: 'closed' } });
    fireEvent.click(screen.getByTestId('feedback-status-save'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith(
        '/api/admin/feedback/11111111-1111-4111-8111-111111111111',
        { method: 'PATCH', body: { status: 'closed' } },
      ),
    );
    expect(await screen.findByTestId('feedback-detail-status')).toHaveTextContent('已关闭');
  });

  it('错误码：FEEDBACK_NOT_FOUND 在详情内提示；FEATURE_DISABLED 显示未开启说明', async () => {
    patchError = new ApiError(404, 'FEEDBACK_NOT_FOUND');
    render(<ToastProvider><FeedbackPage /></ToastProvider>);
    await screen.findByTestId('feedback-table');
    fireEvent.click(screen.getByTestId('feedback-view-11111111-1111-4111-8111-111111111111'));
    await screen.findByTestId('feedback-detail');
    fireEvent.change(screen.getByTestId('feedback-reply-input'), { target: { value: '回复' } });
    fireEvent.click(screen.getByTestId('feedback-reply-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('未找到该反馈工单');

    cleanup();
    m.request.mockRejectedValue(new ApiError(403, 'FEATURE_DISABLED'));
    render(<ToastProvider><FeedbackPage /></ToastProvider>);
    expect(await screen.findByText('反馈处理未开启')).toBeInTheDocument();
    expect(screen.getByText(/v05\.feedback/)).toBeInTheDocument();
  });

  it('viewer 只读：可看列表与详情，但没有回复框/状态保存，仅 GET 请求', async () => {
    m.role = 'viewer';
    render(<ToastProvider><FeedbackPage /></ToastProvider>);
    await screen.findByTestId('feedback-table');
    expect(screen.getByTestId('feedback-readonly-notice')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('feedback-view-ticket-replied'));
    const detail = await screen.findByTestId('feedback-detail');
    const replyEl = within(detail).getByTestId('feedback-detail-reply-reply-1');
    expect(replyEl.textContent).toContain('<script>window.__fbReplyXss=1</script>');
    expect(replyEl.querySelectorAll('script')).toHaveLength(0);
    expect(screen.queryByTestId('feedback-reply-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('feedback-reply-submit')).not.toBeInTheDocument();
    expect(screen.queryByTestId('feedback-status-save')).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    expect(m.request.mock.calls.every((call) => !call[1] || !call[1].method || call[1].method === 'GET')).toBe(true);
  });
});
