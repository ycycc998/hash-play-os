// @vitest-environment jsdom
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { PointsPage, TasksPage, pointMessages } from '@admin/pages/PointsPage';
const m = vi.hoisted(() => ({ request: vi.fn(), role: 'operator' }));
vi.mock('@admin/contexts/AdminAuthContext', () => ({ useAdminAuth: () => ({ request: m.request, admin: { role: m.role } }) }));
const overview = { accountCount: 7, totalHpGranted: 31, totalXpGranted: 42, totalHpBalance: 30, totalXp: 42, todayHpGranted: 2, todayXpGranted: 10 };
const task = { code: 'daily_signin', name: '每日签到', enabled: true, rewardHp: 2, rewardXp: 10, claimCount: 12, todayClaimCount: 3 };
beforeEach(() => {
  vi.resetAllMocks();
  m.role = 'operator';
  m.request.mockImplementation(async (p: string) => p.includes('overview') ? overview : p.includes('ledger') ? { items: [], pageSize: 20, total: 0 } : { items: [task] });
});
afterEach(cleanup);
it('概览来自接口、账本空状态和精确筛选', async () => {
  render(<PointsPage />);
  await screen.findByText('31');
  expect(screen.getByText('7')).toBeInTheDocument();
  expect(screen.getByText('暂无记录')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: '用户 ID' }), { target: { value: 'user-exact' } });
  fireEvent.change(screen.getByRole('combobox', { name: '币种' }), { target: { value: 'XP' } });
  fireEvent.click(screen.getByText('查询'));
  await waitFor(() => expect(m.request.mock.calls.some(c => c[0].includes('userId=user-exact&currency=XP'))).toBe(true));
});
it('viewer 无调整表单与任务开关', async () => {
  m.role = 'viewer';
  const v = render(<PointsPage />);
  await screen.findByText('31');
  expect(screen.queryByText('调整积分')).not.toBeInTheDocument();
  v.unmount();
  render(<TasksPage />);
  await screen.findByText('每日签到');
  expect(screen.queryByRole('button', { name: '停用 每日签到' })).not.toBeInTheDocument();
});
it('调整必填、整数及 XP 校验，确认前不发请求', async () => {
  render(<PointsPage />);
  fireEvent.click(screen.getByRole('button', { name: '调整积分' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('非零安全整数');
  for (const [key, value] of [['userId', 'u1'], ['reason', '人工修正'], ['delta', '-2']])
    fireEvent.change(screen.getByLabelText(`adjust-${key}`), { target: { value } });
  fireEvent.change(screen.getByLabelText('adjust-currency'), { target: { value: 'XP' } });
  fireEvent.click(screen.getByRole('button', { name: '调整积分' }));
  expect(screen.getByRole('alert')).toHaveTextContent('只增不减');
  fireEvent.change(screen.getByLabelText('adjust-currency'), { target: { value: 'HP' } });
  fireEvent.click(screen.getByRole('button', { name: '调整积分' }));
  expect(await screen.findByRole('dialog')).toHaveTextContent('u1 · -2 HP · 人工修正');
  expect(m.request.mock.calls.some(c => c[1]?.method === 'POST')).toBe(false);
  fireEvent.click(screen.getByText('确认更改'));
  expect(await screen.findByText('调整成功')).toBeInTheDocument();
  expect(m.request).toHaveBeenCalledWith('/api/admin/points/adjust', expect.objectContaining({ method: 'POST', body: expect.objectContaining({ userId: 'u1', delta: -2 }) }));
});
it('任务真实领取数、开关二次确认与 PATCH', async () => {
  render(<TasksPage />);
  await screen.findByText('每日签到');
  expect(screen.getByText('累计领取 12 · 今日领取 3')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '停用 每日签到' }));
  expect(m.request.mock.calls.some(c => c[1]?.method === 'PATCH')).toBe(false);
  fireEvent.click(screen.getByText('确认更改'));
  await waitFor(() => expect(m.request).toHaveBeenCalledWith('/api/admin/tasks/daily_signin', { method: 'PATCH', body: { enabled: false } }));
});
it('中英 key 对齐和禁词', () => {
  expect(Object.keys(pointMessages.zh)).toEqual(Object.keys(pointMessages.en));
  expect(JSON.stringify(pointMessages)).not.toMatch(/提现|兑换现金|充值|下注|赔率/);
});
it('账本分页保留过滤且显示真实正负数', async () => {
  m.request.mockImplementation(async (p: string) => p.includes('overview') ? overview : { items: [{ id: 'a', userId: 'u1', currency: 'HP', delta: -7, reason: 'audit', createdAt: '2026-12-29' }], pageSize: 20, total: 21 });
  render(<PointsPage />);
  await screen.findByText('-7');
  fireEvent.click(screen.getByText('下一页'));
  await waitFor(() => expect(m.request.mock.calls.some(c => c[0].includes('page=2&pageSize=20'))).toBe(true));
});
it.each([['INSUFFICIENT_POINTS', '娱乐积分余额不足'], ['XP_DECREASE_NOT_ALLOWED', '成长经验只增不减'], ['INVALID_POINT_DELTA', '积分变动数值无效']])('后台调整映射 %s 并保留确认框', async (code, text) => {
  m.request.mockImplementation(async (p: string, o?: {
    method: string;
  }) => {
    if (o?.method === 'POST')
      throw { code };
    return p.includes('overview') ? overview : { items: [], pageSize: 20, total: 0 };
  });
  render(<PointsPage />);
  for (const [key, value] of [['userId', 'u1'], ['reason', '原因'], ['delta', '2']])
    fireEvent.change(screen.getByLabelText(`adjust-${key}`), { target: { value } });
  fireEvent.click(screen.getByRole('button', { name: '调整积分' }));
  fireEvent.click(screen.getByText('确认更改'));
  await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent(text));
});
