// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GamesPage } from '@admin/pages/GamesPage';
import { gameMessages } from '@admin/lib/game-i18n';
const mock = vi.hoisted(() => ({ request: vi.fn(), role: 'operator' }));
vi.mock('@admin/contexts/AdminAuthContext', () => ({ useAdminAuth: () => ({ request: mock.request, admin: { role: mock.role } }) }));
const game = { code: 'parity', name: '单双挑战', enabled: true, rounds: 12, hits: 6, rulesVersion: 1 };
beforeEach(() => {
  vi.clearAllMocks(); mock.role = 'operator'; mock.request.mockImplementation(async (path: string, options?: {
    method?: string;
  }) => options?.method === 'PATCH' ? { game: { ...game, enabled: false } } : path.includes('/rounds') ? { items: [], page: 1, pageSize: 20, total: 0 } : { items: [game] });
});
afterEach(cleanup);
it('模块统计与二次确认 PATCH，不能改单次结果', async () => { render(<GamesPage />); await screen.findByText('单双挑战'); expect(screen.getByText(/场次 12/)).toBeInTheDocument(); fireEvent.click(screen.getByRole('button', { name: '停用 单双挑战' })); expect(mock.request.mock.calls.filter(c => c[1]?.method === 'PATCH')).toHaveLength(0); fireEvent.click(screen.getByRole('button', { name: '确认更改' })); await waitFor(() => expect(mock.request).toHaveBeenCalledWith('/api/admin/games/parity', { method: 'PATCH', body: { enabled: false } })); expect(await screen.findByRole('button', { name: '启用 单双挑战' })).toBeInTheDocument(); expect(screen.queryByRole('textbox')).not.toBeInTheDocument(); });
it('viewer 不显示开关，仍可查看记录', async () => { mock.role = 'viewer'; render(<GamesPage />); await screen.findByText('单双挑战'); expect(screen.queryByRole('button', { name: '停用 单双挑战' })).not.toBeInTheDocument(); expect(await screen.findByText('暂无挑战记录')).toBeInTheDocument(); });
it('后台新文案中英 key 对齐，支持英文', async () => { expect(Object.keys(gameMessages.en)).toEqual(Object.keys(gameMessages.zh)); render(<GamesPage />); await screen.findByText('单双挑战'); fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'en' } }); expect(screen.getByText('Game management')).toBeInTheDocument(); });
it('后台记录分页并截断用户 ID', async () => { mock.request.mockImplementation(async (path: string) => path.includes('/rounds') ? { items: [{ id: 'r1', userId: '12345678-private-tail', gameCode: 'parity', option: 'even', roll: 42, hit: true, rulesVersion: 1, createdAt: '2026-12-29T00:00:00Z' }], page: 1, pageSize: 20, total: 21 } : { items: [game] }); render(<GamesPage />); await screen.findByText('12345678…'); expect(screen.queryByText('12345678-private-tail')).not.toBeInTheDocument(); fireEvent.click(screen.getByRole('button', { name: '下一页' })); await waitFor(() => expect(mock.request).toHaveBeenCalledWith('/api/admin/games/rounds?page=2&pageSize=20', expect.anything())); });
