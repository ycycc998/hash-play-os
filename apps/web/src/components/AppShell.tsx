import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { Bell, Gift, House, QrCode, Trophy, UserRound, Users } from 'lucide-react';
import { Button } from '@web/components/ui/button';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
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

const NAV_ITEMS = [
  { key: 'home', to: '/', icon: House, end: true },
  { key: 'share', to: '/share', icon: QrCode, end: false },
  { key: 'friends', to: '/friends', icon: Users, end: false },
  { key: 'achievements', to: '/achievements', icon: Trophy, end: false, flag: 'v04.achievements' as const },
  { key: 'rewards', to: '/rewards', icon: Gift, end: false, flag: 'v04.rewards' as const },
  { key: 'me', to: '/me', icon: UserRound, end: false },
] as const;

export function AppShell() {
  const { t } = useTranslation();
  const flags = useFeatureFlags();
  const visibleNavItems = NAV_ITEMS.filter((item) => !('flag' in item) || flags.enabled(item.flag));
  const navColsClass =
    visibleNavItems.length >= 6
      ? 'grid-cols-6'
      : visibleNavItems.length === 5
        ? 'grid-cols-5'
        : 'grid-cols-4';

  return (
    <div className="min-h-dvh w-full bg-background md:bg-[radial-gradient(1100px_600px_at_50%_-10%,color-mix(in_srgb,var(--primary)_22%,transparent),transparent_62%)]">
      <div className="relative mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-background md:border-x md:border-border/70 md:shadow-[0_0_80px_rgba(15,23,42,0.14)]">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border/60 bg-background/85 px-4 backdrop-blur-xl">
          <Link
            to="/"
            className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            aria-label={t('nav.home')}
          >
            <BrandMark size="sm" />
          </Link>
          <BellButton />
        </header>

        <main className="flex-1 px-4 pt-4 pb-28">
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
          className="fixed bottom-0 left-1/2 z-40 w-full max-w-[480px] -translate-x-1/2 border-t border-border/70 bg-card/92 backdrop-blur-xl"
        >
          <div className={`grid ${navColsClass} px-2 pt-1.5 pb-safe`}>
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.key}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      'flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                      isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className={cn(
                          'flex h-7 w-12 items-center justify-center rounded-full transition-colors',
                          isActive && 'bg-accent',
                        )}
                      >
                        <Icon
                          className="size-5"
                          strokeWidth={isActive ? 2.3 : 1.9}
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
