// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type {
  CosmeticsResponse,
  EquippedCosmetics,
  InviteFriendItem,
} from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { FriendsPage } from '@web/pages/FriendsPage';
import { MePage } from '@web/pages/MePage';
import { ApiError } from '@web/lib/api';
import i18n from '@web/i18n';

const m = vi.hoisted(() => ({
  request: vi.fn(),
  auth: {} as Record<string, unknown>,
}));

vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ ...m.auth, request: m.request }),
}));

const ALL_KEYS = [
  'v04.hash_color',
  'v04.lucky_wheel',
  'v04.hash_flip',
  'v04.achievements',
  'v04.cosmetics',
  'v04.rewards',
] as const;

function flagsOn(enabledKeys: string[] = []) {
  return { items: ALL_KEYS.map((key) => ({ key, enabled: enabledKeys.includes(key) })) };
}

const USER = {
  id: 'user-1',
  displayName: 'Alice',
  username: 'alice',
  languageCode: 'zh',
  status: 'active',
  inviteCode: 'ABCD2345',
  invitedBy: null,
  inviteBoundAt: null,
  notifyOptIn: true,
  createdAt: '2026-12-29T01:00:00.000Z',
  lastSeenAt: '2026-12-29T02:00:00.000Z',
};

function makeCosmetics(): CosmeticsResponse {
  const item = (
    code: string,
    type: 'avatar' | 'frame' | 'badge',
    name: string,
    assetKey: string,
    owned: boolean,
    sortOrder: number,
  ) => ({
    code,
    type,
    name,
    nameKey: `cosmetics.${code}.name`,
    assetKey,
    enabled: true,
    sortOrder,
    owned,
  });
  const catalog = [
    item('avatar_default', 'avatar', '默认头像', 'avatar_default', true, 10),
    item('avatar_nova', 'avatar', '新星头像', 'avatar_nova', true, 20),
    item('avatar_pixel', 'avatar', '像素头像', 'avatar_pixel', false, 30),
    item('frame_bronze', 'frame', '青铜头像框', 'frame_bronze', true, 110),
    item('badge_veteran', 'badge', '资深挑战者徽章', 'badge_veteran', true, 220),
    item('badge_evil', 'badge', '外部图片', 'https://evil.example/a.png', true, 999),
  ];
  const owned = catalog
    .filter((entry) => entry.owned && entry.assetKey !== 'https://evil.example/a.png')
    .map((entry) => ({
      code: entry.code,
      type: entry.type,
      name: entry.name,
      nameKey: entry.nameKey,
      assetKey: entry.assetKey,
      enabled: true,
      sortOrder: entry.sortOrder,
      acquiredAt: '2026-12-29T02:00:00.000Z',
    }));
  return {
    catalog,
    owned,
    equipped: { avatar: 'avatar_default', frame: null, badge: 'badge_veteran' },
  };
}

function businessCalls() {
  return m.request.mock.calls.filter((call) => call[0] !== '/api/features');
}

function mountMe(extraRoutes?: React.ReactNode) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/me']}>
        <FeatureFlagsProvider>
          {extraRoutes ?? <MePage />}
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

let cosmeticsState: CosmeticsResponse;

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  cosmeticsState = makeCosmetics();
  m.auth = {
    status: 'authenticated',
    user: USER,
    invite: null,
    sessionVersion: 0,
    updateUser: vi.fn(),
    refreshMe: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn().mockResolvedValue(undefined),
  };
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path === '/api/features') return flagsOn();
    if (path === '/api/cosmetics' && (!options || !options.method || options.method === 'GET')) {
      return cosmeticsState;
    }
    if (path === '/api/me/cosmetics' && options?.method === 'PATCH') {
      const body = options.body as Partial<EquippedCosmetics>;
      cosmeticsState = {
        ...cosmeticsState,
        equipped: {
          avatar: body.avatar !== undefined ? body.avatar : cosmeticsState.equipped.avatar,
          frame: body.frame !== undefined ? body.frame : cosmeticsState.equipped.frame,
          badge: body.badge !== undefined ? body.badge : cosmeticsState.equipped.badge,
        },
      };
      return { equipped: cosmeticsState.equipped };
    }
    throw new Error(`Unexpected request ${path}`);
  });
});

afterEach(cleanup);

describe('M4-F03 个人中心装饰展示与佩戴', () => {
  it('v04.cosmetics 关闭：不渲染装饰区、不请求 /api/cosmetics、不发 PATCH', async () => {
    mountMe();
    expect(await screen.findByText('个人设置')).toBeInTheDocument();
    await waitFor(() => expect(m.request).toHaveBeenCalledWith('/api/features'));
    expect(screen.queryByTestId('me-cosmetics')).not.toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
  });

  it('开启后展示当前佩戴；只渲染白名单内置 SVG，未拥有不可选，外部 URL 不渲染', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn(['v04.cosmetics']);
      if (path === '/api/cosmetics') return cosmeticsState;
      throw new Error(`Unexpected request ${path}`);
    });
    mountMe();
    const section = await screen.findByTestId('me-cosmetics');
    await within(section).findByTestId('cosmetic-equipped-avatar');

    // 当前佩戴：头像 / 头像框（未佩戴）/ 徽章
    const avatarSlot = within(section).getByTestId('cosmetic-equipped-avatar');
    expect(avatarSlot).toHaveTextContent('默认头像');
    expect(avatarSlot.querySelector('svg[data-cosmetic-asset="avatar_default"]')).not.toBeNull();
    expect(within(section).getByTestId('cosmetic-equipped-frame')).toHaveTextContent('未佩戴');
    const badgeSlot = within(section).getByTestId('cosmetic-equipped-badge');
    expect(badgeSlot).toHaveTextContent('资深挑战者徽章');
    expect(badgeSlot.querySelector('svg[data-cosmetic-asset="badge_veteran"]')).not.toBeNull();

    // 全部 SVG 资产键都在白名单内，绝不出现 img 或外部 URL
    const allowed = new Set([
      'avatar_default', 'avatar_nova', 'avatar_pixel', 'avatar_leaf',
      'frame_bronze', 'frame_silver', 'frame_gold', 'frame_neon',
      'badge_first_challenge', 'badge_veteran', 'badge_inviter', 'badge_level2', 'badge_hp100', 'badge_collector',
    ]);
    for (const svg of section.querySelectorAll('svg[data-cosmetic-asset]')) {
      expect(allowed.has(svg.getAttribute('data-cosmetic-asset') ?? '')).toBe(true);
    }
    expect(section.querySelectorAll('img')).toHaveLength(0);
    expect(section.innerHTML).not.toContain('evil.example');
    expect(within(section).queryByTestId('cosmetic-option-badge-badge_evil')).not.toBeInTheDocument();

    // 未拥有不可提交
    const unowned = within(section).getByTestId('cosmetic-option-avatar-avatar_pixel');
    expect(unowned).toBeDisabled();
    expect(unowned).toHaveTextContent('未拥有');
    fireEvent.click(unowned);
    expect(businessCalls().filter((call) => call[1]?.method === 'PATCH')).toHaveLength(0);
  });

  it('佩戴已拥有装饰与卸下：PATCH 字段仅 avatar/frame/badge（null 为卸下），成功后更新展示', async () => {
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/features') return flagsOn(['v04.cosmetics']);
      if (path === '/api/cosmetics') return cosmeticsState;
      if (path === '/api/me/cosmetics' && options?.method === 'PATCH') {
        const body = options.body as Partial<EquippedCosmetics>;
        cosmeticsState = {
          ...cosmeticsState,
          equipped: {
            avatar: body.avatar !== undefined ? body.avatar : cosmeticsState.equipped.avatar,
            frame: body.frame !== undefined ? body.frame : cosmeticsState.equipped.frame,
            badge: body.badge !== undefined ? body.badge : cosmeticsState.equipped.badge,
          },
        };
        return { equipped: cosmeticsState.equipped };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mountMe();
    const section = await screen.findByTestId('me-cosmetics');
    await within(section).findByTestId('cosmetic-option-avatar-avatar_nova');

    fireEvent.click(within(section).getByTestId('cosmetic-option-avatar-avatar_nova'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/me/cosmetics', {
        method: 'PATCH',
        body: { avatar: 'avatar_nova' },
      }),
    );
    await waitFor(() =>
      expect(within(section).getByTestId('cosmetic-equipped-avatar')).toHaveTextContent('新星头像'),
    );
    expect(await screen.findByText('佩戴已更新')).toBeInTheDocument();

    fireEvent.click(within(within(section).getByTestId('cosmetic-slot-badge')).getByRole('button', { name: '卸下' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/me/cosmetics', {
        method: 'PATCH',
        body: { badge: null },
      }),
    );
    await waitFor(() =>
      expect(within(section).getByTestId('cosmetic-equipped-badge')).toHaveTextContent('未佩戴'),
    );

    const patches = businessCalls().filter((call) => call[1]?.method === 'PATCH');
    expect(patches).toHaveLength(2);
    for (const call of patches) {
      const body = call[1]?.body as Record<string, unknown>;
      expect(Object.keys(body).every((key) => ['avatar', 'frame', 'badge'].includes(key))).toBe(true);
      expect(Object.keys(body)).toHaveLength(1);
    }
  });

  it('防双击：请求未返回时重复点击只发一次 PATCH', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn(['v04.cosmetics']);
      if (path === '/api/cosmetics') return cosmeticsState;
      if (path === '/api/me/cosmetics' && options?.method === 'PATCH') {
        await gate;
        return { equipped: { ...cosmeticsState.equipped, avatar: 'avatar_nova' } };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mountMe();
    const section = await screen.findByTestId('me-cosmetics');
    const option = await within(section).findByTestId('cosmetic-option-avatar-avatar_nova');
    fireEvent.click(option);
    fireEvent.click(option);
    await waitFor(() =>
      expect(businessCalls().filter((call) => call[1]?.method === 'PATCH')).toHaveLength(1),
    );
    release();
    await waitFor(() =>
      expect(within(section).getByTestId('cosmetic-equipped-avatar')).toHaveTextContent('新星头像'),
    );
  });

  it('COSMETIC_NOT_OWNED 给出明确文案', async () => {
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn(['v04.cosmetics']);
      if (path === '/api/cosmetics') return cosmeticsState;
      if (path === '/api/me/cosmetics' && options?.method === 'PATCH') {
        throw new ApiError(403, 'COSMETIC_NOT_OWNED');
      }
      throw new Error(`Unexpected request ${path}`);
    });
    mountMe();
    const section = await screen.findByTestId('me-cosmetics');
    const option = await within(section).findByTestId('cosmetic-option-avatar-avatar_nova');
    fireEvent.click(option);
    expect(await screen.findByText('尚未拥有该装饰')).toBeInTheDocument();
  });

  it('好友列表展示脱敏装饰键，缺失或全空不显示，且不含 telegramId', async () => {
    const friends: InviteFriendItem[] = [
      {
        userId: 'friend-1',
        displayName: 'Bob',
        username: 'bobby_long',
        joinedAt: '2026-12-29T01:30:00.000Z',
        status: 'active',
        channel: 'telegram',
        cosmetics: { avatar: 'avatar_nova', frame: 'frame_silver', badge: null },
      },
      {
        userId: 'friend-2',
        displayName: 'Carol',
        username: null,
        joinedAt: '2026-12-29T01:40:00.000Z',
        status: 'active',
        channel: 'share_link',
        cosmetics: { avatar: null, frame: null, badge: null },
      },
      {
        userId: 'friend-3',
        displayName: 'Dave',
        username: null,
        joinedAt: '2026-12-29T01:50:00.000Z',
        status: 'active',
        channel: 'direct',
      },
    ];
    m.request.mockImplementation(async (path: string) => {
      if (path.startsWith('/api/invites')) {
        return { items: friends, page: 1, pageSize: 20, total: friends.length };
      }
      throw new Error(`Unexpected request ${path}`);
    });
    render(
      <MemoryRouter>
        <FriendsPage />
      </MemoryRouter>,
    );
    const list = await screen.findByTestId('friends-list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    const cosmetics = within(rows[0]!).getByTestId('friend-cosmetics');
    expect(cosmetics).toHaveTextContent('avatar_nova');
    expect(cosmetics).toHaveTextContent('frame_silver');
    expect(cosmetics).not.toHaveTextContent('badge');
    expect(cosmetics.querySelector('svg[data-cosmetic-asset="avatar_nova"]')).not.toBeNull();
    expect(cosmetics.querySelector('svg[data-cosmetic-asset="frame_silver"]')).not.toBeNull();
    expect(within(rows[1]!).queryByTestId('friend-cosmetics')).not.toBeInTheDocument();
    expect(within(rows[2]!).queryByTestId('friend-cosmetics')).not.toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/telegramId|telegram_id/);
  });

  it('英文界面可用显示装饰文案', async () => {
    await i18n.changeLanguage('en');
    m.request.mockImplementation(async (path: string) => {
      if (path === '/api/features') return flagsOn(['v04.cosmetics']);
      if (path === '/api/cosmetics') return cosmeticsState;
      throw new Error(`Unexpected request ${path}`);
    });
    mountMe();
    expect(await screen.findByText('My cosmetics')).toBeInTheDocument();
    const section = screen.getByTestId('me-cosmetics');
    expect(await within(section).findByTestId('cosmetic-option-avatar-avatar_nova')).toHaveTextContent(
      'Nova avatar',
    );
  });
});
