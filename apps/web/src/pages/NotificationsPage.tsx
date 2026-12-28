import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { NotificationItem } from '@hash-play/shared-types';
import { BellOff, CheckCheck, ChevronLeft, Loader2 } from 'lucide-react';
import { EmptyState } from '@web/components/EmptyState';
import { NotificationRow } from '@web/components/NotificationRow';
import { InlineError } from '@web/components/StatusScreens';
import { Button } from '@web/components/ui/button';
import { Skeleton } from '@web/components/ui/skeleton';
import { useToast } from '@web/components/ui/toast';
import { useNotifications } from '@web/contexts/NotificationsContext';
import { errorMessageKey } from '@web/lib/errors';
import { cn } from '@web/lib/utils';

export function NotificationsPage() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const {
    items,
    unreadCount,
    loading,
    loadingMore,
    hasMore,
    loaded,
    errorCode,
    refresh,
    loadMore,
    markAllRead,
    markRead,
  } = useNotifications();
  const [marking, setMarking] = React.useState(false);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleMarkAll = async () => {
    if (marking || unreadCount === 0) return;
    setMarking(true);
    try {
      await markAllRead();
      toast(t('notifications.markAllSuccess'), 'success');
    } catch (error) {
      toast(t(errorMessageKey(error)), 'error');
    } finally {
      setMarking(false);
    }
  };

  const handleMarkRead = async (item: NotificationItem) => {
    try {
      await markRead([item.id]);
    } catch (error) {
      toast(t(errorMessageKey(error)), 'error');
    }
  };

  const handleLoadMore = async () => {
    try {
      await loadMore();
    } catch (error) {
      toast(t(errorMessageKey(error)), 'error');
    }
  };

  return (
    <div className="animate-fade-in">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="icon-sm" className="-ml-1.5">
            <Link to="/" aria-label={t('common.back')}>
              <ChevronLeft aria-hidden="true" />
            </Link>
          </Button>
          <h1 className="text-[22px] leading-tight font-bold tracking-tight">{t('notifications.title')}</h1>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-0.5"
          disabled={marking || unreadCount === 0 || loading}
          onClick={() => void handleMarkAll()}
        >
          {marking ? <Loader2 className="animate-spin" aria-hidden="true" /> : <CheckCheck aria-hidden="true" />}
          {marking ? t('notifications.marking') : t('notifications.markAllRead')}
        </Button>
      </div>

      {loaded && !errorCode && (
        <p
          data-testid="unread-summary"
          className={cn(
            'mb-3 text-[12.5px]',
            unreadCount > 0 ? 'font-medium text-primary' : 'text-muted-foreground',
          )}
        >
          {unreadCount > 0
            ? t('notifications.unreadSummary', { count: unreadCount })
            : t('notifications.allRead')}
        </p>
      )}

      {(loading && !loaded) && (
        <div className="space-y-2.5" aria-busy="true" aria-label={t('common.loading')}>
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} className="h-[76px] rounded-2xl" />
          ))}
        </div>
      )}

      {!loading && errorCode && <InlineError code={errorCode} onRetry={() => void refresh()} />}

      {loaded && !errorCode && items.length === 0 && (
        <EmptyState
          icon={<BellOff className="size-5" aria-hidden="true" />}
          title={t('notifications.emptyTitle')}
          description={t('notifications.emptyDesc')}
        />
      )}

      {items.length > 0 && (
        <>
          <ul className="space-y-2.5" data-testid="notifications-list">
            {items.map((item) => (
              <NotificationRow
                key={item.id}
                item={item}
                onMarkRead={(target) => void handleMarkRead(target)}
              />
            ))}
          </ul>
          {hasMore && (
            <div className="mt-4">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
              >
                {loadingMore && <Loader2 className="animate-spin" aria-hidden="true" />}
                {loadingMore ? t('common.loadingMore') : t('notifications.loadMore')}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
