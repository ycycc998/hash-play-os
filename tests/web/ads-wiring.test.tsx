// @vitest-environment jsdom
// M4-F11 缺陷 2：三个页面的广告位接线（有广告位时在页末渲染，关闭 / 没有时不渲染）
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { PublicAdPlacement } from '@hash-play/shared-types';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { ToastProvider } from '@web/components/ui/toast';
import { HomePage } from '@web/pages/HomePage';
import { GamePage } from '@web/pages/GamesPage';
import { TasksPage } from '@web/pages/PointsPage';
import i18n from '@web/i18n';

const m = vi.hoisted(() => ({ auth: {} as Record<string, unknown> }));
vi.mock('@web/contexts/AuthContext', () => ({ useAuth: () => m.auth }));

const user = { id: 'u1', displayName: 'Alice', username: 'alice', inviteCode: 'ABCD2345', languageCode: 'zh', createdAt: '2026-12-29T00:00:00Z' };
const invite = { code: 'ABCD2345', link: 'https://t.me/hashtoy_bot?startapp=ABCD2345', qrUrl: '/api/invite/qr.png', stats: { total: 0, active: 0, banned: 0, last7Days: 0 } };
const points = { hp: 1, xp: 2, level: 1, nextLevelXp: 100, progressPercent: 2, todayEarned: { hp: 0, xp: 0 } };
const task = { code: 'daily_signin', kind: 'daily', claimable: true, claimed: false, enabled: true, nameKey: 'tasks.daily_signin.name', descriptionKey: 'tasks.daily_signin.desc', progress: 1, target: 1, rewardHp: 2, rewardXp: 10 };
const round = { id: 'round-1', gameCode: 'parity', rulesVersion: 1, option: 'even', outcome: 'even', roll: 2486, hit: true, clientSeed: 'c', serverSeed: 'b'.repeat(64), serverSeedHash: 'a'.repeat(64), nonce: 1, status: 'revealed', createdAt: '2026-12-29T00:00:00Z', revealedAt: '2026-12-29T00:00:00Z' };
const placement = (code: string, slotType: PublicAdPlacement['slotType']): PublicAdPlacement => ({ code, slotType, dailyCap: 3, remainingToday: 3, languages: [], disclaimer: `${code} 声明` });

let flagOn: boolean;
let items: PublicAdPlacement[];
const request = vi.fn(async (path: string, options?: { method?: string }) => {
  if (path === '/api/features') return { items: [{ key: 'v10.ads', enabled: flagOn }] };
  if (path === '/api/ads/placements') return { items };
  if (path === '/api/tasks') return { items: [task], periodKey: '2026-12-29', timezone: 'Asia/Phnom_Penh' };
  if (path === '/api/games/commitment') return { serverSeedHash: 'a'.repeat(64), createdAt: round.createdAt, previousRound: null };
  if (path === '/api/points/me') return points;
  if (path.includes('qr.png')) return new Blob(['png']);
  if (options?.method === 'POST' && path.includes('/claim')) return { task: { ...task, claimed: true, claimable: false }, points, granted: { hp: 2, xp: 10 } };
  if (options?.method === 'POST' && path.includes('/play')) return { round };
  throw new Error(`Unexpected request ${path}`);
});

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function mount(path: string) {
  render(
    <FeatureFlagsProvider>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/games/:code" element={<GamePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </FeatureFlagsProvider>,
  );
  await flush();
}

const pages = [
  { name: '首页', path: '/', slot: 'banner', reach: async () => {} },
  {
    name: '游戏结果页', path: '/games/parity', slot: 'rewarded_placeholder',
    reach: async () => {
      fireEvent.click(screen.getByRole('button', { name: '偶' }));
      fireEvent.click(screen.getByRole('button', { name: '开始挑战' }));
      await screen.findByText('Roll 2486');
    },
  },
  {
    name: '任务页领取成功后', path: '/tasks', slot: 'rewarded_placeholder',
    reach: async () => {
      fireEvent.click(await screen.findByRole('button', { name: '领取' }));
      await screen.findByText('已获得 +2 HP +10 XP');
    },
  },
] as const;

const cards = () => screen.queryAllByTestId(/^ad-slot-/);

beforeEach(async () => {
  request.mockClear();
  flagOn = true;
  items = [placement('home_banner', 'banner'), placement('rewarded_slot', 'rewarded_placeholder')];
  m.auth = { status: 'authenticated', user, invite, inviterPreview: null, sessionVersion: 1, request: request.bind(null), refreshMe: vi.fn(async () => {}) };
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:qr', revokeObjectURL: () => {} }));
  await i18n.changeLanguage('zh');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe.each(pages)('$name 广告接线', ({ path, slot, reach }) => {
  it('有广告位时只渲染一张本页类型的卡片，且在页末', async () => {
    await mount(path);
    await reach();
    await flush();
    expect(cards()).toHaveLength(1);
    const card = screen.getByTestId(`ad-slot-${slot}`);
    const page = card.closest('.page-enter')!;
    expect(page.lastElementChild).toBe(card);
  });

  it.each([
    ['v10.ads 关闭', () => { flagOn = false; }],
    ['没有本页广告位', () => { items = []; }],
  ])('%s：不渲染', async (_name, arrange) => {
    arrange();
    await mount(path);
    await reach();
    await flush();
    expect(cards()).toHaveLength(0);
  });
});

it.each(['/games/parity', '/tasks'])('%s 在出结果 / 领取之前不展示', async (path) => {
  await mount(path);
  await flush();
  expect(cards()).toHaveLength(0);
  expect(request.mock.calls.some((c) => c[0] === '/api/ads/placements')).toBe(false);
});
