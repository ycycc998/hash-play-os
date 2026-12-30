// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  SupportFaqResponse,
  SupportTicketItem,
  SupportTicketMessageItem,
} from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { MePage } from '@web/pages/MePage';
import { SupportPage } from '@web/pages/SupportPage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';
import zh from '@web/i18n/locales/zh';
import en from '@web/i18n/locales/en';

const m = vi.hoisted(() => ({
  request: vi.fn(),
  auth: {} as Record<string, unknown>,
  flags: [] as string[],
}));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ ...m.auth, request: m.request }),
}));

const FLAG = 'v10.support';
const ALL_KEYS = [
  'v04.achievements',
  'v04.rewards',
  'v05.campaigns',
  'v05.feedback',
  'v10.games.duel',
  'v10.team_challenge',
  'v10.hash_stages',
  'v10.explore_chest',
  'v10.support',
] as const;

function flagsOn(keys: string[]) {
  return { items: ALL_KEYS.map((key) => ({ key, enabled: keys.includes(key) })) };
}

const FAQ: SupportFaqResponse = {
  items: [
    {
      code: 'account_login',
      questionKey: 'support.faq.account_login.question',
      answerKey: 'support.faq.account_login.answer',
    },
    {
      code: 'invite_binding',
      questionKey: 'support.faq.invite_binding.question',
      answerKey: 'support.faq.invite_binding.answer',
    },
  ],
};

const XSS_USER = '<img src=x onerror="alert(1)"><script>window.__spXss=1</script> 无法登录';
const XSS_ADMIN = '<script>window.__spReplyXss=1</script><b>已处理</b>';

function makeMessage(overrides: Partial<SupportTicketMessageItem> = {}): SupportTicketMessageItem {
  return {
    id: 'm1',
    ticketId: 't1',
    senderType: 'user',
    senderId: 'u1',
    body: XSS_USER,
    createdAt: '2026-12-31T01:00:00.000Z',
    ...overrides,
  };
}

function makeTicket(overrides: Partial<SupportTicketItem> = {}): SupportTicketItem {
  return {
    id: 't1',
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

function mount(path = '/support') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/support" element={<SupportPage />} />
            <Route path="/me" element={<MePage />} />
          </Routes>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

function businessCalls() {
  return m.request.mock.calls.filter((call) => call[0] !== '/api/features');
}

let tickets: SupportTicketItem[];

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  m.flags = [FLAG];
  m.auth = {
    status: 'authenticated',
    user: {
      id: 'user-1',
      displayName: 'Alice',
      username: 'alice',
      languageCode: 'zh',
      notifyOptIn: true,
    },
    invite: null,
    sessionVersion: 0,
    updateUser: vi.fn(),
    refreshMe: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn(),
  };
  tickets = [makeTicket()];
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path === '/api/features') return flagsOn(m.flags);
    if (path === '/api/support/faq') return FAQ;
    if (path === '/api/support/tickets' && (!options || !options.method || options.method === 'GET')) {
      return { items: tickets.map((ticket) => ({ ...ticket })) };
    }
    if (path === '/api/support/tickets' && options?.method === 'POST') {
      const body = options.body as { body: string; category: SupportTicketItem['category'] };
      const created = makeTicket({
        id: 't-new',
        body: body.body,
        category: body.category,
        messages: [makeMessage({ id: 'm-new', ticketId: 't-new', body: body.body })],
      });
      tickets = [created, ...tickets];
      return { ticket: created };
    }
    if (path.startsWith('/api/support/tickets/') && path.endsWith('/messages') && options?.method === 'POST') {
      const id = path.split('/')[4]!;
      const body = options.body as { body: string };
      const ticket = tickets.find((item) => item.id === id)!;
      const message = makeMessage({ id: 'm-added', ticketId: id, body: body.body });
      const updated = { ...ticket, messages: [...ticket.messages, message] };
      tickets = tickets.map((item) => (item.id === id ? updated : item));
      return { ticket: updated, message };
    }
    if (path.startsWith('/api/support/tickets/') && path.endsWith('/rate') && options?.method === 'POST') {
      const id = path.split('/')[4]!;
      const body = options.body as { rating: number };
      const updated = { ...tickets.find((item) => item.id === id)!, rating: body.rating };
      tickets = tickets.map((item) => (item.id === id ? updated : item));
      return { ticket: updated };
    }
    if (path.startsWith('/api/support/tickets/') && (!options || !options.method || options.method === 'GET')) {
      const id = path.split('/')[4]!;
      return { ticket: tickets.find((item) => item.id === id)! };
    }
    throw new Error(`Unexpected request ${path}`);
  });
});

afterEach(cleanup);

describe('V1.0 M4-F10 Mini App 客服中心（v10.support）', () => {
  it('flag 关闭：显示暂未开放且零业务请求', async () => {
    m.flags = [];
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([]);
      throw new Error(`Unexpected request ${path}`);
    });
    mount();
    expect(await screen.findByText('该功能暂未开放')).toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/features']);
  });

  it('读取 FAQ 与我的工单：FAQ key 渲染、状态/分类/优先级展示，空工单显示 0', async () => {
    mount();
    const faq = await screen.findByTestId('support-faq');
    expect(within(faq).getByText('无法登录或提示登录失效怎么办？')).toBeInTheDocument();
    expect(within(faq).getByText(/@hashtoy_bot/)).toBeInTheDocument();
    const ticket = screen.getByTestId('support-ticket-t1');
    expect(within(ticket).getByTestId('support-ticket-status-t1')).toHaveTextContent('待处理');
    expect(within(ticket).getByText('账号登录')).toBeInTheDocument();
    expect(within(ticket).getByText('普通')).toBeInTheDocument();
    expect(m.request).toHaveBeenCalledWith('/api/support/faq');
    expect(m.request).toHaveBeenCalledWith('/api/support/tickets');
    cleanup();

    tickets = [];
    mount();
    expect(await screen.findByText('暂无客服工单（0）')).toBeInTheDocument();
  });

  it('纯文本渲染防 XSS：消息中的脚本/图片标签只作为文本展示', async () => {
    mount();
    const detail = await (async () => {
      fireEvent.click(await screen.findByTestId('support-ticket-t1'));
      return screen.findByTestId('support-detail');
    })();
    const message = within(detail).getByTestId('support-message-m1');
    expect(message.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(message.textContent).toContain('<script>window.__spXss=1</script>');
    expect(detail.querySelectorAll('img')).toHaveLength(0);
    expect(detail.querySelectorAll('script')).toHaveLength(0);
    expect((window as unknown as { __spXss?: number }).__spXss).toBeUndefined();
  });

  it('提交新工单：前端校验空/超长/控制字符不发请求；成功后清空并选中新工单', async () => {
    mount();
    await screen.findByTestId('support-tickets');
    const before = businessCalls().length;
    fireEvent.click(screen.getByTestId('support-submit'));
    expect(await screen.findByTestId('support-form-error')).toHaveTextContent('请输入内容');

    fireEvent.change(screen.getByTestId('support-body'), { target: { value: 'x'.repeat(1001) } });
    fireEvent.click(screen.getByTestId('support-submit'));
    expect(await screen.findByTestId('support-form-error')).toHaveTextContent('内容不能超过 1000 字');

    fireEvent.change(screen.getByTestId('support-body'), { target: { value: 'bad\u0000text' } });
    fireEvent.click(screen.getByTestId('support-submit'));
    expect(await screen.findByTestId('support-form-error')).toHaveTextContent('内容包含不支持的字符');
    expect(businessCalls().length).toBe(before);

    fireEvent.change(screen.getByTestId('support-category'), { target: { value: 'points' } });
    fireEvent.change(screen.getByTestId('support-body'), { target: { value: '  积分未到账  ' } });
    fireEvent.click(screen.getByTestId('support-submit'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/support/tickets', {
        method: 'POST',
        body: { body: '积分未到账', category: 'points' },
      }),
    );
    expect(await screen.findByTestId('support-detail')).toHaveTextContent('积分未到账');
    expect((screen.getByTestId('support-body') as HTMLTextAreaElement).value).toBe('');
    expect(screen.getByTestId('support-notice')).toHaveTextContent('工单已提交');
  });

  it('多轮消息与满意度评价：POST messages 更新消息列表，POST rate 更新评分', async () => {
    mount();
    fireEvent.click(await screen.findByTestId('support-ticket-t1'));
    await screen.findByTestId('support-detail');
    const adminMsg = makeMessage({ id: 'm-admin', senderType: 'admin', senderId: 'admin-1', body: XSS_ADMIN });
    tickets = [
      makeTicket({ status: 'replied', messages: [makeMessage(), adminMsg] }),
    ];

    fireEvent.change(screen.getByTestId('support-message-input'), { target: { value: '  还是不行  ' } });
    fireEvent.click(screen.getByTestId('support-message-send'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/support/tickets/t1/messages', {
        method: 'POST',
        body: { body: '还是不行' },
      }),
    );
    const detail = screen.getByTestId('support-detail');
    expect(await within(detail).findByTestId('support-message-m-added')).toHaveTextContent('还是不行');
    expect((screen.getByTestId('support-message-input') as HTMLTextAreaElement).value).toBe('');

    fireEvent.change(screen.getByTestId('support-rating-select'), { target: { value: '5' } });
    fireEvent.click(screen.getByTestId('support-rate-submit'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/support/tickets/t1/rate', {
        method: 'POST',
        body: { rating: 5 },
      }),
    );
    expect(await screen.findByTestId('support-detail-rating')).toHaveTextContent('我的评价：5 / 5');
  });

  it('关闭的工单不显示追加消息表单并给出提示', async () => {
    tickets = [makeTicket({ status: 'closed', messages: [makeMessage(), makeMessage({ id: 'm-admin', senderType: 'admin', body: '已解决' })] })];
    mount();
    fireEvent.click(await screen.findByTestId('support-ticket-t1'));
    await screen.findByTestId('support-detail');
    expect(screen.getByTestId('support-closed-hint')).toHaveTextContent('该工单已关闭');
    expect(screen.queryByTestId('support-message-form')).not.toBeInTheDocument();
    // 但可以评价
    expect(screen.getByTestId('support-rate-submit')).toBeInTheDocument();
  });

  it('错误码映射：RATE_LIMITED / TICKET_CLOSED（并重取工单）/ 读取失败 FEATURE_DISABLED', async () => {
    const base = m.request.getMockImplementation()!;
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/support/tickets' && options?.method === 'POST') {
        throw new ApiError(429, 'RATE_LIMITED');
      }
      return base(path, options);
    });
    mount();
    await screen.findByTestId('support-tickets');
    fireEvent.change(screen.getByTestId('support-body'), { target: { value: '重复提交' } });
    fireEvent.click(screen.getByTestId('support-submit'));
    expect(await screen.findByTestId('support-error')).toHaveTextContent('操作过于频繁，请稍后再试');
    cleanup();

    // 追加消息遇 TICKET_CLOSED：提示并重取真实工单状态
    let detailCalls = 0;
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn(m.flags);
      if (path === '/api/support/faq') return FAQ;
      if (path === '/api/support/tickets' && (!options || !options.method || options.method === 'GET')) {
        return { items: [makeTicket()] };
      }
      if (path === '/api/support/tickets/t1/messages' && options?.method === 'POST') {
        throw new ApiError(409, 'TICKET_CLOSED');
      }
      if (path === '/api/support/tickets/t1') {
        detailCalls += 1;
        return { ticket: makeTicket({ status: 'closed' }) };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mount();
    fireEvent.click(await screen.findByTestId('support-ticket-t1'));
    await screen.findByTestId('support-detail');
    fireEvent.change(screen.getByTestId('support-message-input'), { target: { value: '补充' } });
    fireEvent.click(screen.getByTestId('support-message-send'));
    expect(await screen.findByTestId('support-error')).toHaveTextContent('该工单已关闭');
    await waitFor(() => expect(detailCalls).toBe(1));
    expect(await screen.findByTestId('support-detail-status')).toHaveTextContent('已关闭');
    cleanup();

    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      throw new ApiError(403, 'FEATURE_DISABLED');
    });
    mount();
    await screen.findByRole('button', { name: '重试' });
    expect(screen.getByText('该功能暂未开放')).toBeInTheDocument();
  });

  it('「我的」入口按 v10.support 开关显示/隐藏', async () => {
    const view = mount('/me');
    expect(await screen.findByTestId('me-link-support')).toHaveAttribute('href', '/support');
    view.unmount();

    m.flags = [];
    mount('/me');
    await waitFor(() => expect(m.request).toHaveBeenCalledWith('/api/features'));
    expect(screen.queryByTestId('me-link-support')).not.toBeInTheDocument();
  });

  it('客服文案中英 key 对齐且无禁词', () => {
    function keys(x: object, p = ''): string[] {
      return Object.entries(x).flatMap(([k, v]) =>
        typeof v === 'object' && v !== null ? keys(v, p + k + '.') : [p + k],
      );
    }
    expect(keys(zh.support)).toEqual(keys(en.support));
    expect(JSON.stringify(zh.support)).not.toMatch(/投注|赔率|奖金|下注|押注|赌注|充值|提现|返现|返佣|转账/);
    expect(JSON.stringify(en.support)).not.toMatch(
      /\b(odds|bet|betting|wager|stake|deposit|withdraw|prize|jackpot|purchase|buy)\b/i,
    );
    expect(zh.support.plainTextHint).toContain('纯文本');
  });
});
