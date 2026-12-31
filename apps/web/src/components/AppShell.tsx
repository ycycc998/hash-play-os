import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { Bell, Gamepad2, House, UserRound, Users } from 'lucide-react';
import { Button } from '@web/components/ui/button';
import { useNotifications } from '@web/contexts/NotificationsContext';
import { cn } from '@web/lib/utils';
import { BrandMark } from './BrandMark';

function BellButton() {
  const { t } = useTranslation();
  const { unreadCount } = useNotifications();
  const label =
    unreadCount > 0
      ? `${t('nav.notifications')} · ${t('notifications.unreadSummary', { count: unreadCount })}`
      : t('nav.notifications');

  return (
    <Button asChild variant="ghost" size="icon" className="relative">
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
 * HIG tab bar: 4 stable top-level destinations (首页 / 游戏 / 好友 / 我的).
 * Secondary areas (分享 / 成就 / 权益 / 通知) live inside 首页或「我的」分组列表，避免超过 5 个 tab。
 */
const NAV_ITEMS = [
  { key: 'home', to: '/', icon: House, end: true },
  { key: 'games', to: '/games', icon: Gamepad2, end: false },
  { key: 'friends', to: '/friends', icon: Users, end: false },
  { key: 'me', to: '/me', icon: UserRound, end: false },
] as const;

export function AppShell() {
  const { t } = useTranslation();

  return (
    <div className="min-h-dvh w-full bg-background">
      <div className="relative mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-background md:border-x md:border-border/70">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border/70 bg-background/80 px-4 backdrop-blur-xl supports-[backdrop-filter]:bg-background/70">
          <Link
            to="/"
            className="inline-flex h-11 items-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            aria-label={t('nav.home')}
          >
            <BrandMark size="sm" />
          </Link>
          <BellButton />
        </header>

        <main className="flex-1 px-4 pt-5 pb-32">
          <React.Suspense
            fallback={
              <p role="status" className="py-10 text-center text-[13px] text-muted-foreground">
                {t('common.loading')}
              </p>
            }
          >
            <Outlet />
          </React.Suspense>
        </main>

        <nav
          aria-label={t('nav.home')}
          className="fixed bottom-0 left-1/2 z-40 w-full max-w-[480px] -translate-x-1/2 border-t border-border/70 bg-background/85 backdrop-blur-2xl supports-[backdrop-filter]:bg-background/75"
        >
          <div className="grid grid-cols-4 px-1.5 pt-1 pb-safe">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.key}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      'flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-2xl py-1 text-[11px] font-medium transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                      isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className={cn(
                          'flex h-7 w-14 items-center justify-center rounded-full transition-colors duration-200',
                          isActive && 'bg-primary/10',
                        )}
                      >
                        <Icon
                          className="size-[22px]"
                          strokeWidth={isActive ? 2.2 : 1.8}
                          aria-hidden="true"
                        />
                      </span>
                      <span className={cn(isActive && 'font-semibold')}>{t(`nav.${item.key}`)}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
