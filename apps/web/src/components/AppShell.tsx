import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Bell, Gamepad2, House, UserRound, Users } from 'lucide-react';
import { Button } from '@web/components/ui/button';
import { useNotifications } from '@web/contexts/NotificationsContext';
import { cn } from '@web/lib/utils';
import { BrandMark } from './BrandMark';
import { RouteErrorBoundary } from './ErrorBoundary';

function BellButton() {
  const { t } = useTranslation();
  const { unreadCount } = useNotifications();
  const label =
    unreadCount > 0
      ? `${t('nav.notifications')} · ${t('notifications.unreadSummary', { count: unreadCount })}`
      : t('nav.notifications');

  return (
    <Button asChild variant="ghost" size="icon" className="relative rounded-full">
      <Link to="/notifications" aria-label={label}>
        <Bell className="size-5" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            data-testid="unread-badge"
            aria-hidden="true"
            className="absolute top-0.5 right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-background bg-destructive px-1 text-[10px] leading-none font-bold text-white"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </Link>
    </Button>
  );
}

/**
 * Bottom tab dock: 4 stable top-level destinations (首页 / 游戏 / 好友 / 我的).
 * Glass bar + sliding selected capsule (transform only) + safe area.
 */
const NAV_ITEMS = [
  { key: 'home', to: '/', icon: House, end: true, match: (p: string) => p === '/' },
  { key: 'games', to: '/games', icon: Gamepad2, end: false, match: (p: string) => p.startsWith('/games') },
  { key: 'friends', to: '/friends', icon: Users, end: false, match: (p: string) => p.startsWith('/friends') },
  { key: 'me', to: '/me', icon: UserRound, end: false, match: (p: string) => p.startsWith('/me') },
] as const;

export function AppShell() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const activeIndex = NAV_ITEMS.findIndex((item) => item.match(pathname));

  return (
    <div className="ambient-bg min-h-dvh w-full bg-background">
      <div className="relative mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-background/80 md:border-x md:border-border/70 md:bg-background/70">
        <header className="glass-bar sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--glass-border)] px-4">
          <Link
            to="/"
            className="inline-flex h-11 items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            aria-label={t('nav.home')}
          >
            <BrandMark size="sm" />
          </Link>
          <BellButton />
        </header>

        <main className="flex-1 px-4 pt-4 pb-32">
          <RouteErrorBoundary>
            <React.Suspense
              fallback={
                <p role="status" className="py-10 text-center text-[13px] text-muted-foreground">
                  {t('common.loading')}
                </p>
              }
            >
              <Outlet />
            </React.Suspense>
          </RouteErrorBoundary>
        </main>

        <nav
          aria-label={t('nav.home')}
          className="fixed bottom-0 left-1/2 z-40 w-full max-w-[480px] -translate-x-1/2"
        >
          <div className="glass-bar border-t border-[var(--glass-border)] px-2 pt-1.5 pb-safe shadow-[0_-10px_30px_-20px_rgba(10,12,30,0.45)]">
            <div className="relative grid grid-cols-4">
              <span
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute inset-y-0.5 left-0 w-1/4 px-1 transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
                  activeIndex < 0 ? 'opacity-0' : 'opacity-100',
                )}
                style={{ transform: `translateX(${Math.max(0, activeIndex) * 100}%)` }}
              >
                <span className="relative flex h-full w-full items-center justify-center rounded-[18px] bg-accent ring-1 ring-primary/15 ring-inset">
                  <span className="absolute top-1 h-[3px] w-6 rounded-full bg-grad-brand" />
                </span>
              </span>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.key}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      cn(
                        'relative z-10 flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-[18px] px-1 py-1.5 text-[11px] font-medium transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                        isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className="size-[22px]"
                          strokeWidth={isActive ? 2.3 : 1.8}
                          aria-hidden="true"
                        />
                        <span className={cn(isActive && 'font-semibold')}>{t(`nav.${item.key}`)}</span>
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        </nav>
      </div>
    </div>
  );
}
