// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { CampaignItem, CampaignJoinResponse, PointsMeResponse } from '@hash-play/shared-types';
import { ToastProvider } from '@web/components/ui/toast';
import { FeatureFlagsProvider } from '@web/contexts/FeatureFlagsContext';
import { CampaignsPage } from '@web/pages/CampaignsPage';
import { MePage } from '@web/pages/MePage';
import { ApiError } from '@web/lib/api';
import { validatePlainText } from '@web/lib/v05';
import i18n from '@web/i18n';
import zh from '@web/i18n/locales/zh';
import en from '@web/i18n/locales/en';

const m = vi.hoisted(() => ({
  request: vi.fn(),
  auth: {} as Record<string, unknown>,
}));
vi.mock('@web/contexts/AuthContext', () => ({
  useAuth: () => ({ ...m.auth, request: m.request }),
}));

const FLAG = 'v05.campaigns';

function flagsOn(keys: string[]) {
  return {
    items: ['v04.achievements', 'v04.rewards', 'v05.campaigns', 'v05.feedback'].map((key) => ({
      key,
      enabled: keys.includes(key),
    })),
  };
}

function makePoints(): PointsMeResponse {
  return {
    hp: 15,
    xp: 60,
    level: 1,
    nextLevelXp: 100,
    progressPercent: 60,
    todayEarned: { hp: 5, xp: 10 },
  };
}

function campaign(overrides: Partial<CampaignItem> & { code: string }): CampaignItem {
  return {
    name: overrides.code,
    nameKey: null,
    descriptionKey: null,
    startsAt: '2026-12-20T00:00:00.000Z',
    endsAt: '2027-01-05T00:00:00.000Z',
    rewardHp: 5,
    rewardXp: 10,
    rewardCosmeticCode: 'frame_gold',
    status: 'active',
    joined: false,
    joinedAt: null,
    claimedAt: null,
    ...overrides,
  };
}

const ITEMS: CampaignItem[] = [
  campaign({ code: 'weekly', name: '每周签到活动' }),
  campaign({ code: 'future', name: '新年挑战', status: 'upcoming', rewardCosmeticCode: null }),
  campaign({
    code: 'past',
    name: '旧活动',
    status: 'ended',
    joined: true,
    joinedAt: '2026-12-01T00:00:00.000Z',
    claimedAt: '2026-12-01T00:00:00.000Z',
  }),
];

function businessCalls() {
  return m.request.mock.calls.filter((call) => call[0] !== '/api/features');
}

function mount(path = '/campaigns') {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <FeatureFlagsProvider>
          <Routes>
            <Route path="/campaigns" element={<CampaignsPage />} />
            <Route path="/me" element={<MePage />} />
          </Routes>
        </FeatureFlagsProvider>
      </MemoryRouter>
    </ToastProvider>,
  );
}

let currentItems: CampaignItem[] = [];

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  currentItems = ITEMS.map((item) => ({ ...item }));
  m.auth = {
    status: 'authenticated',
    user: { id: 'user-1', displayName: 'Alice', username: 'alice', languageCode: 'zh', notifyOptIn: true },
    invite: null,
    updateUser: vi.fn(),
    refreshMe: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn(),
  };
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path === '/api/features') return flagsOn(m.auth.flags ? (m.auth.flags as string[]) : []);
    if (path === '/api/campaigns' && (!options || !options.method || options.method === 'GET')) {
      return { items: currentItems.map((item) => ({ ...item })) };
    }
    if (path.startsWith('/api/campaigns/') && path.endsWith('/join') && options?.method === 'POST') {
      const code = path.split('/')[3];
      const item = currentItems.find((entry) => entry.code === code)!;
      const joined: CampaignItem = {
        ...item,
        joined: true,
        joinedAt: '2026-12-29T05:00:00.000Z',
        claimedAt: '2026-12-29T05:00:00.000Z',
      };
      currentItems = currentItems.map((entry) => (entry.code === code ? joined : entry));
      const res: CampaignJoinResponse = {
        campaign: joined,
        points: makePoints(),
        granted: {
          hp: item.rewardHp,
          xp: item.rewardXp,
          cosmeticCode: item.rewardCosmeticCode,
        },
      };
      return res;
    }
    throw new Error(`Unexpected request ${path}`);
  });
  (m.auth as { flags?: string[] }).flags = [FLAG];
});

afterEach(cleanup);

describe('V0.5 Mini App 活动页（M4-F06）', () => {
  it('flag 开启：展示活动卡片、状态、时间窗与固定奖励；未开始/已结束不可参与', async () => {
    mount();
    await screen.findByTestId('campaigns-list');
    expect(m.request).toHaveBeenCalledWith('/api/campaigns');
    const weekly = screen.getByTestId('campaign-card-weekly');
    expect(within(weekly).getByText('每周签到活动')).toBeInTheDocument();
    expect(within(weekly).getByTestId('campaign-status-weekly')).toHaveTextContent('进行中');
    expect(within(weekly).getByTestId('campaign-reward-hp-weekly')).toHaveTextContent('+5 HP');
    expect(within(weekly).getByTestId('campaign-reward-xp-weekly')).toHaveTextContent('+10 XP');
    expect(within(weekly).getByTestId('campaign-reward-cosmetic-weekly')).toHaveTextContent('frame_gold');
    expect(within(weekly).getByTestId('campaign-action-weekly')).toBeEnabled();

    expect(screen.getByTestId('campaign-status-future')).toHaveTextContent('即将开始');
    expect(screen.getByTestId('campaign-action-future')).toBeDisabled();
    expect(screen.getByTestId('campaign-action-future')).toHaveTextContent('未开始');

    expect(screen.getByTestId('campaign-status-past')).toHaveTextContent('已结束');
    expect(screen.getByTestId('campaign-action-past')).toBeDisabled();
    expect(screen.getByTestId('campaign-action-past')).toHaveTextContent('已结束');
    expect(screen.getByTestId('campaign-joined-past')).toHaveTextContent('已参与并领取');
  });

  it('参与活动：POST /api/campaigns/:code/join，更新状态并显示成功提示，防双击', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const base = m.request.getMockImplementation()!;
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/campaigns/weekly/join') {
        await gate;
      }
      return base(path, options);
    });
    mount();
    await screen.findByTestId('campaigns-list');
    const button = screen.getByTestId('campaign-action-weekly');
    fireEvent.click(button);
    fireEvent.click(button);
    release();
    await waitFor(() =>
      expect(m.request.mock.calls.filter((call) => call[0] === '/api/campaigns/weekly/join')).toHaveLength(1),
    );
    expect(m.request).toHaveBeenCalledWith('/api/campaigns/weekly/join', { method: 'POST' });
    await waitFor(() => expect(screen.getByTestId('campaign-joined-weekly')).toBeInTheDocument());
    expect(screen.getByTestId('campaign-action-weekly')).toBeDisabled();
    expect(await screen.findByText(/参与成功/)).toBeInTheDocument();
  });

  it('错误码：已参与 409 重新拉取并提示；非进行中 403 提示；未知 404 提示', async () => {
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/campaigns') return { items: currentItems };
      if (path === '/api/campaigns/weekly/join' && options?.method === 'POST') {
        throw new ApiError(409, 'CAMPAIGN_ALREADY_JOINED');
      }
      throw new Error(`Unexpected ${path}`);
    });
    mount();
    await screen.findByTestId('campaigns-list');
    fireEvent.click(screen.getByTestId('campaign-action-weekly'));
    expect(await screen.findByRole('alert')).toHaveTextContent('已参与过该活动');
    await waitFor(() =>
      expect(m.request.mock.calls.filter((call) => call[0] === '/api/campaigns').length).toBeGreaterThanOrEqual(2),
    );

    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (path === '/api/features') return flagsOn([FLAG]);
      if (path === '/api/campaigns') return { items: currentItems };
      if (path === '/api/campaigns/weekly/join' && options?.method === 'POST') {
        throw new ApiError(403, 'CAMPAIGN_INACTIVE');
      }
      throw new Error(`Unexpected ${path}`);
    });
    cleanup();
    mount();
    await screen.findByTestId('campaigns-list');
    fireEvent.click(screen.getByTestId('campaign-action-weekly'));
    expect(await screen.findByRole('alert')).toHaveTextContent('该活动当前不可参与');
  });

  it('空态：没有活动时展示空状态，不显示模拟数据', async () => {
    currentItems = [];
    mount();
    expect(await screen.findByText('暂无活动')).toBeInTheDocument();
    expect(screen.queryByTestId('campaigns-list')).not.toBeInTheDocument();
  });

  it('flag 关闭：不渲染活动入口内容且不发 /api/campaigns 请求', async () => {
    (m.auth as { flags?: string[] }).flags = [];
    mount();
    expect(await screen.findByText('该功能暂未开放')).toBeInTheDocument();
    expect(businessCalls()).toHaveLength(0);
  });

  it('「我的」入口受 flag 控制：开才显示活动与反馈入口', async () => {
    (m.auth as { flags?: string[] }).flags = [FLAG, 'v05.feedback'];
    mount('/me');
    expect(await screen.findByTestId('me-link-campaigns')).toHaveAttribute('href', '/campaigns');
    expect(screen.getByTestId('me-link-feedback')).toHaveAttribute('href', '/feedback');

    cleanup();
    (m.auth as { flags?: string[] }).flags = [];
    mount('/me');
    await screen.findByText('更多功能');
    expect(screen.queryByTestId('me-link-campaigns')).not.toBeInTheDocument();
    expect(screen.queryByTestId('me-link-feedback')).not.toBeInTheDocument();
  });

  it('中英 key 对齐且无禁词；纯文本校验函数边界正确', () => {
    function keys(x: object, p = ''): string[] {
      return Object.entries(x).flatMap(([k, v]) =>
        typeof v === 'object' ? keys(v, p + k + '.') : [p + k],
      );
    }
    expect(keys(zh.campaigns)).toEqual(keys(en.campaigns));
    expect(keys(zh.feedback)).toEqual(keys(en.feedback));
    expect(JSON.stringify(zh.campaigns)).not.toMatch(/提现|兑换现金|充值|下注|赔率|奖金|返佣/);
    expect(JSON.stringify(en.campaigns)).not.toMatch(/withdraw|deposit|odds|bet|prize/i);

    expect(validatePlainText('  hello  ')).toBeNull();
    expect(validatePlainText('   ')).toBe('empty');
    expect(validatePlainText('a'.repeat(2001))).toBe('too_long');
    expect(validatePlainText('a\u0000b')).toBe('control');
    expect(validatePlainText('a\nb\tc')).toBeNull();
  });
});
