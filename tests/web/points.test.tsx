// @vitest-environment jsdom
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PointsPage, PointsBalance, TasksPage } from '@web/pages/PointsPage';
import { ToastProvider } from '@web/components/ui/toast';
import i18n from '@web/i18n';
import { ApiError } from '@web/lib/api';
import zh from '@web/i18n/locales/zh';
import en from '@web/i18n/locales/en';
const m = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@web/contexts/AuthContext', () => ({ useAuth: () => ({ request: m.request }) }));
const points = { hp: 37, xp: 150, level: 2, nextLevelXp: 300, progressPercent: 25, todayEarned: { hp: 2, xp: 10 } };
const task = (code: string, kind: string, claimable: boolean) => ({ code, kind, claimable, claimed: false, enabled: true, nameKey: `tasks.${code}.name`, descriptionKey: `tasks.${code}.desc`, progress: claimable ? 1 : 0, target: 1, rewardHp: 2, rewardXp: 10 });
const tasks = { items: [task('newbie_first_game', 'newbie', false), task('daily_signin', 'daily', true)], periodKey: '2026-12-29', timezone: 'Asia/Phnom_Penh' };
function mount(x: React.ReactNode) {
  return render(<ToastProvider>
    <MemoryRouter>{x}</MemoryRouter>
  </ToastProvider>);
}
beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  m.request.mockImplementation(async (p: string) => p.includes('history') ? { items: [], total: 0, page: 1, pageSize: 20 } : p === '/api/tasks' ? tasks : points);
});
afterEach(cleanup);
it('真实积分、等级阈值、进度和空明细', async () => {
  mount(<PointsPage />);
  expect(await screen.findByText('37 HP')).toBeInTheDocument();
  expect(screen.getByText('150 XP')).toBeInTheDocument();
  expect(screen.getByRole('progressbar')).toHaveAttribute('value', '25');
  expect(await screen.findByText('暂无积分记录')).toBeInTheDocument();
  expect(screen.getByText('100 → 300 XP · 25%')).toBeInTheDocument();
});
it('满级与零积分', () => {
  mount(<PointsBalance data={{ ...points, hp: 0, xp: 5500, level: 10, nextLevelXp: null, progressPercent: 100 }} />);
  expect(screen.getByText('已满级')).toBeInTheDocument();
  expect(screen.getByText('0 HP')).toBeInTheDocument();
});
it('明细带符号、翻页和来源映射', async () => {
  m.request.mockImplementation(async (p: string) => p.includes('history') ? { items: p.includes('page=1') ? [{ id: '1', currency: 'HP', delta: -2, reason: 'game_complete', createdAt: '2026-12-29' }] : [], total: 21, pageSize: 20 } : points);
  mount(<PointsPage />);
  expect(await screen.findByText('-2 HP')).toBeInTheDocument();
  expect(screen.getByText('完成免费挑战')).toBeInTheDocument();
  fireEvent.click(screen.getByText('下一页'));
  expect(await screen.findByText('暂无积分记录')).toBeInTheDocument();
});
it('两组任务、每日签到、仅可领取显示按钮并刷新真实积分', async () => {
  let claimed = false;
  m.request.mockImplementation(async (p: string, o?: {
    method: string;
  }) => {
    if (o?.method === 'POST') {
      claimed = true;
      return { task: { ...tasks.items[1], claimed: true, claimable: false }, points: { ...points, hp: 39 }, granted: { hp: 2, xp: 10 } };
    } return p === '/api/tasks' ? { ...tasks, items: tasks.items.map(x => x.code === 'daily_signin' && claimed ? { ...x, claimed: true, claimable: false } : x) } : { ...points, hp: claimed ? 39 : 37 };
  });
  mount(<TasksPage />);
  await screen.findByText('每日签到');
  expect(screen.getByText('新手任务')).toBeInTheDocument();
  expect(screen.getByText('每日任务')).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: '领取' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: '领取' }));
  expect(await screen.findByText('已获得 +2 HP +10 XP')).toBeInTheDocument();
  await screen.findByText('39 HP');
  expect(screen.queryByRole('button', { name: '领取' })).not.toBeInTheDocument();
  expect(m.request.mock.calls.filter(c => c[0] === '/api/tasks')).toHaveLength(2);
});
it.each([['TASK_ALREADY_CLAIMED', '该任务奖励已领取'], ['TASK_NOT_COMPLETED', '尚未达到领取条件'], ['TASK_DISABLED', '该任务暂未开放'], ['TASK_NOT_FOUND', '未找到该任务']])('领取错误 %s', async (code, text) => {
  m.request.mockImplementation(async (p: string, o?: {
    method: string;
  }) => {
    if (o?.method === 'POST')
      throw new ApiError(400, code);
    return p === '/api/tasks' ? tasks : points;
  });
  mount(<TasksPage />);
  await screen.findByText('每日签到');
  fireEvent.click(screen.getByRole('button', { name: '领取' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(text);
});
it('中英新 key 一致且没有禁词', () => {
  function keys(x: object, p = ''): string[] {
    return Object.entries(x).flatMap(([k, v]) => typeof v === 'object' ? keys(v, p + k + '.') : [p + k]);
  } expect(keys(zh.points)).toEqual(keys(en.points));
  expect(JSON.stringify(zh.points)).not.toMatch(/提现|兑换现金|充值|下注|赔率/);
});
it('每日挑战显示真实 2/3 进度，停用任务不可领取，英文可用', async () => {
  await i18n.changeLanguage('en');
  m.request.mockImplementation(async (p: string) => p === '/api/tasks' ? { ...tasks, items: [{ ...task('daily_play_3', 'daily', false), progress: 2, target: 3 }, { ...task('daily_signin', 'daily', true), enabled: false }] } : points);
  mount(<TasksPage />);
  expect(await screen.findByText('3 free daily challenges')).toBeInTheDocument();
  expect(screen.getByText('2/3 · Not completed')).toBeInTheDocument();
  expect(screen.getByText('1/1 · Unavailable')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Claim' })).not.toBeInTheDocument();
});
it('用户端与管理端源码均无禁词', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const scan = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(x => x.isDirectory() ? scan(join(dir, x.name)) : /\.(tsx?|css)$/.test(x.name) ? [join(dir, x.name)] : []);
  for (const file of [...scan('apps/web/src'), ...scan('apps/admin/src')]) expect(readFileSync(file, 'utf8'), file).not.toMatch(/提现|兑换现金|充值|下注|赔率/);
});
