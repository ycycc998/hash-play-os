// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MembershipPage } from '@admin/pages/MembershipPage';

const m = vi.hoisted(() => ({ request: vi.fn(), role: 'super_admin' as string, flags: [] as string[] }));
vi.mock('@admin/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({ request: m.request, admin: { id: 'a1', username: 'admin', role: m.role } }),
}));
vi.mock('@admin/contexts/AdminFeatureFlagsContext', () => ({
  useAdminFeatureFlags: () => ({ enabled: (key: string) => m.flags.includes(key), loading: false, failed: false, reload: () => {} }),
}));

const writes = () => m.request.mock.calls.filter((call) => call[1]?.method);

beforeEach(() => {
  vi.resetAllMocks();
  m.role = 'super_admin';
  m.flags = ['v10.membership'];
  m.request.mockImplementation(async (path: string) =>
    path === '/api/admin/membership/plans'
      ? { items: [{ code: 'plus', name: 'Plus', tier: 1, perks: {}, enabled: false }] }
      : { items: [] });
});
afterEach(cleanup);

describe('M4-F11 会员与订阅后台页', () => {
  it('开关关闭：仅占位、零请求', () => {
    m.flags = [];
    render(<MembershipPage />);
    expect(screen.getByTestId('membership-placeholder').textContent).toContain('需审批，默认关闭');
    expect(m.request).not.toHaveBeenCalled();
  });

  it('订阅开关关闭时不请求订单接口', async () => {
    render(<MembershipPage />);
    await screen.findByTestId('plan-plus');
    expect(screen.getByTestId('subscription-off')).toBeTruthy();
    expect(m.request.mock.calls.map((call) => call[0])).not.toContain('/api/admin/subscriptions/orders');
  });

  it.each(['viewer', 'operator'])('%s 只读', async (role) => {
    m.role = role;
    render(<MembershipPage />);
    expect(within(await screen.findByTestId('plan-plus')).queryByRole('button')).toBeNull();
    expect(screen.queryByRole('button', { name: '创建套餐' })).toBeNull();
    expect(screen.queryByRole('button', { name: '授予会员' })).toBeNull();
  });

  it('启用套餐须二次确认；取消不发请求', async () => {
    render(<MembershipPage />);
    fireEvent.click(within(await screen.findByTestId('plan-plus')).getByRole('button', { name: '启用' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '取消' }));
    expect(writes()).toHaveLength(0);
    fireEvent.click(within(screen.getByTestId('plan-plus')).getByRole('button', { name: '启用' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '确认' }));
    await waitFor(() => expect(writes()).toEqual([['/api/admin/membership/plans/plus', { method: 'PATCH', body: { enabled: true } }]]));
  });
});
