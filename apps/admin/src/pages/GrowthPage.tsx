import * as React from 'react';
import {
  API_PATHS,
  type GrowthFunnelResponse,
  type GrowthFunnelWindowName,
} from '@hash-play/shared-types';
import { Filter, RefreshCw, RotateCcw, TrendingUp } from 'lucide-react';
import { PageHeader } from '@admin/components/PageHeader';
import { ErrorState, TableSkeleton } from '@admin/components/States';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent } from '@admin/components/ui/card';
import { Input } from '@admin/components/ui/input';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { isApiError } from '@admin/lib/api';
import { shareChannelLabel } from '@admin/lib/labels';
import { cn, formatNumber, formatPercent } from '@admin/lib/utils';

/** 漏斗窗口中文名（顺序与接口 windows 一致） */
export const FUNNEL_WINDOW_LABELS: Record<GrowthFunnelWindowName, string> = {
  landing_view: '落地页曝光',
  auth_success: '登录成功',
  invite_bound: '邀请绑定',
  activation_first: '首次激活',
  share_click: '分享点击',
};

const WINDOW_HINTS: Record<GrowthFunnelWindowName, string> = {
  landing_view: '带邀请参数进入小程序的曝光上报',
  auth_success: 'Telegram 登录成功次数',
  invite_bound: '首次有效邀请绑定成功数',
  activation_first: '新用户完成第一局（激活）人数',
  share_click: '用户点击分享的次数',
};

const MAX_RANGE_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 按自然日计算区间天数（含首尾）；格式非法返回 NaN */
export function funnelRangeDays(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00.000Z`);
  const b = Date.parse(`${to}T00:00:00.000Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.NaN;
  return Math.round((b - a) / DAY_MS) + 1;
}

/** 前端预校验（与后端同口径）：返回中文错误，没问题返回 null */
export function validateFunnelRange(from: string, to: string): string | null {
  if (!from && !to) return null;
  if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && !/^\d{4}-\d{2}-\d{2}$/.test(to))) {
    return '日期格式应为 YYYY-MM-DD';
  }
  if (from && to) {
    const days = funnelRangeDays(from, to);
    if (!Number.isFinite(days)) return '日期格式应为 YYYY-MM-DD';
    if (days < 1) return '开始日期不能晚于结束日期';
    if (days > MAX_RANGE_DAYS) return `时间跨度不能超过 ${MAX_RANGE_DAYS} 天`;
  }
  return null;
}

function buildFunnelPath(from: string, to: string): string {
  const qs = new URLSearchParams();
  if (from) qs.set('from', from);
  if (to) qs.set('to', to);
  const query = qs.toString();
  return query ? `${API_PATHS.adminAnalyticsFunnel}?${query}` : API_PATHS.adminAnalyticsFunnel;
}

export function GrowthPage() {
  const { request } = useAdminAuth();
  const [draftFrom, setDraftFrom] = React.useState('');
  const [draftTo, setDraftTo] = React.useState('');
  const [applied, setApplied] = React.useState({ from: '', to: '' });
  const [data, setData] = React.useState<GrowthFunnelResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const seqRef = React.useRef(0);

  const load = React.useCallback(
    async (range: { from: string; to: string }) => {
      const seq = ++seqRef.current;
      setLoading(true);
      setErrorCode(null);
      try {
        const res = await request<GrowthFunnelResponse>(buildFunnelPath(range.from, range.to));
        if (seq !== seqRef.current) return;
        setData(res);
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (!(isApiError(error) && error.status === 401)) {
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
    const message = validateFunnelRange(draftFrom, draftTo);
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

  const windows = data?.windows ?? [];
  const channels = data?.byChannel ?? [];
  const rewards = data?.rewards ?? { granted: 0, pendingReview: 0, reversed: 0, denied: 0 };
  const maxActivations = Math.max(0, ...channels.map((row) => row.activations));

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="增长漏斗"
        description="Telegram 分享获客的只读看板：窗口计数、细分渠道与邀请激励均来自真实数据，没有数据时显示 0。"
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
              <label htmlFor="funnel-from" className="mb-1.5 block text-[12.5px] text-muted-foreground">
                开始日期（含）
              </label>
              <Input
                id="funnel-from"
                type="date"
                value={draftFrom}
                max={draftTo || undefined}
                onChange={(event) => setDraftFrom(event.target.value)}
              />
            </div>
            <div className="min-w-[150px]">
              <label htmlFor="funnel-to" className="mb-1.5 block text-[12.5px] text-muted-foreground">
                结束日期（含）
              </label>
              <Input
                id="funnel-to"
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
              不填写时为最近 7 天（含今天）；日期按 Asia/Phnom_Penh（UTC+7）自然日，最长 {MAX_RANGE_DAYS} 天。
            </p>
          </form>

          {formError && (
            <p role="alert" className="mt-3 rounded-xl border border-destructive/30 bg-destructive/8 px-3.5 py-2.5 text-[13px] text-destructive">
              {formError}
            </p>
          )}
        </CardContent>
      </Card>

      {loading && !data && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
            {[0, 1, 2].map((key) => (
              <Card key={key}>
                <CardContent className="h-[104px] animate-pulse" />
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
          title={errorCode === 'FEATURE_DISABLED' ? '增长漏斗未开启' : undefined}
          description={
            errorCode === 'FEATURE_DISABLED'
              ? '功能开关 v05.growth_funnel 当前为关闭状态，由超级管理员开启后即可查看。'
              : errorCode === 'VALIDATION_ERROR'
                ? '查询范围无效：请确认开始日期不晚于结束日期，且时间跨度不超过 90 天。'
                : undefined
          }
          onRetry={() => void load(applied)}
        />
      )}

      {data && (
        <>
          <p className="mb-4 text-[12.5px] text-muted-foreground" data-testid="funnel-range">
            统计区间：{data.from} ~ {data.to}（{data.days} 天，{data.timezone}）
          </p>

          <Card className="mb-5">
            <CardContent className="p-4.5">
              <h2 className="mb-3 flex items-center gap-2 text-[14px] font-semibold">
                <Filter className="size-4 text-primary" aria-hidden="true" />
                漏斗窗口
              </h2>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5" data-testid="funnel-windows">
                {windows.map((win) => (
                  <div
                    key={win.name}
                    data-testid={`funnel-window-${win.name}`}
                    className="rounded-xl border border-border/70 bg-secondary/35 p-3.5"
                  >
                    <div className="text-[12px] text-muted-foreground">{FUNNEL_WINDOW_LABELS[win.name]}</div>
                    <div className="mt-1 text-[22px] leading-none font-bold tabular-nums">
                      {formatNumber(win.count, 'zh')}
                    </div>
                    <div className="mt-1.5 text-[11px] leading-snug text-muted-foreground">{WINDOW_HINTS[win.name]}</div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card className="mb-5 overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
              <h2 className="flex items-center gap-2 text-[14px] font-semibold">
                <TrendingUp className="size-4 text-primary" aria-hidden="true" />
                按细分渠道
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-[13px]" data-testid="funnel-channels-table">
                <thead>
                  <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                    <th className="px-4 py-3 font-medium">细分渠道</th>
                    <th className="px-4 py-3 font-medium">渠道标识</th>
                    <th className="px-4 py-3 text-right font-medium">落地页曝光</th>
                    <th className="px-4 py-3 text-right font-medium">绑定数</th>
                    <th className="px-4 py-3 text-right font-medium">激活数</th>
                    <th className="px-4 py-3 text-right font-medium">激活转化率</th>
                    <th className="w-[20%] px-4 py-3 font-medium">激活分布</th>
                  </tr>
                </thead>
                <tbody>
                  {channels.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-14 text-center text-[13.5px] text-muted-foreground">
                        暂无渠道数据
                      </td>
                    </tr>
                  )}
                  {channels.map((row) => {
                    const width =
                      maxActivations > 0
                        ? Math.max(row.activations > 0 ? 3 : 0, (row.activations / maxActivations) * 100)
                        : 0;
                    return (
                      <tr
                        key={row.shareChannel}
                        data-testid={`funnel-channel-${row.shareChannel}`}
                        className="border-b border-border/50 last:border-0 hover:bg-secondary/25"
                      >
                        <td className="px-4 py-3.5 font-medium">{shareChannelLabel(row.shareChannel)}</td>
                        <td className="px-4 py-3.5 font-mono text-[12px] text-muted-foreground">{row.shareChannel}</td>
                        <td className="px-4 py-3.5 text-right tabular-nums">{formatNumber(row.opens, 'zh')}</td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums">
                          {formatNumber(row.signups, 'zh')}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums">
                          {formatNumber(row.activations, 'zh')}
                        </td>
                        <td className="px-4 py-3.5 text-right tabular-nums">
                          {formatPercent(row.activationRate, 'zh')}
                        </td>
                        <td className="px-4 py-3.5">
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
            <div className="border-t border-border/70 px-4 py-3 text-[12px] text-muted-foreground">
              激活转化率 = 激活数 / 绑定数 × 100%，保留两位小数；绑定数为 0 时为 0。未归因绑定（老数据，无渠道后缀）：
              <span className="font-semibold tabular-nums" data-testid="funnel-unattributed">
                {formatNumber(data.unattributedSignups, 'zh')}
              </span>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <CardContent className="p-4.5">
              <h2 className="mb-3 text-[14px] font-semibold">邀请激励（被邀请人首局完成后发放）</h2>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="funnel-rewards">
                <div className="rounded-xl border border-border/70 bg-secondary/35 p-3.5" data-testid="funnel-reward-granted">
                  <div className="text-[12px] text-muted-foreground">已发放</div>
                  <div className="mt-1 text-[22px] leading-none font-bold tabular-nums">{formatNumber(rewards.granted, 'zh')}</div>
                </div>
                <div className="rounded-xl border border-border/70 bg-secondary/35 p-3.5" data-testid="funnel-reward-pending">
                  <div className="text-[12px] text-muted-foreground">待审核</div>
                  <div className="mt-1 text-[22px] leading-none font-bold tabular-nums">
                    {formatNumber(rewards.pendingReview, 'zh')}
                  </div>
                </div>
                <div className="rounded-xl border border-border/70 bg-secondary/35 p-3.5" data-testid="funnel-reward-reversed">
                  <div className="text-[12px] text-muted-foreground">已冲正</div>
                  <div className="mt-1 text-[22px] leading-none font-bold tabular-nums">
                    {formatNumber(rewards.reversed, 'zh')}
                  </div>
                </div>
                <div className="rounded-xl border border-border/70 bg-secondary/35 p-3.5" data-testid="funnel-reward-denied">
                  <div className="text-[12px] text-muted-foreground">超限拒绝</div>
                  <div className="mt-1 text-[22px] leading-none font-bold tabular-nums">{formatNumber(rewards.denied, 'zh')}</div>
                </div>
              </div>
              <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
                激励为固定的站内娱乐积分（HP / XP），与输赢无关，不可交易、不可兑现。待审核 = 同一邀请人 1 小时内绑定达到 6 个后进入人工审核，不计入已发放。
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
