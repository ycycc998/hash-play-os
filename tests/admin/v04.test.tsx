// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  COSMETIC_ASSET_KEYS,
  type AdminAchievementDefinition,
  type AdminCosmeticItem,
  type AdminRewardItem,
  type AdminRewardRedemptionItem,
} from '@hash-play/shared-types';
import { AdminAchievementsPage } from '@admin/pages/AchievementsPage';
import { AdminCosmeticsPage } from '@admin/pages/CosmeticsPage';
import { AdminRewardsPage } from '@admin/pages/RewardsPage';
import { ApiError } from '@admin/lib/api';

const m = vi.hoisted(() => ({ request: vi.fn(), role: 'operator' as string }));
vi.mock('@admin/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({ request: m.request, admin: { role: m.role } }),
}));

const UPDATED_AT = '2026-12-29T02:00:00.000Z';
const USER_UUID = '22222222-2222-4222-8222-222222222222';

function makeAchievement(
  overrides: Partial<AdminAchievementDefinition> = {},
): AdminAchievementDefinition {
  return {
    code: 'first_round',
    name: '首次挑战',
    nameKey: 'achievements.first_round.name',
    descriptionKey: 'achievements.first_round.desc',
    metricKey: 'roundsCount',
    threshold: 1,
    rewardHp: 5,
    rewardXp: 10,
    badgeKey: 'badge_first_challenge',
    enabled: false,
    sortOrder: 10,
    version: 1,
    claimCount: 2,
    unlockedCount: 3,
    updatedAt: UPDATED_AT,
    ...overrides,
  };
}

function makeCosmetic(overrides: Partial<AdminCosmeticItem> = {}): AdminCosmeticItem {
  return {
    code: 'avatar_default',
    type: 'avatar',
    name: '默认头像',
    nameKey: 'cosmetics.avatar_default.name',
    assetKey: 'avatar_default',
    enabled: true,
    sortOrder: 10,
    ownedCount: 1,
    ...overrides,
  };
}

function makeReward(overrides: Partial<AdminRewardItem> = {}): AdminRewardItem {
  return {
    code: 'reward_avatar_nova',
    name: '新星头像',
    nameKey: 'rewards.reward_avatar_nova.name',
    descriptionKey: 'rewards.reward_avatar_nova.desc',
    costHp: 20,
    grantType: 'cosmetic',
    grantRef: 'avatar_nova',
    stock: null,
    perUserLimit: 1,
    enabled: true,
    sortOrder: 10,
    nonCash: true,
    transferable: false,
    redemptionCount: 1,
    updatedAt: UPDATED_AT,
    ...overrides,
  };
}

function makeRedemption(
  index: number,
  overrides: Partial<AdminRewardRedemptionItem> = {},
): AdminRewardRedemptionItem {
  return {
    id: `redemption-${index}`,
    userId: USER_UUID,
    userDisplayName: '小波',
    rewardCode: 'reward_avatar_nova',
    costHp: 20,
    grantType: 'cosmetic',
    grantRef: 'avatar_nova',
    status: 'completed',
    idempotencyKey: `key-${index}`,
    createdAt: `2026-12-29T04:${String(index % 60).padStart(2, '0')}:00.000Z`,
    ...overrides,
  };
}

function writes() {
  return m.request.mock.calls.filter(
    (call) => (call[1]?.method ?? 'GET') !== 'GET',
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  m.role = 'operator';
});

afterEach(cleanup);

describe('M4-F04 后台成就管理', () => {
  let items: AdminAchievementDefinition[];

  beforeEach(() => {
    items = [makeAchievement()];
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/admin/achievements' && (!options || !options.method || options.method === 'GET')) {
        return { items };
      }
      if (path.startsWith('/api/admin/achievements/') && options?.method === 'PATCH') {
        const code = path.split('/')[4];
        const body = options.body as { enabled: boolean };
        const current = items.find((entry) => entry.code === code)!;
        const achievement = { ...current, enabled: body.enabled, updatedAt: UPDATED_AT };
        items = items.map((entry) => (entry.code === code ? achievement : entry));
        return { achievement };
      }
      throw new Error(`Unexpected request ${path}`);
    });
  });

  it('operator：列表展示真实定义与统计，启用需二次确认（取消无请求），确认后 PATCH', async () => {
    render(<AdminAchievementsPage />);
    const row = await screen.findByTestId('achievement-row-first_round');
    expect(m.request).toHaveBeenCalledWith('/api/admin/achievements');
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/admin/achievements']);
    expect(within(row).getByText('首次挑战')).toBeInTheDocument();
    expect(within(row).getByText('first_round')).toBeInTheDocument();
    expect(within(row).getByText('roundsCount / 1')).toBeInTheDocument();
    expect(within(row).getByText('+5 HP · +10 XP')).toBeInTheDocument();
    expect(within(row).getByText('3 / 2')).toBeInTheDocument();
    expect(within(row).getByText('已停用')).toBeInTheDocument();
    expect(screen.queryByTestId('achievements-readonly-notice')).not.toBeInTheDocument();

    fireEvent.click(within(row).getByRole('button', { name: '启用' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('确认启用成就？');
    expect(dialog).toHaveTextContent('首次挑战');
    expect(dialog).toHaveTextContent('生效状态：启用');
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(writes()).toHaveLength(0);

    fireEvent.click(within(row).getByRole('button', { name: '启用' }));
    const again = await screen.findByRole('dialog');
    fireEvent.click(within(again).getByRole('button', { name: '确认启用' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/achievements/first_round', {
        method: 'PATCH',
        body: { enabled: true },
      }),
    );
    expect(await within(row).findByText('已启用')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: '停用' })).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
  });

  it('super_admin 可写：渲染启停写控件', async () => {
    m.role = 'super_admin';
    render(<AdminAchievementsPage />);
    const row = await screen.findByTestId('achievement-row-first_round');
    expect(within(row).getByRole('button', { name: '启用' })).toBeInTheDocument();
    expect(screen.queryByTestId('achievements-readonly-notice')).not.toBeInTheDocument();
  });

  it('viewer 只读：不渲染写控件、零写请求', async () => {
    m.role = 'viewer';
    render(<AdminAchievementsPage />);
    const row = await screen.findByTestId('achievement-row-first_round');
    expect(screen.getByTestId('achievements-readonly-notice')).toBeInTheDocument();
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
    expect(within(row).getByText('只读')).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/admin/achievements']);
  });

  it('写入失败 ADMIN_FORBIDDEN：显示错误文案并重取列表', async () => {
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (!options || !options.method || options.method === 'GET') return { items };
      throw new ApiError(403, 'ADMIN_FORBIDDEN');
    });
    render(<AdminAchievementsPage />);
    const row = await screen.findByTestId('achievement-row-first_round');
    fireEvent.click(within(row).getByRole('button', { name: '启用' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认启用' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('权限不足：当前角色无法执行此操作');
    await waitFor(() =>
      expect(
        m.request.mock.calls.filter((call) => (call[1]?.method ?? 'GET') === 'GET').length,
      ).toBeGreaterThanOrEqual(2),
    );
  });
});

describe('M4-F04 后台装饰管理', () => {
  let items: AdminCosmeticItem[];

  beforeEach(() => {
    items = [makeCosmetic()];
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/admin/cosmetics' && (!options || !options.method || options.method === 'GET')) {
        return { items };
      }
      if (path === '/api/admin/cosmetics' && options?.method === 'POST') {
        const body = options.body as Record<string, unknown>;
        const item = makeCosmetic({
          code: String(body.code),
          type: body.type as AdminCosmeticItem['type'],
          name: String(body.name),
          nameKey: String(body.nameKey),
          assetKey: String(body.assetKey),
          enabled: true,
          sortOrder: 0,
          ownedCount: 0,
        });
        items = [...items, item];
        return { item };
      }
      if (path.startsWith('/api/admin/cosmetics/') && options?.method === 'PATCH') {
        const code = path.split('/')[4];
        const body = options.body as { enabled: boolean };
        const current = items.find((entry) => entry.code === code)!;
        const item = { ...current, enabled: body.enabled };
        items = items.map((entry) => (entry.code === code ? item : entry));
        return { item };
      }
      if (path.startsWith('/api/admin/users/') && path.endsWith('/cosmetics') && options?.method === 'POST') {
        const userId = path.split('/')[4];
        const body = options.body as { cosmeticCode: string };
        items = items.map((entry) =>
          entry.code === body.cosmeticCode ? { ...entry, ownedCount: entry.ownedCount + 1 } : entry,
        );
        return { userId, cosmeticCode: body.cosmeticCode, granted: true };
      }
      throw new Error(`Unexpected request ${path}`);
    });
  });

  it('viewer 只读：不渲染创建/发放/启停控件，零写请求', async () => {
    m.role = 'viewer';
    render(<AdminCosmeticsPage />);
    const row = await screen.findByTestId('cosmetic-row-avatar_default');
    expect(screen.getByTestId('cosmetics-readonly-notice')).toBeInTheDocument();
    expect(screen.queryByLabelText('code')).not.toBeInTheDocument();
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '创建装饰' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '发放装饰' })).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/admin/cosmetics']);
  });

  it('operator 创建：assetKey 仅从白名单下拉选择，二次确认取消不发请求、确认后 POST', async () => {
    render(<AdminCosmeticsPage />);
    await screen.findByTestId('cosmetic-row-avatar_default');

    const typeSelect = screen.getByLabelText('类型') as HTMLSelectElement;
    const assetSelect = screen.getByLabelText('内置资源（白名单）') as HTMLSelectElement;
    expect(Array.from(assetSelect.options).map((option) => option.value)).toEqual([
      ...COSMETIC_ASSET_KEYS.avatar,
    ]);
    fireEvent.change(typeSelect, { target: { value: 'frame' } });
    expect(Array.from(assetSelect.options).map((option) => option.value)).toEqual([
      ...COSMETIC_ASSET_KEYS.frame,
    ]);
    expect(assetSelect.value).toBe(COSMETIC_ASSET_KEYS.frame[0]);

    fireEvent.change(screen.getByLabelText('code'), { target: { value: 'frame_test' } });
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: '测试头像框' } });
    fireEvent.change(screen.getByLabelText('名称 key'), {
      target: { value: 'cosmetics.frame_test.name' },
    });

    fireEvent.click(screen.getByRole('button', { name: '创建装饰' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('确认创建装饰？');
    expect(dialog).toHaveTextContent('frame_bronze');
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(writes()).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: '创建装饰' }));
    const again = await screen.findByRole('dialog');
    fireEvent.click(within(again).getByRole('button', { name: '确认创建' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/cosmetics', {
        method: 'POST',
        body: {
          code: 'frame_test',
          type: 'frame',
          name: '测试头像框',
          nameKey: 'cosmetics.frame_test.name',
          assetKey: 'frame_bronze',
        },
      }),
    );
    expect(await screen.findByTestId('cosmetic-row-frame_test')).toBeInTheDocument();
    expect(screen.getByText('装饰已创建。')).toBeInTheDocument();
  });

  it('operator 启停与发放均二次确认后写入正确接口', async () => {
    render(<AdminCosmeticsPage />);
    const row = await screen.findByTestId('cosmetic-row-avatar_default');

    fireEvent.click(within(row).getByRole('button', { name: '停用' }));
    let dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('确认停用装饰？');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认停用' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/cosmetics/avatar_default', {
        method: 'PATCH',
        body: { enabled: false },
      }),
    );
    expect(await within(row).findByText('已停用')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('用户 ID（UUID）'), { target: { value: USER_UUID } });
    fireEvent.change(screen.getByLabelText('装饰'), { target: { value: 'avatar_default' } });
    fireEvent.click(screen.getByRole('button', { name: '发放装饰' }));
    dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('确认发放装饰？');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认发放' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith(`/api/admin/users/${USER_UUID}/cosmetics`, {
        method: 'POST',
        body: { cosmeticCode: 'avatar_default' },
      }),
    );
    expect(await screen.findByText(`已向用户 ${USER_UUID} 发放装饰 avatar_default。`)).toBeInTheDocument();
    expect(within(row).getByText('拥有 2')).toBeInTheDocument();
  });

  it('创建失败 COSMETIC_ALREADY_EXISTS 映射错误文案并重取列表', async () => {
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (!options || !options.method || options.method === 'GET') return { items };
      if (path === '/api/admin/cosmetics' && options.method === 'POST') {
        throw new ApiError(409, 'COSMETIC_ALREADY_EXISTS');
      }
      throw new Error(`Unexpected request ${path}`);
    });
    render(<AdminCosmeticsPage />);
    await screen.findByTestId('cosmetic-row-avatar_default');
    fireEvent.change(screen.getByLabelText('code'), { target: { value: 'avatar_default' } });
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: '默认头像' } });
    fireEvent.change(screen.getByLabelText('名称 key'), {
      target: { value: 'cosmetics.avatar_default.name' },
    });
    fireEvent.click(screen.getByRole('button', { name: '创建装饰' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认创建' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('该装饰已存在');
    await waitFor(() =>
      expect(
        m.request.mock.calls.filter((call) => (call[1]?.method ?? 'GET') === 'GET').length,
      ).toBeGreaterThanOrEqual(2),
    );
  });
});

describe('M4-F04 后台权益管理', () => {
  let rewards: AdminRewardItem[];
  let redemptions: AdminRewardRedemptionItem[];

  beforeEach(() => {
    rewards = [makeReward()];
    redemptions = [makeRedemption(1)];
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/admin/rewards' && (!options || !options.method || options.method === 'GET')) {
        return { items: rewards };
      }
      if (path === '/api/admin/rewards' && options?.method === 'POST') {
        const body = options.body as Record<string, unknown>;
        const reward = makeReward({
          code: String(body.code),
          name: String(body.name),
          nameKey: String(body.nameKey),
          descriptionKey: String(body.descriptionKey),
          costHp: Number(body.costHp),
          grantType: body.grantType as AdminRewardItem['grantType'],
          grantRef: String(body.grantRef),
          stock: body.stock === null || body.stock === undefined ? null : Number(body.stock),
          perUserLimit:
            body.perUserLimit === null || body.perUserLimit === undefined
              ? null
              : Number(body.perUserLimit),
          enabled: true,
          sortOrder: 0,
          redemptionCount: 0,
        });
        rewards = [...rewards, reward];
        return { reward };
      }
      if (path.startsWith('/api/admin/rewards/') && path.endsWith('/reward')) {
        throw new Error('unreachable');
      }
      if (path.startsWith('/api/admin/rewards/') && options?.method === 'PATCH') {
        const code = path.split('/')[4];
        const body = options.body as { enabled: boolean };
        const current = rewards.find((entry) => entry.code === code)!;
        const reward = { ...current, enabled: body.enabled };
        rewards = rewards.map((entry) => (entry.code === code ? reward : entry));
        return { reward };
      }
      if (path.startsWith('/api/admin/rewards/redemptions')) {
        const url = new URL(path, 'http://localhost');
        const page = Number(url.searchParams.get('page') ?? '1');
        const pageSize = Number(url.searchParams.get('pageSize') ?? '20');
        const rewardCode = url.searchParams.get('rewardCode');
        const userId = url.searchParams.get('userId');
        const filtered = redemptions.filter(
          (entry) =>
            (!rewardCode || entry.rewardCode === rewardCode) && (!userId || entry.userId === userId),
        );
        return {
          items: filtered.slice((page - 1) * pageSize, page * pageSize),
          page,
          pageSize,
          total: filtered.length,
        };
      }
      throw new Error(`Unexpected request ${path}`);
    });
  });

  it('viewer 只读：无写控件、零写请求；兑换记录不含 telegramId', async () => {
    m.role = 'viewer';
    render(<AdminRewardsPage />);
    const row = await screen.findByTestId('reward-row-reward_avatar_nova');
    expect(screen.getByTestId('rewards-readonly-notice')).toBeInTheDocument();
    expect(screen.queryByLabelText('消耗 HP')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '创建内部权益' })).not.toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: '启用' })).not.toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: '停用' })).not.toBeInTheDocument();
    await screen.findByTestId('redemption-row-redemption-1');
    expect(screen.getByText('小波')).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/telegramId|telegram_id/);
    expect(writes()).toHaveLength(0);
    expect(m.request).toHaveBeenCalledWith('/api/admin/rewards');
    expect(m.request).toHaveBeenCalledWith('/api/admin/rewards/redemptions?page=1&pageSize=20');
    expect(m.request.mock.calls.every((call) => !String(call[0]).includes('/api/features'))).toBe(true);
  });

  it('operator 创建与启停：二次确认取消不发请求、确认后按严格 body 提交', async () => {
    render(<AdminRewardsPage />);
    await screen.findByTestId('reward-row-reward_avatar_nova');

    fireEvent.change(screen.getByLabelText('code'), { target: { value: 'reward_custom' } });
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: '自定义权益' } });
    fireEvent.change(screen.getByLabelText('名称 key'), {
      target: { value: 'rewards.reward_custom.name' },
    });
    fireEvent.change(screen.getByLabelText('描述 key'), {
      target: { value: 'rewards.reward_custom.desc' },
    });
    fireEvent.change(screen.getByLabelText('消耗 HP'), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText('发放类型'), { target: { value: 'title' } });
    fireEvent.change(screen.getByLabelText('grantRef'), { target: { value: 'title_custom' } });
    fireEvent.change(screen.getByLabelText('库存（留空不限）'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('个人上限（留空不限）'), { target: { value: '2' } });

    fireEvent.click(screen.getByRole('button', { name: '创建内部权益' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('确认创建内部权益？');
    expect(dialog).toHaveTextContent('平台内非现金虚拟权益，不可交易/不可退换现金');
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(writes()).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: '创建内部权益' }));
    const again = await screen.findByRole('dialog');
    fireEvent.click(within(again).getByRole('button', { name: '确认创建' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/rewards', {
        method: 'POST',
        body: {
          code: 'reward_custom',
          name: '自定义权益',
          nameKey: 'rewards.reward_custom.name',
          descriptionKey: 'rewards.reward_custom.desc',
          costHp: 60,
          grantType: 'title',
          grantRef: 'title_custom',
          stock: 5,
          perUserLimit: 2,
        },
      }),
    );
    expect(await screen.findByTestId('reward-row-reward_custom')).toBeInTheDocument();

    const row = screen.getByTestId('reward-row-reward_custom');
    fireEvent.click(within(row).getByRole('button', { name: '停用' }));
    const toggleDialog = await screen.findByRole('dialog');
    expect(toggleDialog).toHaveTextContent('确认停用内部权益？');
    fireEvent.click(within(toggleDialog).getByRole('button', { name: '确认停用' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/rewards/reward_custom', {
        method: 'PATCH',
        body: { enabled: false },
      }),
    );
    expect(await within(row).findByText('已停用')).toBeInTheDocument();
  });

  it('前端预校验：非法消耗/非法 grantRef 不发请求不弹确认框', async () => {
    render(<AdminRewardsPage />);
    await screen.findByTestId('reward-row-reward_avatar_nova');
    fireEvent.change(screen.getByLabelText('code'), { target: { value: 'reward_bad' } });
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: '坏权益' } });
    fireEvent.change(screen.getByLabelText('名称 key'), { target: { value: 'a' } });
    fireEvent.change(screen.getByLabelText('描述 key'), { target: { value: 'b' } });
    fireEvent.change(screen.getByLabelText('消耗 HP'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('grantRef'), { target: { value: 'bad ref!' } });
    fireEvent.click(screen.getByRole('button', { name: '创建内部权益' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('消耗 HP 需为 1–1000000 的整数');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('消耗 HP'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: '创建内部权益' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('grantRef 需匹配');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it('创建失败 REWARD_ALREADY_EXISTS 映射错误文案并重取列表', async () => {
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/admin/rewards' && (!options || !options.method || options.method === 'GET')) {
        return { items: rewards };
      }
      if (path === '/api/admin/rewards' && options?.method === 'POST') {
        throw new ApiError(409, 'REWARD_ALREADY_EXISTS');
      }
      if (path.startsWith('/api/admin/rewards/redemptions')) {
        return { items: redemptions, page: 1, pageSize: 20, total: redemptions.length };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    render(<AdminRewardsPage />);
    await screen.findByTestId('reward-row-reward_avatar_nova');
    fireEvent.change(screen.getByLabelText('code'), { target: { value: 'reward_avatar_nova' } });
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: '新星头像' } });
    fireEvent.change(screen.getByLabelText('名称 key'), { target: { value: 'a' } });
    fireEvent.change(screen.getByLabelText('描述 key'), { target: { value: 'b' } });
    fireEvent.change(screen.getByLabelText('消耗 HP'), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText('grantRef'), { target: { value: 'avatar_nova' } });
    fireEvent.click(screen.getByRole('button', { name: '创建内部权益' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认创建' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('该内部权益已存在');
    await waitFor(() =>
      expect(
        m.request.mock.calls.filter((call) => call[0] === '/api/admin/rewards' && (call[1]?.method ?? 'GET') === 'GET').length,
      ).toBeGreaterThanOrEqual(2),
    );
  });

  it('兑换记录筛选与分页：严格查询参数，非法 UUID 前端拦截', async () => {
    redemptions = Array.from({ length: 21 }, (_, index) => makeRedemption(index + 1));
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/admin/rewards') return { items: rewards };
      if (path.startsWith('/api/admin/rewards/redemptions')) {
        const url = new URL(path, 'http://localhost');
        const page = Number(url.searchParams.get('page') ?? '1');
        const pageSize = Number(url.searchParams.get('pageSize') ?? '20');
        const rewardCode = url.searchParams.get('rewardCode');
        const userId = url.searchParams.get('userId');
        const filtered = redemptions.filter(
          (entry) =>
            (!rewardCode || entry.rewardCode === rewardCode) && (!userId || entry.userId === userId),
        );
        return {
          items: filtered.slice((page - 1) * pageSize, page * pageSize),
          page,
          pageSize,
          total: filtered.length,
        };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    render(<AdminRewardsPage />);
    await screen.findByTestId('redemption-row-redemption-1');
    expect(screen.getAllByTestId(/^redemption-row-/)).toHaveLength(20);

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/rewards/redemptions?page=2&pageSize=20'),
    );
    await waitFor(() => expect(screen.getByTestId('redemption-row-redemption-21')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('权益 code'), { target: { value: 'reward_avatar_nova' } });
    fireEvent.click(screen.getByRole('button', { name: '查询' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith(
        '/api/admin/rewards/redemptions?page=1&pageSize=20&rewardCode=reward_avatar_nova',
      ),
    );

    const beforeInvalid = m.request.mock.calls.length;
    fireEvent.change(screen.getByLabelText('用户 ID（UUID）'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: '查询' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('用户 ID 需为 UUID');
    expect(m.request.mock.calls.length).toBe(beforeInvalid);

    fireEvent.change(screen.getByLabelText('用户 ID（UUID）'), { target: { value: USER_UUID } });
    fireEvent.click(screen.getByRole('button', { name: '查询' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith(
        `/api/admin/rewards/redemptions?page=1&pageSize=20&rewardCode=reward_avatar_nova&userId=${USER_UUID}`,
      ),
    );
  });
});
