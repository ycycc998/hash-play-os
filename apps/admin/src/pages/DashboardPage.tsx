import * as React from 'react';
import {
  API_PATHS,
  type AdminDashboardResponse,
  type AdminUserListItem,
  type Paginated,
} from '@hash-play/shared-types';
import {
  Activity,
  ArrowUpRight,
  Ban,
  CalendarPlus,
  Link2,
  Percent,
  RefreshCw,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '@admin/components/PageHeader';
import { ErrorState } from '@admin/components/States';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@admin/components/ui/card';
import { Skeleton } from '@admin/components/ui/skeleton';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { isApiError } from '@admin/lib/api';
import { channelLabel } from '@admin/lib/labels';
import { cn, formatDateTime, formatNumber, formatPercent } from '@admin/lib/utils';

interface MetricCard {
  key: string;
  label: string;
  value: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: 'primary' | 'success' | 'danger' | 'neutral' | 'warning';
}

const TONE_CLASS: Record<MetricCard['tone'], string> = {
  primary: 'bg-accent text-accent-foreground',
  success: 'bg-success/12 text-success',
  danger: 'bg-destructive/10 text-destructive',
  neutral: 'bg-secondary text-secondary-foreground',
  warning: 'bg-warning/15 text-warning',
};

export function DashboardPage() {
  const { request } = useAdminAuth();
  const [data, setData] = React.useState<AdminDashboardResponse | null>(null);
  const [recentUsers, setRecentUsers] = React.useState<AdminUserListItem[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    try {
      const [dashboard, users] = await Promise.all([
        request<AdminDashboardResponse>(API_PATHS.adminDashboard),
        request<Paginated<AdminUserListItem>>(`${API_PATHS.adminUsers}?page=1&pageSize=5`),
      ]);
      if (seq !== seqRef.current) return;
      setData(dashboard);
      setRecentUsers(users.items);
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

  const metrics: MetricCard[] = data
    ? [
        {
          key: 'totalUsers',
          label: '总用户数',
          value: formatNumber(data.totalUsers, 'zh'),
          hint: '全部已注册用户',
          icon: Users,
          tone: 'primary',
        },
        {
          key: 'activeUsers',
          label: '活跃用户',
          value: formatNumber(data.activeUsers, 'zh'),
          hint: '当前状态正常的用户',
          icon: UserCheck,
          tone: 'success',
        },
        {
          key: 'bannedUsers',
          label: '已封禁用户',
          value: formatNumber(data.bannedUsers, 'zh'),
          hint: '当前处于封禁状态的用户',
          icon: Ban,
          tone: 'danger',
        },
        {
          key: 'boundInvites',
          label: '已绑定邀请',
          value: formatNumber(data.boundInvites, 'zh'),
          hint: '已绑定邀请人的用户数',
          icon: Link2,
          tone: 'primary',
        },
        {
          key: 'inviteConversionRate',
          label: '邀请转化率',
          value: formatPercent(data.inviteConversionRate, 'zh'),
          hint: '已绑定邀请 / 总用户',
          icon: Percent,
          tone: 'warning',
        },
        {
          key: 'todayNewUsers',
          label: '今日新增用户',
          value: formatNumber(data.todayNewUsers, 'zh'),
          hint: '今日注册的用户数',
          icon: UserPlus,
          tone: 'neutral',
        },
        {
          key: 'todayBindings',
          label: '今日新增绑定',
          value: formatNumber(data.todayBindings, 'zh'),
          hint: '今日完成的邀请绑定数',
          icon: CalendarPlus,
          tone: 'neutral',
        },
      ]
    : [];

  const channelTotal = data ? data.channels.reduce((sum, item) => sum + item.bindings, 0) : 0;
  const maxBindings = data ? Math.max(0, ...data.channels.map((c) => c.bindings)) : 0;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="仪表盘"
        description="HASH PLAY V0.1 实时运营概览，所有数字均来自真实数据库。"
        actions={
          <>
            {data && (
              <span className="text-[12px] text-muted-foreground">
                数据生成于 {formatDateTime(data.generatedAt, 'zh')}
              </span>
            )}
            <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
              <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
              刷新
            </Button>
          </>
        }
      />

      {loading && !data && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
            {Array.from({ length: 7 }).map((_, index) => (
              <Skeleton key={index} className="h-[118px] rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      )}

      {!loading && errorCode && <ErrorState code={errorCode} onRetry={() => void load()} />}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4" data-testid="dashboard-metrics">
            {metrics.map((metric, index) => {
              const Icon = metric.icon;
              return (
                <Card
                  key={metric.key}
                  data-testid={`metric-${metric.key}`}
                  className={cn(index === 0 && 'col-span-2 xl:col-span-1')}
                >
                  <CardContent className="p-4.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium text-muted-foreground">{metric.label}</div>
                        <div className="mt-2 text-[26px] leading-none font-bold tracking-tight tabular-nums">
                          {metric.value}
                        </div>
                      </div>
                      <span
                        className={cn(
                          'inline-flex size-9 shrink-0 items-center justify-center rounded-xl',
                          TONE_CLASS[metric.tone],
                        )}
                      >
                        <Icon className="size-[18px]" aria-hidden="true" />
                      </span>
                    </div>
                    <div className="mt-2.5 text-[11.5px] leading-snug text-muted-foreground/85">{metric.hint}</div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-5">
            <Card className="xl:col-span-2">
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>渠道绑定分布</CardTitle>
                  <p className="mt-1 text-[12px] text-muted-foreground">按绑定数统计的邀请来源渠道</p>
                </div>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/channels">
                    查看渠道
                    <ArrowUpRight aria-hidden="true" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                {data.channels.length === 0 || channelTotal === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-10 text-center">
                    <Activity className="size-7 text-muted-foreground/50" aria-hidden="true" />
                    <p className="mt-2 text-[13px] font-medium">暂无渠道绑定数据</p>
                    <p className="mt-1 text-[12px] text-muted-foreground">有用户通过邀请绑定后，这里会显示分布。</p>
                  </div>
                ) : (
                  <ul className="space-y-4">
                    {[...data.channels]
                      .sort((a, b) => b.bindings - a.bindings)
                      .map((item) => {
                        const width = maxBindings > 0 ? Math.max(2, Math.round((item.bindings / maxBindings) * 100)) : 0;
                        return (
                          <li key={item.channel}>
                            <div className="mb-1.5 flex items-center justify-between gap-2 text-[12.5px]">
                              <span className="font-medium">{channelLabel(item.channel)}</span>
                              <span className="text-muted-foreground tabular-nums">{item.bindings}</span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-secondary">
                              <div
                                className="brand-gradient h-full rounded-full transition-all"
                                style={{ width: `${width}%` }}
                              />
                            </div>
                          </li>
                        );
                      })}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card className="xl:col-span-3">
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>最新注册用户</CardTitle>
                  <p className="mt-1 text-[12px] text-muted-foreground">按注册时间倒序展示最近 5 位用户</p>
                </div>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/users">
                    查看全部
                    <ArrowUpRight aria-hidden="true" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent className="px-0 pb-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-y border-border/70 bg-secondary/35 text-[11.5px] text-muted-foreground">
                        <th className="px-4 py-2.5 font-medium">用户</th>
                        <th className="px-4 py-2.5 font-medium">Telegram ID（脱敏）</th>
                        <th className="px-4 py-2.5 font-medium">邀请码</th>
                        <th className="px-4 py-2.5 font-medium">状态</th>
                        <th className="px-4 py-2.5 font-medium">注册时间</th>
                        <th className="px-4 py-2.5" />
                      </tr>
                    </thead>
                    <tbody>
                      {recentUsers && recentUsers.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">
                            暂无注册用户
                          </td>
                        </tr>
                      )}
                      {(recentUsers ?? []).map((user) => (
                        <tr key={user.id} className="border-b border-border/50 last:border-0">
                          <td className="px-4 py-3">
                            <div className="font-medium">{user.displayName}</div>
                            <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                              {user.username ? `@${user.username}` : '未设置用户名'}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-[12px]">{user.telegramIdMasked}</td>
                          <td className="px-4 py-3 font-mono text-[12px] tracking-wider">{user.inviteCode}</td>
                          <td className="px-4 py-3">
                            <Badge variant={user.status === 'banned' ? 'destructive' : 'success'}>
                              {user.status === 'banned' ? '已封禁' : '正常'}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-[12px] whitespace-nowrap text-muted-foreground">
                            {formatDateTime(user.createdAt, 'zh')}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button asChild variant="ghost" size="sm">
                              <Link to={`/users/${user.id}`}>详情</Link>
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
