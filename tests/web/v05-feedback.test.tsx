// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { FeedbackTicketItem } from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { FeedbackPage } from '@web/pages/FeedbackPage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';

const m = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ status: 'authenticated', user: { id: 'user-1' }, request: m.request }),
}));

const FLAG = 'v05.feedback';

function flagsOn(keys: string[]) {
  return {
    items: ['v04.achievements', 'v04.rewards', 'v05.campaigns', 'v05.feedback'].map((key) => ({
      key,
      enabled: keys.includes(key),
    })),
  };
}

const XSS_BODY = '<img src=x onerror="alert(1)"><script>window.__xss=1</script> 我的问题';
const XSS_REPLY = '<b onmouseover="alert(2)">已处理</b>';

function makeTicket(overrides: Partial<FeedbackTicketItem> = {}): FeedbackTicketItem {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    body: '反馈内容',
    status: 'open',
    createdAt: '2026-12-29T02:00:00.000Z',
    updatedAt: '2026-12-29T02:00:00.000Z',
    replies: [],
    ...overrides,
  };
}

function businessCalls() {
  return m.request.mock.calls.filter((call) => call[0] !== '/api/features');
}

function mount() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/feedback']}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/feedback" element={<FeedbackPage />} />
          </Routes>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

let tickets: FeedbackTicketItem[] = [];

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  tickets = [
    makeTicket({
      id: 'ticket-xss',
      body: XSS_BODY,
      status: 'replied',
      replies: [
        {
          id: 'reply-1',
          ticketId: 'ticket-xss',
          adminId: 'admin-1',
          body: XSS_REPLY,
          createdAt: '2026-12-29T03:00:00.000Z',
        },
      ],
    }),
  ];
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path === '/api/features') return flagsOn([FLAG]);
    if (path === '/api/feedback/me' && (!options || !options.method || options.method === 'GET')) {
      return { items: tickets.map((item) => ({ ...item })) };
    }
    if (path === '/api/feedback' && options?.method === 'POST') {
      const body = options.body as { body: string };
      const created = makeTicket({ id: 'ticket-new', body: body.body });
      tickets = [created, ...tickets];
      return { ticket: created };
    }
    throw new Error(`Unexpected request ${path}`);
  });
});

afterEach(cleanup);

describe('V0.5 Mini App 用户反馈页（M4-F06）', () => {
  it('flag 开启：加载历史反馈与回复，纯文本渲染防 XSS', async () => {
    mount();
    await screen.findByTestId('feedback-history');
    expect(m.request).toHaveBeenCalledWith('/api/feedback/me');
    const ticket = screen.getByTestId('feedback-ticket-ticket-xss');
    expect(within(ticket).getByTestId('feedback-status-ticket-xss')).toHaveTextContent('已回复');
    const body = within(ticket).getByTestId('feedback-body-ticket-xss');
    expect(body.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(body.textContent).toContain('<script>window.__xss=1</script>');
    expect(ticket.querySelectorAll('img')).toHaveLength(0);
    expect(ticket.querySelectorAll('script')).toHaveLength(0);
    expect(ticket.querySelectorAll('b')).toHaveLength(0);
    const reply = within(ticket).getByTestId('feedback-reply-reply-1');
    expect(reply.textContent).toContain('<b onmouseover="alert(2)">已处理</b>');
    expect(reply.querySelectorAll('b')).toHaveLength(0);
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });

  it('提交反馈：POST /api/feedback 纯文本，成功后清空输入并加入历史，防重复提交', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const base = m.request.getMockImplementation()!;
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/feedback' && options?.method === 'POST') await gate;
      return base(path, options);
    });
    mount();
    await screen.findByTestId('feedback-history');
    const input = screen.getByTestId('feedback-input');
    fireEvent.change(input, { target: { value: '  新建议：增加活动筛选  ' } });
    const submit = screen.getByTestId('feedback-submit');
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    fireEvent.click(submit);
    release();
    await waitFor(() =>
      expect(m.request.mock.calls.filter((call) => call[0] === '/api/feedback')).toHaveLength(1),
    );
    expect(m.request).toHaveBeenCalledWith('/api/feedback', {
      method: 'POST',
      body: { body: '新建议：增加活动筛选' },
    });
    expect(await screen.findByTestId('feedback-ticket-ticket-new')).toBeInTheDocument();
    expect(screen.getAllByText('反馈已提交，我们会尽快处理。').length).toBeGreaterThan(0);
    expect((input as HTMLTextAreaElement).value).toBe('');
    expect(await screen.findByTestId('feedback-ticket-ticket-new')).toHaveTextContent('新建议：增加活动筛选');
  });

  it('前端校验：空内容按钮禁用；超长与控制字符不发请求', async () => {
    mount();
    await screen.findByTestId('feedback-history');
    const before = businessCalls().length;
    const input = screen.getByTestId('feedback-input');
    expect(screen.getByTestId('feedback-submit')).toBeDisabled();
    fireEvent.change(input, { target: { value: '   ' } });
    expect(screen.getByTestId('feedback-submit')).toBeDisabled();

    fireEvent.change(input, { target: { value: 'a'.repeat(2001) } });
    fireEvent.click(screen.getByTestId('feedback-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('反馈内容不能超过 2000 字');

    fireEvent.change(input, { target: { value: 'bad\u0000text' } });
    fireEvent.click(screen.getByTestId('feedback-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('反馈内容包含不支持的字符');
    expect(businessCalls().length).toBe(before); // 未发出额外请求
  });

  it('提交限流 429 RATE_LIMITED：显示错误文案并保留输入', async () => {
    const base = m.request.getMockImplementation()!;
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/feedback' && options?.method === 'POST') {
        throw new ApiError(429, 'RATE_LIMITED');
      }
      return base(path, options);
    });
    mount();
    await screen.findByTestId('feedback-history');
    fireEvent.change(screen.getByTestId('feedback-input'), { target: { value: '重复反馈' } });
    fireEvent.click(screen.getByTestId('feedback-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('操作过于频繁，请稍后再试');
    expect((screen.getByTestId('feedback-input') as HTMLTextAreaElement).value).toBe('重复反馈');
  });

  it('空历史显示空态；状态标签覆盖 open/replied/closed', async () => {
    tickets = [];
    mount();
    expect(await screen.findByText('还没有反馈记录')).toBeInTheDocument();

    cleanup();
    tickets = [
      makeTicket({ id: 't-open', status: 'open', body: '待处理' }),
      makeTicket({ id: 't-closed', status: 'closed', body: '已关闭' }),
    ];
    mount();
    expect(await screen.findByTestId('feedback-status-t-open')).toHaveTextContent('待处理');
    expect(screen.getByTestId('feedback-status-t-closed')).toHaveTextContent('已关闭');
  });

  it('flag 关闭：不渲染表单与历史，不发任何业务请求', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([]);
      throw new Error(`Unexpected request ${path}`);
    });
    mount();
    expect(await screen.findByText('该功能暂未开放')).toBeInTheDocument();
    expect(screen.queryByTestId('feedback-input')).not.toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
  });
});
