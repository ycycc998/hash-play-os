// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type {
  AdminAnalyticsChannelsResponse,
  AdminAnalyticsOverviewResponse,
} from '@hash-play/shared-types';
import { AnalyticsPage, buildAnalyticsPaths } from '@admin/pages/AnalyticsPage';
import { ApiError } from '@admin/lib/api';
import {
  analyticsChannelLabel,
  isoFromPhnomPenhInput,
  phnomPenhInputFromIso,
  rangeDays,
  validateAnalyticsRange,
} from '@admin/lib/v05';

const m = vi.hoisted(() => ({ request: vi.fn(), flags: [] as string[] }));
vi.mock('@admin/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({ request: m.request, admin: { role: 'viewer' } }),
}));
vi.mock('@admin/contexts/AdminFeatureFlagsContext', () => ({
  useAdminFeatureFlags: () => ({
    enabled: (key: string) => m.flags.includes(key),
    loading: false,
    failed: false,
    reload: () => {},
  }),
}));

const RETENTION = {
  day1: { cohortUsers: 4, retainedUsers: 2, rate: 50 },
  day7: { cohortUsers: 4, retainedUsers: 1, rate: 25 },
};

const OVERVIEW: AdminAnalyticsOverviewResponse = {
  from: '2026-12-23',
  to: '2026-12-29',
  days: 7,
  timezone: 'Asia/Phnom_Penh',
  utcOffsetMinutes: 420,
  newUsers: 12,
  bindings: 8,
  activeUsers: 25,
  dauAverage: 4.5,
  wau: 19,
  dauSeries: [
    { date: '2026-12-23', activeUsers: 3 },
    { date: '2026-12-29', activeUsers: 6 },
  ],
  retention: RETENTION,
  gameRounds: 30,
  gamePlayers: 7,
  gamesByCode: [
    { gameCode: 'parity', rounds: 20 },
    { gameCode: 'hash-color', rounds: 10 },
  ],
  hp: {
    grantedTotal: 100,
    grantedInRange: 40,
    spentInRange: 10,
    netInRange: 30,
    circulatingBalance: 90,
    activeUsers: 9,
    inflationRatio: 11.11,
    balancePerActive: 10,
  },
  taskClaimsInRange: 6,
  generatedAt: '2026-12-29T05:00:00.000Z',
};

const CHANNELS: AdminAnalyticsChannelsResponse = {
  from: '2026-12-23',
  to: '2026-12-29',
  days: 7,
  granularity: 'day',
  timezone: 'Asia/Phnom_Penh',
  utcOffsetMinutes: 420,
  series: [
    {
      date: '2026-12-23',
      newUsers: 2,
      bindings: 1,
      activations: 1,
      conversionRate: 100,
      channels: [
        { date: '2026-12-23', channel: 'telegram', newUsers: 2, bindings: 1, activations: 1, conversionRate: 100 },
      ],
    },
  ],
  funnel: [
    { channel: 'telegram', newUsers: 2, bindings: 1, activations: 1, conversionRate: 100 },
    { channel: 'unattributed', newUsers: 10, bindings: 0, activations: 0, conversionRate: 0 },
  ],
  retention: RETENTION,
  totals: { newUsers: 12, bindings: 8, activations: 4, conversionRate: 50 },
  generatedAt: '2026-12-29T05:00:00.000Z',
};

const EMPTY_OVERVIEW: AdminAnalyticsOverviewResponse = {
  ...OVERVIEW,
  newUsers: 0,
  bindings: 0,
  activeUsers: 0,
  dauAverage: 0,
  wau: 0,
  dauSeries: [],
  retention: {
    day1: { cohortUsers: 0, retainedUsers: 0, rate: 0 },
    day7: { cohortUsers: 0, retainedUsers: 0, rate: 0 },
  },
  gameRounds: 0,
  gamePlayers: 0,
  gamesByCode: [],
  hp: {
    grantedTotal: 0,
    grantedInRange: 0,
    spentInRange: 0,
    netInRange: 0,
    circulatingBalance: 0,
    activeUsers: 0,
    inflationRatio: 0,
    balancePerActive: 0,
  },
  taskClaimsInRange: 0,
};

const EMPTY_CHANNELS: AdminAnalyticsChannelsResponse = {
  ...CHANNELS,
  series: [],
  funnel: [],
  totals: { newUsers: 0, bindings: 0, activations: 0, conversionRate: 0 },
};

beforeEach(() => {
  vi.resetAllMocks();
  m.flags = ['v05.analytics'];
  m.request.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/admin/analytics/overview')) return OVERVIEW;
    if (path.startsWith('/api/admin/analytics/channels')) return CHANNELS;
    throw new Error(`Unexpected request ${path}`);
  });
});

afterEach(cleanup);

describe('M4-F05 后台运营统计页', () => {
  it('首屏同时拉取 overview 与 channels，展示真实指标、留存、HP 与渠道趋势，并标注 UTC+7', async () => {
    render(<AnalyticsPage />);
    await screen.findByTestId('analytics-range');
    expect(m.request).toHaveBeenCalledWith('/api/admin/analytics/overview');
    expect(m.request).toHaveBeenCalledWith('/api/admin/analytics/channels');
    expect(screen.getByTestId('analytics-range')).toHaveTextContent('2026-12-23 ~ 2026-12-29');
    expect(screen.getByTestId('analytics-range')).toHaveTextContent('Asia/Phnom_Penh');
    expect(screen.getByTestId('analytics-range')).toHaveTextContent('UTC+7');

    expect(screen.getByTestId('metric-newUsers')).toHaveTextContent('12');
    expect(screen.getByTestId('metric-bindings')).toHaveTextContent('8');
    expect(screen.getByTestId('metric-activeUsers')).toHaveTextContent('25');
    expect(screen.getByTestId('metric-dauAverage')).toHaveTextContent('4.5');
    expect(screen.getByTestId('metric-wau')).toHaveTextContent('19');
    expect(screen.getByTestId('metric-gameRounds')).toHaveTextContent('30');
    expect(screen.getByTestId('metric-gamePlayers')).toHaveTextContent('7');
    expect(screen.getByTestId('metric-taskClaimsInRange')).toHaveTextContent('6');
    expect(screen.getByTestId('metric-retention-day1')).toHaveTextContent('50%（2/4）');
    expect(screen.getByTestId('metric-retention-day7')).toHaveTextContent('25%（1/4）');
    expect(screen.getByTestId('hp-grantedTotal')).toHaveTextContent('100');
    expect(screen.getByTestId('hp-inflationRatio')).toHaveTextContent('11.11');
    expect(screen.getByTestId('dau-row-2026-12-29')).toHaveTextContent('6');
    expect(screen.getByTestId('games-by-code')).toHaveTextContent('parity');
    expect(screen.getByTestId('channel-total-conversionRate')).toHaveTextContent('50%');
    expect(screen.getByTestId('channel-funnel-telegram')).toHaveTextContent('100%');
    expect(screen.getByTestId('channel-funnel-unattributed')).toHaveTextContent('未归因');
    expect(screen.getByTestId('channel-series-2026-12-23')).toHaveTextContent('100%');

    const body = document.body.textContent ?? '';
    expect(body).not.toMatch(/提现|充值|投注|下注|赔率|现金/);
  });

  it('时间范围查询：参数拼进两个请求；超过 90 天/倒置给出提示且不发请求', async () => {
    render(<AnalyticsPage />);
    await screen.findByTestId('analytics-range');

    fireEvent.change(screen.getByLabelText('开始日期（含）'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('结束日期（含）'), { target: { value: '2026-12-10' } });
    fireEvent.click(screen.getByRole('button', { name: /查询/ }));
    await waitFor(() => {
      expect(m.request).toHaveBeenCalledWith('/api/admin/analytics/overview?from=2026-12-01&to=2026-12-10');
      expect(m.request).toHaveBeenCalledWith('/api/admin/analytics/channels?from=2026-12-01&to=2026-12-10');
    });

    const before = m.request.mock.calls.length;
    fireEvent.change(screen.getByLabelText('开始日期（含）'), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByLabelText('结束日期（含）'), { target: { value: '2026-06-01' } });
    fireEvent.click(screen.getByRole('button', { name: /查询/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('时间跨度不能超过 90 天');
    expect(m.request.mock.calls.length).toBe(before);

    fireEvent.change(screen.getByLabelText('开始日期（含）'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('结束日期（含）'), { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: /查询/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('开始日期不能晚于结束日期');
    expect(m.request.mock.calls.length).toBe(before);

    fireEvent.click(screen.getByRole('button', { name: /重置为最近 7 天/ }));
    await waitFor(() =>
      expect(m.request).toHaveBeenLastCalledWith('/api/admin/analytics/channels'),
    );
  });

  it('空库全 0 / 空态：不显示任何模拟值', async () => {
    m.request.mockImplementation(async (path: string) => {
      if (path.startsWith('/api/admin/analytics/overview')) return EMPTY_OVERVIEW;
      if (path.startsWith('/api/admin/analytics/channels')) return EMPTY_CHANNELS;
      throw new Error(`Unexpected request ${path}`);
    });
    render(<AnalyticsPage />);
    await screen.findByTestId('analytics-range');
    for (const id of [
      'metric-newUsers',
      'metric-bindings',
      'metric-activeUsers',
      'metric-dauAverage',
      'metric-wau',
      'metric-gameRounds',
      'metric-gamePlayers',
      'metric-taskClaimsInRange',
      'hp-grantedTotal',
      'hp-grantedInRange',
      'hp-spentInRange',
      'hp-netInRange',
      'hp-circulatingBalance',
      'hp-inflationRatio',
      'hp-balancePerActive',
      'hp-activeUsers',
      'channel-total-newUsers',
      'channel-total-bindings',
      'channel-total-activations',
      'channel-total-conversionRate',
    ]) {
      expect(screen.getByTestId(id), id).toHaveTextContent('0');
    }
    expect(screen.getByTestId('metric-retention-day1')).toHaveTextContent('0%（0/0）');
    expect(screen.getByText('暂无每日活跃数据')).toBeInTheDocument();
    expect(screen.getByText('暂无游戏数据')).toBeInTheDocument();
    expect(screen.getByText('暂无渠道数据')).toBeInTheDocument();
    expect(screen.getByText('暂无渠道趋势数据')).toBeInTheDocument();
  });

  it('viewer 只读：仅 GET 请求，按钮只有查询/重置/刷新', async () => {
    render(<AnalyticsPage />);
    await screen.findByTestId('analytics-range');
    const labels = screen.getAllByRole('button').map((button) => button.textContent?.trim());
    expect(labels.every((label) => label === '刷新' || label === '查询' || label === '重置为最近 7 天')).toBe(true);
    expect(m.request.mock.calls.every((call) => !call[1] || !call[1].method || call[1].method === 'GET')).toBe(true);
  });

  it('flag 关闭：显示未开启，不发业务请求', async () => {
    m.flags = [];
    render(<AnalyticsPage />);
    expect(await screen.findByText('运营统计未开启')).toBeInTheDocument();
    expect(screen.getByText(/v05\.analytics/)).toBeInTheDocument();
    expect(m.request).not.toHaveBeenCalled();
  });

  it('接口 403 FEATURE_DISABLED：显示未开启说明与重试', async () => {
    m.request.mockRejectedValue(new ApiError(403, 'FEATURE_DISABLED'));
    render(<AnalyticsPage />);
    expect(await screen.findByText('运营统计未开启')).toBeInTheDocument();
    expect(screen.getByText(/v05\.analytics/)).toBeInTheDocument();
    expect(screen.queryByTestId('analytics-range')).not.toBeInTheDocument();
  });

  it('工具函数：范围校验、路径拼接、UTC+7 时间窗转换与渠道标签', () => {
    expect(rangeDays('2026-12-23', '2026-12-29')).toBe(7);
    expect(validateAnalyticsRange('', '')).toBeNull();
    expect(validateAnalyticsRange('2026-01-01', '2026-03-31')).toBeNull();
    expect(validateAnalyticsRange('2026-01-01', '2026-04-01')).toContain('不能超过 90 天');
    expect(validateAnalyticsRange('2026/01/01', '')).toContain('YYYY-MM-DD');
    expect(buildAnalyticsPaths({ from: '', to: '' })).toEqual({
      overview: '/api/admin/analytics/overview',
      channels: '/api/admin/analytics/channels',
    });
    expect(buildAnalyticsPaths({ from: '2026-12-01', to: '2026-12-10' }).channels).toBe(
      '/api/admin/analytics/channels?from=2026-12-01&to=2026-12-10',
    );
    expect(phnomPenhInputFromIso('2026-12-29T03:00:00.000Z')).toBe('2026-12-29T10:00');
    expect(isoFromPhnomPenhInput('2026-12-29T10:00')).toBe('2026-12-29T03:00:00.000Z');
    expect(isoFromPhnomPenhInput('not-a-date')).toBeNull();
    expect(analyticsChannelLabel('telegram')).toBe('Telegram 直接打开');
    expect(analyticsChannelLabel('custom')).toBe('custom');
  });
});
