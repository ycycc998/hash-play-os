// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  CollectionResponse,
  InviteOverview,
  UserPublic,
} from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { CollectionPage } from '@web/pages/CollectionPage';
import { MePage } from '@web/pages/MePage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';
import zh from '@web/i18n/locales/zh';
import en from '@web/i18n/locales/en';

const m = vi.hoisted(() => ({
  request: vi.fn(),
  flags: [] as string[],
  auth: {} as Record<string, unknown>,
}));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ ...m.auth, request: m.request }),
}));

const ALL_KEYS = [
  'v11.collection',
  'v11.notify_prefs',
  'v11.seasons',
  'v11.leaderboard',
  'v04.cosmetics',
  'v04.achievements',
  'v04.rewards',
  'v05.campaigns',
  'v05.feedback',
  'v10.games.puzzle',
  'v10.support',
] as const;

function flagsResponse(keys: string[]) {
  return { items: ALL_KEYS.map((key) => ({ key, enabled: keys.includes(key) })) };
}

const USER: UserPublic = {
  id: 'me-user',
  telegramId: 400001,
  username: 'alice',
  firstName: 'Alice',
  lastName: null,
  nickname: null,
  displayName: 'Alice',
  languageCode: 'zh',
  status: 'active',
  inviteCode: 'ABCD2345',
  invitedBy: null,
  inviteBoundAt: null,
  notifyOptIn: true,
  createdAt: '2026-12-29T01:00:00.000Z',
  lastSeenAt: '2026-12-29T02:00:00.000Z',
};

const INVITE: InviteOverview = {
  code: 'ABCD2345',
  link: 'https://t.me/hashtoy_bot?startapp=ABCD2345',
  qrUrl: '/api/invite/qr.png',
  stats: { total: 0, active: 0, banned: 0, last7Days: 0 },
};

function makeCollection(overrides: Partial<CollectionResponse> = {}): CollectionResponse {
  return {
    achievements: {
      unlockedCount: 1,
      totalCount: 3,
      items: [
        {
          code: 'first_round',
          nameKey: 'achievements.first_round.name',
          unlocked: true,
          unlockedAt: '2027-01-01T03:00:00.000Z',
        },
        { code: 'rounds_10', nameKey: 'achievements.rounds_10.name', unlocked: false, unlockedAt: null },
        { code: 'hp_100', nameKey: 'achievements.hp_100.name', unlocked: false, unlockedAt: null },
      ],
    },
    cosmetics: {
      ownedCount: 2,
      totalCount: 4,
      items: [
        { code: 'avatar_default', type: 'avatar', nameKey: 'cosmetics.avatar_default.name', assetKey: 'avatar_default', owned: false },
        { code: 'avatar_nova', type: 'avatar', nameKey: 'cosmetics.avatar_nova.name', assetKey: 'avatar_nova', owned: true },
        { code: 'frame_gold', type: 'frame', nameKey: 'cosmetics.frame_gold.name', assetKey: 'frame_gold', owned: true },
        { code: 'badge_veteran', type: 'badge', nameKey: 'cosmetics.badge_veteran.name', assetKey: 'badge_veteran', owned: false },
      ],
    },
    stages: { clearedCount: 1, totalCount: 5 },
    seasons: { claimedTaskCount: 2 },
    ...overrides,
  };
}

function emptyCollection(): CollectionResponse {
  return {
    achievements: { unlockedCount: 0, totalCount: 0, items: [] },
    cosmetics: { ownedCount: 0, totalCount: 0, items: [] },
    stages: { clearedCount: 0, totalCount: 0 },
    seasons: { claimedTaskCount: 0 },
  };
}

function mount(path = '/collection') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <main>
            <Routes>
              <Route path="/collection" element={<CollectionPage />} />
              <Route path="/me" element={<MePage />} />
            </Routes>
          </main>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

function businessCalls() {
  return m.request.mock.calls.filter((call) => call[0] !== '/api/features');
}

let collection: CollectionResponse;
let collectionError: Error | null;

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  m.flags = ['v11.collection'];
  collection = makeCollection();
  collectionError = null;
  m.auth = {
    status: 'authenticated',
    user: USER,
    invite: INVITE,
    inviterPreview: null,
    sessionVersion: 0,
    updateUser: vi.fn(),
    refreshMe: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn(),
  };
  m.request.mockImplementation(async (path: string) => {
    if (path === '/api/features') return flagsResponse(m.flags);
    if (path === '/api/collection') {
      if (collectionError) throw collectionError;
      return JSON.parse(JSON.stringify(collection));
    }
    throw new Error(`Unexpected request ${path}`);
  });
  delete (window as unknown as { Telegram?: unknown }).Telegram;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as unknown as { Telegram?: unknown }).Telegram;
});

describe('V1.1 M5-F05 收藏/徽章墙页（v11.collection）', () => {
  it('flag 关闭：直链 /collection 显示未开放说明，零业务请求', async () => {
    m.flags = [];
    mount('/collection');
    expect(await screen.findByTestId('collection-unavailable')).toHaveTextContent('该功能暂未开放');
    expect(screen.getByRole('heading', { name: '我的收藏', level: 1 })).toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/features']);
  });

  it('flag 关闭：「我的」不渲染收藏入口与通知偏好，也不发业务请求', async () => {
    m.flags = [];
    mount('/me');
    await waitFor(() => expect(m.request).toHaveBeenCalledWith('/api/features'));
    await screen.findByText('个人设置');
    expect(screen.queryByTestId('me-link-collection')).not.toBeInTheDocument();
    expect(screen.queryByTestId('notify-prefs')).not.toBeInTheDocument();
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    expect(businessCalls()).toHaveLength(0);
  });

  it('flag 开启：「我的」渲染收藏入口指向 /collection', async () => {
    mount('/me');
    const link = await screen.findByTestId('me-link-collection');
    expect(link).toHaveAttribute('href', '/collection');
    expect(link).toHaveTextContent('我的收藏');
  });

  it('flag 开启：四组卡片 + 收集度来自 API，成就是/未解锁三态，装饰复用 CosmeticIcon，只读无交易入口', async () => {
    mount('/collection');
    await screen.findByTestId('collection-achievements');
    expect(m.request).toHaveBeenCalledWith('/api/collection');

    // 收集度
    expect(screen.getByTestId('collection-achievements-count')).toHaveTextContent('已解锁 1 / 3');
    expect(screen.getByTestId('collection-cosmetics-count')).toHaveTextContent('已拥有 2 / 4');
    expect(screen.getByTestId('collection-stages-count')).toHaveTextContent('已通关 1 / 5');
    expect(screen.getByTestId('collection-seasons-count')).toHaveTextContent('已领赛季任务 2');
    expect(screen.getByTestId('collection-seasons-total')).toHaveTextContent('2');

    // 四个分区与标题层级 h1/h2/h3
    for (const id of ['achievements', 'cosmetics', 'stages', 'seasons']) {
      expect(screen.getByTestId(`collection-${id}`)).toBeInTheDocument();
    }
    expect(screen.getByRole('heading', { name: '我的收藏', level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(4);
    expect(screen.getAllByRole('heading', { level: 3 }).length).toBeGreaterThanOrEqual(4);

    // 成就：已解锁（含时间）/ 未解锁，nameKey 走 i18n
    const unlocked = screen.getByTestId('collection-achievement-first_round');
    expect(unlocked).toHaveTextContent('首次挑战');
    expect(unlocked).toHaveAttribute('data-unlocked', 'true');
    expect(within(unlocked).getByTestId('collection-achievement-status-first_round')).toHaveTextContent('已解锁');
    expect(unlocked).toHaveTextContent('解锁于 2027-01-01 10:00');
    const locked = screen.getByTestId('collection-achievement-rounds_10');
    expect(locked).toHaveTextContent('完成 10 次挑战');
    expect(within(locked).getByTestId('collection-achievement-status-rounds_10')).toHaveTextContent('未解锁');
    expect(locked).not.toHaveTextContent('解锁于');

    // 装饰：复用 CosmeticIcon 内置 SVG（无外链/图片请求），owned 决定拥有/未拥有
    const ownedCos = screen.getByTestId('collection-cosmetic-avatar_nova');
    expect(ownedCos).toHaveAttribute('data-owned', 'true');
    expect(ownedCos).toHaveTextContent('新星头像');
    expect(ownedCos).toHaveTextContent('已拥有');
    expect(ownedCos.querySelector('svg[data-cosmetic-asset="avatar_nova"]')).not.toBeNull();
    const unownedCos = screen.getByTestId('collection-cosmetic-avatar_default');
    expect(unownedCos).toHaveAttribute('data-owned', 'false');
    expect(unownedCos).toHaveTextContent('默认头像');
    expect(unownedCos).toHaveTextContent('未拥有');
    expect(unownedCos.querySelector('svg[data-cosmetic-asset="avatar_default"]')).not.toBeNull();
    const frame = screen.getByTestId('collection-cosmetic-frame_gold');
    expect(frame.querySelector('svg[data-cosmetic-type="frame"]')).not.toBeNull();
    expect(document.querySelectorAll('img')).toHaveLength(0);

    // 闯关/赛季只读计数
    expect(screen.getByTestId('collection-stages')).toHaveTextContent('共 5 个开放关卡，已通关 1 个');
    expect(screen.getByTestId('collection-seasons')).toHaveTextContent('历史赛季累计领取 2 个任务');
    expect(screen.getByTestId('collection-readonly')).toHaveTextContent('只读');

    // 只读：主内容区只有刷新按钮，无任何交易/赠送/转移入口链接或按钮
    const main = within(screen.getByRole('main'));
    expect(main.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: '刷新' })).toBeInTheDocument();
    expect(main.queryAllByRole('link')).toHaveLength(0);
    for (const el of main.getAllByRole('button')) {
      expect(el.textContent ?? '').not.toMatch(/赠送|交易|转移|gift|trade|transfer/i);
      expect(el.getAttribute('aria-label') ?? '').not.toMatch(/赠送|交易|转移|gift|trade|transfer/i);
    }
  });

  it('已解锁但无解锁时间：展示第三态（已解锁 + 未记录时间）', async () => {
    collection = makeCollection({
      achievements: {
        unlockedCount: 1,
        totalCount: 1,
        items: [{ code: 'legacy', nameKey: 'achievements.first_round.name', unlocked: true, unlockedAt: null }],
      },
    });
    mount('/collection');
    const row = await screen.findByTestId('collection-achievement-legacy');
    expect(row).toHaveAttribute('data-unlocked', 'true');
    expect(row).toHaveTextContent('已解锁（未记录时间）');
    expect(within(row).getByTestId('collection-achievement-status-legacy')).toHaveTextContent('已解锁');
  });

  it('空态：目录为空时全部显示 0 与空列表说明，不编造数据', async () => {
    collection = emptyCollection();
    mount('/collection');
    expect(await screen.findByTestId('collection-achievements-empty')).toHaveTextContent('0 / 0');
    expect(screen.getByTestId('collection-achievements-count')).toHaveTextContent('已解锁 0 / 0');
    expect(screen.getByTestId('collection-cosmetics-empty')).toHaveTextContent('0 / 0');
    expect(screen.getByTestId('collection-cosmetics-count')).toHaveTextContent('已拥有 0 / 0');
    expect(screen.getByTestId('collection-stages-empty')).toHaveTextContent('0 / 0');
    expect(screen.getByTestId('collection-stages-count')).toHaveTextContent('已通关 0 / 0');
    expect(screen.getByTestId('collection-seasons-count')).toHaveTextContent('已领赛季任务 0');
    expect(screen.getByTestId('collection-seasons-total')).toHaveTextContent('0');
    expect(screen.getByTestId('collection-seasons')).toHaveTextContent('暂无赛季领取记录');
    expect(screen.queryByTestId('collection-achievement-list')).not.toBeInTheDocument();
    expect(screen.queryByTestId('collection-cosmetic-list')).not.toBeInTheDocument();
  });

  it('读取失败（NETWORK_ERROR）：复用 InlineError 展示错误码并可重试', async () => {
    let attempts = 0;
    const base = m.request.getMockImplementation()!;
    collectionError = null;
    m.request.mockImplementation(async (path: string, options?: unknown) => {
      if (path === '/api/collection' && ++attempts === 1) throw new ApiError(0, 'NETWORK_ERROR');
      return base(path, options);
    });
    mount('/collection');
    expect(await screen.findByText('网络连接失败，请检查网络后重试')).toBeInTheDocument();
    expect(screen.queryByTestId('collection-achievements')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByTestId('collection-achievements')).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it('i18n：collection / notifyPrefs / errorBoundary 命名空间 zh/en key 对齐且无禁词', () => {
    function keys(obj: object, prefix = ''): string[] {
      return Object.entries(obj).flatMap(([key, value]) =>
        value && typeof value === 'object'
          ? keys(value as object, `${prefix}${key}.`)
          : [`${prefix}${key}`],
      );
    }
    function values(obj: object): string[] {
      return Object.entries(obj).flatMap(([, value]) =>
        value && typeof value === 'object' ? values(value as object) : [String(value)],
      );
    }
    for (const ns of ['collection', 'notifyPrefs', 'errorBoundary'] as const) {
      expect(keys(zh[ns])).toEqual(keys(en[ns]));
    }
    const zhText = [
      ...values(zh.collection),
      ...values(zh.notifyPrefs),
      ...values(zh.errorBoundary),
    ].join('\n');
    const enText = [
      ...values(en.collection),
      ...values(en.notifyPrefs),
      ...values(en.errorBoundary),
    ].join('\n');
    expect(zhText).not.toMatch(/提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/);
    expect(enText).not.toMatch(/\b(odds|bet|betting|wager|stake|deposit|withdraw|prize|jackpot|bonus|purchase|buy)\b/i);
  });
});
