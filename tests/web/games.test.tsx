// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { GameHistoryPage, GamePage, GamesPage, GameVerifyPage } from '@web/pages/GamesPage';
import { ToastProvider } from '@web/components/ui/toast';
import i18n from '@web/i18n';
import { ApiError } from '@web/lib/api';
import type { GameRound } from '@hash-play/shared-types';
const mocks = vi.hoisted(() => ({ request: vi.fn(), share: vi.fn() }));
vi.mock('@web/contexts/AuthContext', () => ({ useAuth: () => ({ request: mocks.request, invite: { link: 'https://t.me/hashtoy_bot?startapp=ABCD2345' } }) }));
vi.mock('@web/lib/telegram', async (importOriginal) => ({ ...await importOriginal<typeof import('@web/lib/telegram')>(), openTelegramShare: mocks.share }));
const round: GameRound = { id: 'round-1', gameCode: 'parity', rulesVersion: 1, option: 'even', outcome: 'even', roll: 2486, hit: true, clientSeed: 'client', serverSeed: 'b'.repeat(64), serverSeedHash: 'a'.repeat(64), nonce: 3, status: 'revealed', createdAt: '2026-12-29T00:00:00Z', revealedAt: '2026-12-29T00:00:00Z' };
const commitment = { serverSeedHash: 'a'.repeat(64), createdAt: round.createdAt, previousRound: null };
function mount(path: string) {
  return render(<ToastProvider>
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/games" element={<GamesPage />} />
        <Route path="/games/history" element={<GameHistoryPage />} />
        <Route path="/games/rounds/:id" element={<GameVerifyPage />} />
        <Route path="/games/:code" element={<GamePage />} />
      </Routes>
    </MemoryRouter>
  </ToastProvider>);
}
beforeEach(async () => { vi.resetAllMocks(); await i18n.changeLanguage('zh'); mocks.request.mockImplementation(async (path: string) => path.includes('/verify') ? { round, hashMatches: true, rollMatches: true, resultMatches: true, valid: true } : path.includes('/commitment') ? commitment : { round }); });
afterEach(cleanup);
it('大厅显示三款规则、免费提示和禁用模块', async () => {
  mocks.request.mockResolvedValue({ items: ['parity', 'high-low', 'lucky-number'].map((code, i) => ({ code, enabled: i !== 2, rulesVersion: 1, sortOrder: i })) });
  mount('/games');
  expect(await screen.findByText('幸运数字')).toBeInTheDocument();
  expect(screen.getByText('单双挑战')).toBeInTheDocument();
  expect(screen.getByText('大小挑战')).toBeInTheDocument();
  expect(screen.getByText(/免费娱乐挑战/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '暂未开放' })).toBeDisabled();
  expect(screen.getByText('幸运数字').closest('article')).toHaveClass('opacity-50');
});
it.each(['parity', 'high-low', 'lucky-number'])('%s 先承诺、选择、play，显示真实结果', async (code) => {
  mount('/games/' + code);
  await screen.findByText('a'.repeat(16) + '…');
  fireEvent.click(screen.getByRole('button', { name: code === 'parity' ? '偶' : code === 'high-low' ? '小 0–4999' : '0' }));
  fireEvent.click(screen.getByRole('button', { name: '开始挑战' }));
  expect(await screen.findByText('Roll 2486')).toBeInTheDocument();
  expect(mocks.request.mock.calls[0][0]).toBe('/api/games/commitment');
  const body = mocks.request.mock.calls[1][1].body;
  expect(body.commitmentHash).toBe(commitment.serverSeedHash);
  expect(body.idempotencyKey).toMatch(/^[\da-f-]{36}$/);
  expect(screen.getByText(/单双挑战 · 命中/)).toBeInTheDocument();
});
it('网络重试复用完整请求，成功后再来一次重新读取承诺', async () => {
  let n = 0;
  mocks.request.mockImplementation(async (path: string) => {
    if (path.includes('commitment'))
      return commitment; if (!n++)
      throw new ApiError(0, 'NETWORK_ERROR'); return { round };
  });
  mount('/games/parity');
  await screen.findByText('a'.repeat(16) + '…');
  fireEvent.click(screen.getByRole('button', { name: '偶' }));
  fireEvent.click(screen.getByRole('button', { name: '开始挑战' }));
  await screen.findByText(/请求结果待确认/);
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  await screen.findByText('Roll 2486');
  expect(mocks.request.mock.calls[1][1].body).toEqual(mocks.request.mock.calls[2][1].body);
  fireEvent.click(screen.getByRole('button', { name: '再来一次' }));
  await screen.findByText('a'.repeat(16) + '…');
  expect(mocks.request.mock.calls.filter(c => c[0].includes('commitment'))).toHaveLength(2);
});
it('GAME_DISABLED 友好提示', async () => {
  mocks.request.mockImplementation(async (path: string) => {
    if (path.includes('commitment'))
      return commitment; throw new ApiError(403, 'GAME_DISABLED');
  }); mount('/games/parity'); await screen.findByText('a'.repeat(16) + '…'); fireEvent.click(screen.getByRole('button', { name: '偶' })); fireEvent.click(screen.getByRole('button', { name: '开始挑战' })); expect(await screen.findByRole('alert')).toHaveTextContent('暂未开放');
});
it('验证按钮调用 verify，两个校验标记来源于服务端', async () => { mount('/games/parity'); await screen.findByText('a'.repeat(16) + '…'); fireEvent.click(screen.getByRole('button', { name: '偶' })); fireEvent.click(screen.getByRole('button', { name: '开始挑战' })); await screen.findByText('Roll 2486'); fireEvent.click(screen.getByRole('link', { name: '验证' })); expect(await screen.findByText('哈希匹配 ✓')).toBeInTheDocument(); expect(screen.getByText('重算 roll 一致 ✓')).toBeInTheDocument(); expect(mocks.request).toHaveBeenCalledWith('/api/games/rounds/round-1/verify'); });
it('验证失败不能显示成功标记', async () => { mocks.request.mockResolvedValue({ round, hashMatches: false, rollMatches: false, resultMatches: false, valid: false }); mount('/games/rounds/round-1'); expect(await screen.findByText('验证未通过')).toBeInTheDocument(); expect(screen.getByText('哈希匹配 ✗')).toBeInTheDocument(); });
it('历史分页、分享真实成绩及空状态', async () => { mocks.request.mockImplementation(async (path: string) => ({ items: path.includes('page=1') ? [round] : [], page: path.includes('page=1') ? 1 : 2, pageSize: 10, total: 11 })); mount('/games/history'); await screen.findByText('Roll 2486'); fireEvent.click(screen.getByRole('button', { name: '分享成绩' })); const url = new URL(mocks.share.mock.calls[0][0]); expect(url.searchParams.get('text')).toContain('2486 · 命中'); expect(url.searchParams.get('text')).not.toMatch(/赢|输|奖金|下注|投注|赔率/); expect(url.searchParams.get('url')).toContain('startapp=ABCD2345'); fireEvent.click(screen.getByRole('button', { name: '下一页' })); expect(await screen.findByText('还没有挑战记录')).toBeInTheDocument(); expect(mocks.request).toHaveBeenCalledWith('/api/games/history?page=2&pageSize=10', expect.anything()); expect(url.searchParams.get('url')).toContain('startapp=ABCD2345--dm'); });

it('过期承诺被拒后重新读取，必须再次点击确认且使用新承诺', async () => {
  let reads = 0;
  mocks.request.mockImplementation(async (path: string) => {
    if (path.includes('commitment')) return { ...commitment, serverSeedHash: (++reads === 1 ? 'a' : 'c').repeat(64) };
    throw new ApiError(409, 'COMMITMENT_MISMATCH');
  });
  mount('/games/parity');
  await screen.findByText('a'.repeat(16) + '…');
  fireEvent.click(screen.getByRole('button', { name: '偶' }));
  fireEvent.click(screen.getByRole('button', { name: '开始挑战' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('button', { name: '开始挑战' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  await screen.findByText('c'.repeat(16) + '…');
  expect(mocks.request.mock.calls.filter(c => c[1]?.method === 'POST')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: '开始挑战' }));
  await waitFor(() => expect(mocks.request.mock.calls.filter(c => c[1]?.method === 'POST')).toHaveLength(2));
  const posts = mocks.request.mock.calls.filter(c => c[1]?.method === 'POST');
  expect(posts[1][1].body.commitmentHash).toBe('c'.repeat(64));
  expect(posts[1][1].body.idempotencyKey).not.toBe(posts[0][1].body.idempotencyKey);
});
