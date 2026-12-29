import * as React from 'react';
import {
  API_PATHS,
  type AdminAnalyticsChannelsResponse,
  type AdminAnalyticsOverviewResponse,
} from '@hash-play/shared-types';
import { Activity, BarChart3, Filter, RefreshCw, RotateCcw, TrendingUp, Users } from 'lucide-react';
import { FeatureDisabledCard, FeatureLoadingCard } from '@admin/components/FeatureGate';
import { PageHeader } from '@admin/components/PageHeader';
import { ErrorState, TableSkeleton } from '@admin/components/States';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent } from '@admin/components/ui/card';
import { Input } from '@admin/components/ui/input';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { useAdminFeatureFlags } from '@admin/contexts/AdminFeatureFlagsContext';
import { isApiError } from '@admin/lib/api';
import {
  MAX_ANALYTICS_RANGE_DAYS,
  analyticsChannelLabel,
  formatRetention,
  validateAnalyticsRange,
} from '@admin/lib/v05';
import { cn, formatDateTime, formatNumber, formatPercent } from '@admin/lib/utils';

interface AnalyticsRange {
  from: string;
  to: string;
}

export function buildAnalyticsPaths(range: AnalyticsRange): { overview: string; channels: string } {
  const qs = new URLSearchParams();
  if (range.from) qs.set('from', range.from);
  if (range.to) qs.set('to', range.to);
  const query = qs.toString();
  const withQuery = (base: string) => (query ? `${base}?${query}` : base);
  return {
    overview: withQuery(API_PATHS.adminAnalyticsOverview),
    channels: withQuery(API_PATHS.adminAnalyticsChannels),
  };
}

export function AnalyticsPage() {
  const flags = useAdminFeatureFlags();
  const enabled = flags.enabled('v05.analytics');
  if (flags.loading && !enabled) return <FeatureLoadingCard />;
  if (!enabled) return <FeatureDisabledCard title="运营统计" flagKey="v05.analytics" />;
  return <AnalyticsPageInner />;
}

function MetricCard({
  label,
  value,
  hint,
  testId,
}: {
  label: string;
  value: string;
  hint?: string;
  testId: string;
}) {
  return (
    <div
      data-testid={testId}
      className="rounded-xl border border-border/70 bg-secondary/35 p-3.5"
    >
      <div className="text-[12px] text-muted-foreground">{label}</div>
      <div className="mt-1 text-[22px] leading-none font-bold tabular-nums">{value}</div>
      {hint && <div className="mt-1.5 text-[11px] leading-snug text-muted-foreground">{hint}</div>}
    </div>
  );
}

function AnalyticsPageInner() {
  const { request } = useAdminAuth();
  const [draftFrom, setDraftFrom] = React.useState('');
  const [draftTo, setDraftTo] = React.useState('');
  const [applied, setApplied] = React.useState<AnalyticsRange>({ from: '', to: '' });
  const [overview, setOverview] = React.useState<AdminAnalyticsOverviewResponse | null>(null);
  const [channels, setChannels] = React.useState<AdminAnalyticsChannelsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const seqRef = React.useRef(0);

  const load = React.useCallback(
    async (range: AnalyticsRange) => {
      const seq = ++seqRef.current;
      setLoading(true);
      setErrorCode(null);
      const paths = buildAnalyticsPaths(range);
      try {
        const [overviewRes, channelsRes] = await Promise.all([
          request<AdminAnalyticsOverviewResponse>(paths.overview),
          request<AdminAnalyticsChannelsResponse>(paths.channels),
        ]);
        if (seq !== seqRef.current) return;
        setOverview(overviewRes);
        setChannels(channelsRes);
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (!(isApiError(error) && error.status === 401)) {
          setOverview(null);
          setChannels(null);
          setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
        }
      } finally {
        if (seq === seqRef.current) setLoading(false);
      }
    },
    [request],
  );

  React.useEffect(() => {
    void load(applied);
  }, [load, applied]);

  const handleQuery = (event: React.FormEvent) => {
    event.preventDefault();
    const message = validateAnalyticsRange(draftFrom, draftTo);
    if (message) {
      setFormError(message);
      return;
    }
    setFormError(null);
    setApplied({ from: draftFrom, to: draftTo });
  };

  const handleReset = () => {
    setDraftFrom('');
    setDraftTo('');
    setFormError(null);
    setApplied({ from: '', to: '' });
  };

  const hasData = overview !== null && channels !== null;
  const funnel = channels?.funnel ?? [];
  const series = channels?.series ?? [];
  const dauSeries = overview?.dauSeries ?? [];
  const gamesByCode = overview?.gamesByCode ?? [];
  const maxActivations = Math.max(0, ...funnel.map((row) => row.activations));

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="运营统计"
        description="渠道趋势与运营指标看板：全部数字来自真实表聚合，空库显示 0 / 空态；口径为 Asia/Phnom_Penh（UTC+7）自然日，跨度最长 90 天。"
        actions={
          <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load(applied)}>
            <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
            刷新
          </Button>
        }
      />

      <Card className="mb-5">
        <CardContent className="p-4.5">
          <form onSubmit={handleQuery} className="flex flex-wrap items-end gap-3" noValidate>
            <div className="min-w-[150px]">
              <label htmlFor="analytics-from" className="mb-1.5 block text-[12.5px] text-muted-foreground">
                开始日期（含）
              </label>
              <Input
                id="analytics-from"
                type="date"
                value={draftFrom}
                max={draftTo || undefined}
                onChange={(event) => setDraftFrom(event.target.value)}
              />
            </div>
            <div className="min-w-[150px]">
              <label htmlFor="analytics-to" className="mb-1.5 block text-[12.5px] text-muted-foreground">
                结束日期（含）
              </label>
              <Input
                id="analytics-to"
                type="date"
                value={draftTo}
                min={draftFrom || undefined}
                onChange={(event) => setDraftTo(event.target.value)}
              />
            </div>
            <Button type="submit" size="sm" disabled={loading}>
              <Filter aria-hidden="true" />
              查询
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={loading} onClick={handleReset}>
              <RotateCcw aria-hidden="true" />
              重置为最近 7 天
            </Button>
            <p className="w-full text-[12px] text-muted-foreground">
              不填写时为最近 7 天（含今天）；日期按 Asia/Phnom_Penh（UTC+7）自然日，最长 {MAX_ANALYTICS_RANGE_DAYS} 天。
            </p>
          </form>

          {formError && (
            <p
              role="alert"
              className="mt-3 rounded-xl border border-destructive/30 bg-destructive/8 px-3.5 py-2.5 text-[13px] text-destructive"
            >
              {formError}
            </p>
          )}
        </CardContent>
      </Card>

      {loading && !hasData && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
            {[0, 1, 2, 3].map((key) => (
              <Card key={key}>
                <CardContent className="h-[96px] animate-pulse" />
              </Card>
            ))}
          </div>
          <Card>
            <TableSkeleton rows={4} cols={5} />
          </Card>
        </div>
      )}

      {!loading && errorCode && (
        <ErrorState
          code={errorCode}
          title={errorCode === 'FEATURE_DISABLED' ? '运营统计未开启' : undefined}
          description={
            errorCode === 'FEATURE_DISABLED'
              ? '功能开关 v05.analytics 当前为关闭状态，由超级管理员开启后即可查看。'
              : errorCode === 'VALIDATION_ERROR'
                ? '查询范围无效：请确认开始日期不晚于结束日期，且时间跨度不超过 90 天。'
                : undefined
          }
          onRetry={() => void load(applied)}
        />
      )}

      {overview && channels && (
        <>
          <p className="mb-4 text-[12.5px] text-muted-foreground" data-testid="analytics-range">
            统计区间：{overview.from} ~ {overview.to}（{overview.days} 天，{overview.timezone}，UTC+
            {overview.utcOffsetMinutes / 60}；生成于 {formatDateTime(overview.generatedAt, 'zh')}）
          </p>

          <Card className="mb-5">
            <CardContent className="p-4.5">
              <h2 className="mb-3 flex items-center gap-2 text-[14px] font-semibold">
                <BarChart3 className="size-4 text-primary" aria-hidden="true" />
                核心指标
              </h2>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <MetricCard
                  label="新增用户"
                  value={formatNumber(overview.newUsers, 'zh')}
                  testId="metric-newUsers"
                />
                <MetricCard
                  label="邀请绑定数"
                  value={formatNumber(overview.bindings, 'zh')}
                  testId="metric-bindings"
                />
                <MetricCard
                  label="活跃用户"
                  value={formatNumber(overview.activeUsers, 'zh')}
                  testId="metric-activeUsers"
                />
                <MetricCard
                  label="日均 DAU"
                  value={formatNumber(overview.dauAverage, 'zh')}
                  testId="metric-dauAverage"
                />
                <MetricCard
                  label="WAU（截至结束日近 7 天）"
                  value={formatNumber(overview.wau, 'zh')}
                  testId="metric-wau"
                />
                <MetricCard
                  label="游戏局数"
                  value={formatNumber(overview.gameRounds, 'zh')}
                  testId="metric-gameRounds"
                />
                <MetricCard
                  label="参与游戏人数"
                  value={formatNumber(overview.gamePlayers, 'zh')}
                  testId="metric-gamePlayers"
                />
                <MetricCard
                  label="区间任务领取"
                  value={formatNumber(overview.taskClaimsInRange, 'zh')}
                  testId="metric-taskClaimsInRange"
                />
              </div>
            </CardContent>
          </Card>

          <div className="mb-5 grid grid-cols-1 gap-5 xl:grid-cols-2">
            <Card>
              <CardContent className="p-4.5">
                <h2 className="mb-3 flex items-center gap-2 text-[14px] font-semibold">
                  <Users className="size-4 text-primary" aria-hidden="true" />
                  留存（按注册 cohort）
                </h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <MetricCard
                    label="次日留存（D+1）"
                    value={formatRetention(overview.retention.day1)}
                    testId="metric-retention-day1"
                  />
                  <MetricCard
                    label="7 日留存（D+7）"
                    value={formatRetention(overview.retention.day7)}
                    testId="metric-retention-day7"
                  />
                </div>
                <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
                  留存按 Asia/Phnom_Penh 自然日：cohort 为区间内注册用户，活跃 = events ∪ game_rounds；无数据时显示 0（0/0）。
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4.5">
                <h2 className="mb-3 flex items-center gap-2 text-[14px] font-semibold">
                  <Activity className="size-4 text-primary" aria-hidden="true" />
                  HP 发放与消耗（通胀监控）
                </h2>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                  <MetricCard
                    label="全时段发放累计"
                    value={formatNumber(overview.hp.grantedTotal, 'zh')}
                    testId="hp-grantedTotal"
                  />
                  <MetricCard
                    label="区间内发放"
                    value={formatNumber(overview.hp.grantedInRange, 'zh')}
                    testId="hp-grantedInRange"
                  />
                  <MetricCard
                    label="区间内消耗"
                    value={formatNumber(overview.hp.spentInRange, 'zh')}
                    testId="hp-spentInRange"
                  />
                  <MetricCard
                    label="区间净增"
                    value={formatNumber(overview.hp.netInRange, 'zh')}
                    testId="hp-netInRange"
                  />
                  <MetricCard
                    label="流通余额"
                    value={formatNumber(overview.hp.circulatingBalance, 'zh')}
                    testId="hp-circulatingBalance"
                  />
                  <MetricCard
                    label="通胀比（累计发放 / 活跃）"
                    value={formatNumber(overview.hp.inflationRatio, 'zh')}
                    testId="hp-inflationRatio"
                  />
                  <MetricCard
                    label="人均余额"
                    value={formatNumber(overview.hp.balancePerActive, 'zh')}
                    testId="hp-balancePerActive"
                  />
                  <MetricCard
                    label="HP 活跃用户"
                    value={formatNumber(overview.hp.activeUsers, 'zh')}
                    testId="hp-activeUsers"
                  />
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="mb-5 overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
              <h2 className="flex items-center gap-2 text-[14px] font-semibold">
                <TrendingUp className="size-4 text-primary" aria-hidden="true" />
                每日活跃用户（DAU）
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-[13px]" data-testid="dau-series-table">
                <thead>
                  <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                    <th className="px-4 py-3 font-medium">日期（UTC+7）</th>
                    <th className="px-4 py-3 text-right font-medium">活跃用户数</th>
                  </tr>
                </thead>
                <tbody>
                  {dauSeries.length === 0 && (
                    <tr>
                      <td colSpan={2} className="px-4 py-10 text-center text-[13px] text-muted-foreground">
                        暂无每日活跃数据
                      </td>
                    </tr>
                  )}
                  {dauSeries.map((point) => (
                    <tr
                      key={point.date}
                      data-testid={`dau-row-${point.date}`}
                      className="border-b border-border/50 last:border-0 hover:bg-secondary/25"
                    >
                      <td className="px-4 py-2.5 font-mono text-[12px]">{point.date}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {formatNumber(point.activeUsers, 'zh')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-border/70 px-4 py-3" data-testid="games-by-code">
              <div className="mb-2 text-[12.5px] font-medium">游戏局数分布</div>
              {gamesByCode.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">暂无游戏数据</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {gamesByCode.map((row) => (
                    <span
                      key={row.gameCode}
                      className="rounded-lg border border-border/70 bg-secondary/35 px-2.5 py-1 text-[12px]"
                    >
                      <span className="font-mono">{row.gameCode}</span>：
                      <span className="font-semibold tabular-nums">{formatNumber(row.rounds, 'zh')}</span> 局
                    </span>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <Card className="mb-5">
            <CardContent className="p-4.5">
              <h2 className="mb-3 flex items-center gap-2 text-[14px] font-semibold">
                <BarChart3 className="size-4 text-primary" aria-hidden="true" />
                渠道总览（粗渠道 invite_bindings.channel）
              </h2>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <MetricCard
                  label="新增用户"
                  value={formatNumber(channels.totals.newUsers, 'zh')}
                  testId="channel-total-newUsers"
                />
                <MetricCard
                  label="绑定数"
                  value={formatNumber(channels.totals.bindings, 'zh')}
                  testId="channel-total-bindings"
                />
                <MetricCard
                  label="激活数"
                  value={formatNumber(channels.totals.activations, 'zh')}
                  testId="channel-total-activations"
                />
                <MetricCard
                  label="激活转化率"
                  value={formatPercent(channels.totals.conversionRate, 'zh')}
                  testId="channel-total-conversionRate"
                />
              </div>
              <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
                激活转化率 = 激活数 / 绑定数 × 100%，保留两位小数；绑定数为 0 时为 0。留存：次日{' '}
                {formatRetention(channels.retention.day1)}，7 日 {formatRetention(channels.retention.day7)}。
              </p>
            </CardContent>
          </Card>

          <Card className="mb-5 overflow-hidden">
            <div className="border-b border-border/70 px-4 py-3">
              <h2 className="text-[14px] font-semibold">渠道转化漏斗</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-[13px]" data-testid="channels-funnel-table">
                <thead>
                  <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                    <th className="px-4 py-3 font-medium">渠道</th>
                    <th className="px-4 py-3 text-right font-medium">新增用户</th>
                    <th className="px-4 py-3 text-right font-medium">绑定数</th>
                    <th className="px-4 py-3 text-right font-medium">激活数</th>
                    <th className="px-4 py-3 text-right font-medium">转化率</th>
                    <th className="w-[20%] px-4 py-3 font-medium">激活分布</th>
                  </tr>
                </thead>
                <tbody>
                  {funnel.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-[13px] text-muted-foreground">
                        暂无渠道数据
                      </td>
                    </tr>
                  )}
                  {funnel.map((row) => {
                    const width =
                      maxActivations > 0
                        ? Math.max(row.activations > 0 ? 3 : 0, (row.activations / maxActivations) * 100)
                        : 0;
                    return (
                      <tr
                        key={row.channel}
                        data-testid={`channel-funnel-${row.channel}`}
                        className="border-b border-border/50 last:border-0 hover:bg-secondary/25"
                      >
                        <td className="px-4 py-3">
                          <span className="font-medium">{analyticsChannelLabel(row.channel)}</span>
                          <span className="ml-2 font-mono text-[11.5px] text-muted-foreground">{row.channel}</span>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{formatNumber(row.newUsers, 'zh')}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{formatNumber(row.bindings, 'zh')}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">
                          {formatNumber(row.activations, 'zh')}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatPercent(row.conversionRate, 'zh')}
                        </td>
                        <td className="px-4 py-3">
                          <div className="h-2 overflow-hidden rounded-full bg-secondary">
                            <div
                              className={cn('h-full rounded-full', row.activations > 0 ? 'brand-gradient' : 'bg-transparent')}
                              style={{ width: `${width}%` }}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-border/70 px-4 py-3">
              <h2 className="text-[14px] font-semibold">按日趋势</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-[13px]" data-testid="channels-series-table">
                <thead>
                  <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                    <th className="px-4 py-3 font-medium">日期（UTC+7）</th>
                    <th className="px-4 py-3 text-right font-medium">新增用户</th>
                    <th className="px-4 py-3 text-right font-medium">绑定数</th>
                    <th className="px-4 py-3 text-right font-medium">激活数</th>
                    <th className="px-4 py-3 text-right font-medium">转化率</th>
                  </tr>
                </thead>
                <tbody>
                  {series.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-12 text-center text-[13px] text-muted-foreground">
                        暂无渠道趋势数据
                      </td>
                    </tr>
                  )}
                  {series.map((point) => (
                    <tr
                      key={point.date}
                      data-testid={`channel-series-${point.date}`}
                      className="border-b border-border/50 last:border-0 hover:bg-secondary/25"
                    >
                      <td className="px-4 py-2.5 font-mono text-[12px]">{point.date}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatNumber(point.newUsers, 'zh')}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatNumber(point.bindings, 'zh')}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatNumber(point.activations, 'zh')}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {formatPercent(point.conversionRate, 'zh')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
