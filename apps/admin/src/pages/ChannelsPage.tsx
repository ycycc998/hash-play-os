import * as React from 'react';
import { API_PATHS, type AdminInviteChannelsResponse } from '@hash-play/shared-types';
import { Link2, Radio, RefreshCw, TrendingUp } from 'lucide-react';
import { PageHeader } from '@admin/components/PageHeader';
import { EmptyTable, ErrorState, TableSkeleton } from '@admin/components/States';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent } from '@admin/components/ui/card';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { isApiError } from '@admin/lib/api';
import { channelLabel } from '@admin/lib/labels';
import { cn, formatNumber, formatPercent } from '@admin/lib/utils';

export function ChannelsPage() {
  const { request } = useAdminAuth();
  const [data, setData] = React.useState<AdminInviteChannelsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    try {
      const res = await request<AdminInviteChannelsResponse>(API_PATHS.adminInviteChannels);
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
  }, [request]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const items = data?.items ?? [];
  const totalBindings = data?.total ?? 0;
  const totalLast7Days = items.reduce((sum, item) => sum + item.last7Days, 0);
  const topChannel = items.length > 0 ? [...items].sort((a, b) => b.bindings - a.bindings)[0] : null;
  const maxBindings = Math.max(0, ...items.map((item) => item.bindings));

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="邀请渠道"
        description="按来源渠道统计的邀请绑定数据，固定包含 telegram / share_link / direct / unknown 四类。"
        actions={
          <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
            <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
            刷新
          </Button>
        }
      />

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
            <TableSkeleton rows={4} cols={4} />
          </Card>
        </div>
      )}

      {!loading && errorCode && <ErrorState code={errorCode} onRetry={() => void load()} />}

      {data && (
        <>
          <div className="mb-5 grid grid-cols-1 gap-3.5 md:grid-cols-3">
            <Card>
              <CardContent className="flex items-center gap-3.5 p-4.5">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                  <Link2 className="size-[18px]" aria-hidden="true" />
                </span>
                <div>
                  <div className="text-[12.5px] text-muted-foreground">总绑定数</div>
                  <div className="mt-1 text-[24px] leading-none font-bold tabular-nums">
                    {formatNumber(totalBindings, 'zh')}
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-3.5 p-4.5">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-success/12 text-success">
                  <TrendingUp className="size-[18px]" aria-hidden="true" />
                </span>
                <div>
                  <div className="text-[12.5px] text-muted-foreground">近 7 天新增绑定</div>
                  <div className="mt-1 text-[24px] leading-none font-bold tabular-nums">
                    {formatNumber(totalLast7Days, 'zh')}
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center gap-3.5 p-4.5">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-warning/15 text-warning">
                  <Radio className="size-[18px]" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="text-[12.5px] text-muted-foreground">绑定最多的渠道</div>
                  <div className="mt-1 truncate text-[17px] leading-tight font-bold">
                    {topChannel && topChannel.bindings > 0 ? channelLabel(topChannel.channel) : '暂无绑定'}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-[13px]" data-testid="channels-table">
                <thead>
                  <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                    <th className="px-4 py-3 font-medium">渠道</th>
                    <th className="px-4 py-3 font-medium">渠道标识</th>
                    <th className="px-4 py-3 text-right font-medium">绑定数</th>
                    <th className="px-4 py-3 text-right font-medium">近 7 天新增</th>
                    <th className="px-4 py-3 text-right font-medium">占比</th>
                    <th className="w-[32%] px-4 py-3 font-medium">分布</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && !data && (
                    <tr>
                      <td colSpan={6} className="p-0">
                        <TableSkeleton rows={4} cols={4} />
                      </td>
                    </tr>
                  )}

                  {items.length === 0 && (
                    <EmptyTable colSpan={6}>暂无渠道数据</EmptyTable>
                  )}

                  {items.map((item) => {
                    const width = maxBindings > 0 ? Math.max(item.bindings > 0 ? 3 : 0, (item.bindings / maxBindings) * 100) : 0;
                    return (
                      <tr
                        key={item.channel}
                        data-testid={`channel-row-${item.channel}`}
                        className="border-b border-border/50 last:border-0 hover:bg-secondary/25"
                      >
                        <td className="px-4 py-3.5 font-medium">{channelLabel(item.channel)}</td>
                        <td className="px-4 py-3.5 font-mono text-[12px] text-muted-foreground">{item.channel}</td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums">
                          {formatNumber(item.bindings, 'zh')}
                        </td>
                        <td className="px-4 py-3.5 text-right tabular-nums">
                          {formatNumber(item.last7Days, 'zh')}
                        </td>
                        <td className="px-4 py-3.5 text-right tabular-nums">
                          {formatPercent(item.share, 'zh')}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="h-2 overflow-hidden rounded-full bg-secondary">
                            <div
                              className={cn('h-full rounded-full', item.bindings > 0 ? 'brand-gradient' : 'bg-transparent')}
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
              占比 = 该渠道绑定数 / 全部绑定数 × 100%，保留两位小数；无任何绑定时全部为 0。
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
