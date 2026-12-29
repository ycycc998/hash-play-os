// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GrowthPage, funnelRangeDays, validateFunnelRange } from '@admin/pages/GrowthPage';
import { ApiError } from '@admin/lib/api';

const m = vi.hoisted(() => ({ request: vi.fn(), role: 'viewer' }));
vi.mock('@admin/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({ request: m.request, admin: { role: m.role } }),
}));

const funnel = {
  from: '2026-12-23',
  to: '2026-12-29',
  days: 7,
  timezone: 'Asia/Phnom_Penh',
  windows: [
    { name: 'landing_view', count: 12 },
    { name: 'auth_success', count: 9 },
    { name: 'invite_bound', count: 5 },
    { name: 'activation_first', count: 3 },
    { name: 'share_click', count: 4 },
  ],
  byChannel: [
    { shareChannel: 'dm', opens: 2, signups: 4, activations: 2, activationRate: 50 },
    { shareChannel: 'group', opens: 10, signups: 1, activations: 1, activationRate: 100 },
    { shareChannel: 'other', opens: 0, signups: 0, activations: 0, activationRate: 0 },
  ],
  unattributedSignups: 0,
  rewards: { granted: 2, pendingReview: 1, reversed: 0, denied: 1 },
  generatedAt: '2026-12-29T05:00:00.000Z',
};

beforeEach(() => {
  vi.resetAllMocks();
  m.role = 'viewer';
  m.request.mockResolvedValue(funnel);
});

afterEach(cleanup);

describe('后台增长漏斗（G06 页面）', () => {
  it('首屏拉取漏斗接口（不带日期 = 默认最近 7 天），所有数字来自响应', async () => {
    render(<GrowthPage />);
    await screen.findByTestId('funnel-windows');
    expect(m.request).toHaveBeenCalledWith('/api/admin/analytics/funnel');
    expect(screen.getByTestId('funnel-range')).toHaveTextContent('2026-12-23 ~ 2026-12-29');
    expect(screen.getByTestId('funnel-range')).toHaveTextContent('7 天');
    expect(screen.getByTestId('funnel-window-landing_view')).toHaveTextContent('12');
    expect(screen.getByTestId('funnel-window-auth_success')).toHaveTextContent('9');
    expect(screen.getByTestId('funnel-window-activation_first')).toHaveTextContent('3');
    expect(screen.getByTestId('funnel-channel-dm')).toHaveTextContent('50%');
    expect(screen.getByTestId('funnel-channel-group')).toHaveTextContent('100%');
    expect(screen.getByTestId('funnel-reward-granted')).toHaveTextContent('2');
    expect(screen.getByTestId('funnel-reward-pending')).toHaveTextContent('1');
    expect(screen.getByTestId('funnel-reward-denied')).toHaveTextContent('1');
  });

  it('空库全 0：如实显示 0，不显示占位示例数字', async () => {
    m.request.mockResolvedValue({
      ...funnel,
      windows: funnel.windows.map((w) => ({ ...w, count: 0 })),
      byChannel: [{ shareChannel: 'dm', opens: 0, signups: 0, activations: 0, activationRate: 0 }],
      unattributedSignups: 0,
      rewards: { granted: 0, pendingReview: 0, reversed: 0, denied: 0 },
    });
    render(<GrowthPage />);
    await screen.findByTestId('funnel-windows');
    for (const name of ['landing_view', 'auth_success', 'invite_bound', 'activation_first', 'share_click']) {
      expect(screen.getByTestId(`funnel-window-${name}`)).toHaveTextContent('0');
    }
    expect(screen.getByTestId('funnel-reward-granted')).toHaveTextContent('0');
    expect(screen.getByTestId('funnel-unattributed')).toHaveTextContent('0');
  });

  it('按日期查询：参数拼进请求 URL；清空后重置为默认', async () => {
    render(<GrowthPage />);
    await screen.findByTestId('funnel-windows');

    fireEvent.change(screen.getByLabelText('开始日期（含）'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('结束日期（含）'), { target: { value: '2026-12-10' } });
    fireEvent.click(screen.getByRole('button', { name: /查询/ }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/analytics/funnel?from=2026-12-01&to=2026-12-10'),
    );

    fireEvent.click(screen.getByRole('button', { name: /重置为最近 7 天/ }));
    await waitFor(() => expect(m.request).toHaveBeenLastCalledWith('/api/admin/analytics/funnel'));
    expect(screen.getByLabelText('开始日期（含）')).toHaveValue('');
  });

  it('前端预校验：结束早于开始 / 超过 90 天 → 提示且不发请求', async () => {
    render(<GrowthPage />);
    await screen.findByTestId('funnel-windows');
    const before = m.request.mock.calls.length;

    fireEvent.change(screen.getByLabelText('开始日期（含）'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('结束日期（含）'), { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: /查询/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('开始日期不能晚于结束日期');
    expect(m.request.mock.calls.length).toBe(before);

    fireEvent.change(screen.getByLabelText('开始日期（含）'), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByLabelText('结束日期（含）'), { target: { value: '2026-06-01' } });
    fireEvent.click(screen.getByRole('button', { name: /查询/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('时间跨度不能超过 90 天');
    expect(m.request.mock.calls.length).toBe(before);

    // 合法范围通过：边界 90 天整可以
    fireEvent.change(screen.getByLabelText('开始日期（含）'), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByLabelText('结束日期（含）'), { target: { value: '2026-03-31' } });
    fireEvent.click(screen.getByRole('button', { name: /查询/ }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/analytics/funnel?from=2026-01-01&to=2026-03-31'),
    );
  });

  it('开关关闭（403 FEATURE_DISABLED）：显示未开启说明，不渲染假数据', async () => {
    m.request.mockRejectedValue(new ApiError(403, 'FEATURE_DISABLED', 'Feature is disabled'));
    render(<GrowthPage />);
    expect(await screen.findByText('增长漏斗未开启')).toBeInTheDocument();
    expect(screen.getByText(/v05\.growth_funnel/)).toBeInTheDocument();
    expect(screen.queryByTestId('funnel-windows')).toBeNull();
  });

  it('查询 400：显示范围无效提示', async () => {
    m.request.mockRejectedValueOnce(new ApiError(400, 'VALIDATION_ERROR', 'bad range'));
    render(<GrowthPage />);
    expect(await screen.findByText(/查询范围无效/)).toBeInTheDocument();
  });

  it('viewer 只读：页面上只有查询/重置/刷新，没有写操作按钮', async () => {
    render(<GrowthPage />);
    await screen.findByTestId('funnel-windows');
    const buttons = screen.getAllByRole('button').map((b) => b.textContent?.trim());
    expect(buttons.every((label) => label === '刷新' || label === '查询' || label === '重置为最近 7 天')).toBe(true);
    // 该页面不发任何非 GET 请求
    expect(m.request.mock.calls.every(([, options]) => !options || !options.method || options.method === 'GET')).toBe(true);
  });

  it('漏斗中文案不含资金/提现类禁用词', async () => {
    render(<GrowthPage />);
    await screen.findByTestId('funnel-windows');
    expect(document.body.textContent ?? '').not.toMatch(/提现|充值|投注|下注|赔率|现金/);
  });

  it('validateFunnelRange 与 funnelRangeDays 边界', () => {
    expect(funnelRangeDays('2026-12-23', '2026-12-29')).toBe(7);
    expect(funnelRangeDays('2026-12-29', '2026-12-29')).toBe(1);
    expect(validateFunnelRange('', '')).toBeNull();
    expect(validateFunnelRange('2026-12-29', '2026-12-29')).toBeNull();
    expect(validateFunnelRange('2026-12-30', '2026-12-29')).toContain('不能晚于');
    expect(validateFunnelRange('2026-01-01', '2026-03-31')).toBeNull(); // 90 天整
    expect(validateFunnelRange('2026-01-01', '2026-04-01')).toContain('不能超过 90 天');
    expect(validateFunnelRange('2026/01/01', '')).toContain('YYYY-MM-DD');
  });
});
