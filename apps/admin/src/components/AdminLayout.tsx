import * as React from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Blocks,
  CalendarRange,
  ChevronRight,
  Gift,
  Headset,
  LayoutDashboard,
  LogOut,
  Megaphone,
  MessageSquare,
  Palette,
  Radio,
  ScrollText,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  TrendingUp,
  Trophy,
  Users,
  Wrench,
} from 'lucide-react';
import { BrandMark } from '@admin/components/BrandMark';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { useAdminFeatureFlags } from '@admin/contexts/AdminFeatureFlagsContext';
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '@admin/lib/labels';
import { canWrite, cn } from '@admin/lib/utils';

const NAV_ITEMS = [
  { to: '/points', label: '积分中心', icon: LayoutDashboard, end: false },
  { to: '/tasks', label: '任务管理', icon: ScrollText, end: false },
  { to: '/', label: '仪表盘', icon: LayoutDashboard, end: true },
  { to: '/games', label: '游戏管理', icon: LayoutDashboard, end: false },
  { to: '/achievements', label: '成就管理', icon: Trophy, end: false },
  { to: '/cosmetics', label: '装饰管理', icon: Palette, end: false },
  { to: '/rewards', label: '权益管理', icon: Gift, end: false },
  { to: '/features', label: '功能开关', icon: SlidersHorizontal, end: false },
  { to: '/users', label: '用户管理', icon: Users, end: false },
  { to: '/tags', label: '用户标签', icon: Tag, end: false, flag: 'v05.crm' },
  { to: '/channels', label: '邀请渠道', icon: Radio, end: false },
  { to: '/analytics', label: '运营统计', icon: BarChart3, end: false, flag: 'v05.analytics' },
  { to: '/growth', label: '增长漏斗', icon: TrendingUp, end: false },
  { to: '/campaigns', label: '活动管理', icon: Megaphone, end: false, flag: 'v05.campaigns' },
  { to: '/messages', label: '消息派发', icon: Send, end: false, flag: 'v05.campaigns' },
  { to: '/feedback', label: '用户反馈', icon: MessageSquare, end: false, flag: 'v05.feedback' },
  { to: '/support', label: '客服中心', icon: Headset, end: false, flag: 'v10.support' },
  { to: '/risk', label: '风控审计', icon: AlertTriangle, end: false, flag: 'v10.risk' },
  { to: '/factory', label: '游戏工厂', icon: Wrench, end: false, flag: 'v10.factory' },
  { to: '/seasons', label: '赛季管理', icon: CalendarRange, end: false, flag: 'v11.seasons' },
  { to: '/third-party-apps', label: '第三方接入', icon: Blocks, end: false, flag: 'v10.third_party' },
  { to: '/membership', label: '会员与订阅', icon: Users, end: false, flag: 'v10.membership' },
  { to: '/ads', label: '广告位管理', icon: Megaphone, end: false, flag: 'v10.ads' },
  { to: '/audit-logs', label: '审计日志', icon: ScrollText, end: false },
] as const;

function currentTitle(pathname: string): string {
  if (pathname.startsWith('/points')) return '积分中心';
  if (pathname.startsWith('/tasks')) return '任务管理';
  if (pathname.startsWith('/games')) return '游戏管理';
  if (pathname.startsWith('/achievements')) return '成就管理';
  if (pathname.startsWith('/cosmetics')) return '装饰管理';
  if (pathname.startsWith('/rewards')) return '权益管理';
  if (pathname.startsWith('/features')) return '功能开关';
  if (pathname.startsWith('/users/')) return '用户详情';
  if (pathname.startsWith('/users')) return '用户管理';
  if (pathname.startsWith('/tags')) return '用户标签';
  if (pathname.startsWith('/channels')) return '邀请渠道';
  if (pathname.startsWith('/analytics')) return '运营统计';
  if (pathname.startsWith('/growth')) return '增长漏斗';
  if (pathname.startsWith('/campaigns')) return '活动管理';
  if (pathname.startsWith('/messages')) return '消息派发';
  if (pathname.startsWith('/feedback')) return '用户反馈';
  if (pathname.startsWith('/support')) return '客服中心';
  if (pathname.startsWith('/risk')) return '风控审计';
  if (pathname.startsWith('/factory')) return '游戏工厂';
  if (pathname.startsWith('/seasons')) return '赛季管理';
  if (pathname.startsWith('/third-party-apps')) return '第三方接入';
  if (pathname.startsWith('/membership')) return '会员与订阅';
  if (pathname.startsWith('/ads')) return '广告位管理';
  if (pathname.startsWith('/audit-logs')) return '审计日志';
  return '仪表盘';
}

function NavItems({ onNavigate }: { onNavigate?: () => void }) {
  const flags = useAdminFeatureFlags();
  const visibleItems = NAV_ITEMS.filter((item) => !('flag' in item) || flags.enabled(item.flag));
  return (
    <nav className="space-y-1" aria-label="管理后台导航">
      {visibleItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                isActive
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon className="size-[18px]" strokeWidth={isActive ? 2.2 : 1.9} aria-hidden="true" />
                <span>{item.label}</span>
                {isActive && <ChevronRight className="ml-auto size-3.5 opacity-60" aria-hidden="true" />}
              </>
            )}
          </NavLink>
        );
      })}
    </nav>
  );
}

export function AdminLayout() {
  const { admin, logout } = useAdminAuth();
  const location = useLocation();
  const [loggingOut, setLoggingOut] = React.useState(false);
  const writable = canWrite(admin?.role);
  const flags = useAdminFeatureFlags();
  const visibleNavItems = NAV_ITEMS.filter((item) => !('flag' in item) || flags.enabled(item.flag));

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border/80 bg-card lg:flex">
        <div className="flex h-16 items-center border-b border-border/70 px-5">
          <Link to="/" className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
            <BrandMark size="md" />
          </Link>
          <Badge variant="secondary" className="ml-2.5 text-[10px]">
            运营后台
          </Badge>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4">
          <div className="mb-2 px-3 text-[11px] font-semibold tracking-[0.12em] text-muted-foreground/80 uppercase">
            菜单
          </div>
          <NavItems />
        </div>

        <div className="border-t border-border/70 p-3">
          <div className="rounded-2xl bg-secondary/60 p-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-[12px] font-bold text-accent-foreground">
                {admin?.username.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] leading-tight font-semibold">{admin?.username}</div>
                <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  {admin ? ROLE_LABELS[admin.role] : ''}
                </div>
              </div>
            </div>
            <p className="mt-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
              {admin ? ROLE_DESCRIPTIONS[admin.role] : ''}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3 w-full"
              disabled={loggingOut}
              onClick={() => void handleLogout()}
            >
              <LogOut aria-hidden="true" />
              {loggingOut ? '退出中…' : '退出登录'}
            </Button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border/70 bg-card/85 px-4 backdrop-blur-md lg:h-16 lg:px-8">
          <div className="flex items-center gap-2.5">
            <Link to="/" className="lg:hidden">
              <BrandMark size="sm" withText={false} />
            </Link>
            <span className="text-[14px] font-semibold lg:text-[15px]">{currentTitle(location.pathname)}</span>
            {!writable && admin && (
              <Badge variant="warning" data-testid="readonly-badge" className="gap-1">
                <ShieldCheck className="size-3" aria-hidden="true" />
                只读模式
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 text-[12.5px] text-muted-foreground sm:flex">
              <span>{admin?.username}</span>
              <Badge variant="outline">{admin ? ROLE_LABELS[admin.role] : ''}</Badge>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              aria-label="退出登录"
              disabled={loggingOut}
              onClick={() => void handleLogout()}
            >
              <LogOut aria-hidden="true" />
            </Button>
          </div>
        </header>

        {/* 小屏顶部菜单（管理后台以桌面为主，小屏仍可操作） */}
        <div className="flex gap-1.5 overflow-x-auto border-b border-border/70 bg-card px-4 py-2 lg:hidden">
          {visibleNavItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'shrink-0 rounded-lg px-3 py-1.5 text-[12.5px] font-medium whitespace-nowrap transition-colors',
                  isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-secondary',
                )
              }
            >
              {item.label}
            </NavLink>
          ))}
        </div>

        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 lg:px-8 lg:py-7">
          <React.Suspense
            fallback={
              <p role="status" className="py-10 text-center text-[13px] text-muted-foreground">
                加载中…
              </p>
            }
          >
            <Outlet />
          </React.Suspense>
        </main>
      </div>
    </div>
  );
}
