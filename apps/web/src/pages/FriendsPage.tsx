import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { API_PATHS, type InviteFriendItem, type Paginated } from '@hash-play/shared-types';
import { Loader2, UserPlus, Users } from 'lucide-react';
import { EmptyState } from '@web/components/EmptyState';
import { FriendRow } from '@web/components/FriendRow';
import { PageHeader } from '@web/components/PageHeader';
import { InlineError } from '@web/components/StatusScreens';
import { Button } from '@web/components/ui/button';
import { Skeleton } from '@web/components/ui/skeleton';
import { useAuth } from '@web/contexts/AuthContext';
import { isApiError } from '@web/lib/api';

const PAGE_SIZE = 20;

export function FriendsPage() {
  const { t } = useTranslation();
  const { request } = useAuth();

  const [items, setItems] = React.useState<InviteFriendItem[]>([]);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const pageRef = React.useRef(1);
  const requestSeqRef = React.useRef(0);

  const loadPage = React.useCallback(
    async (page: number, append: boolean): Promise<void> => {
      const seq = ++requestSeqRef.current;
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setErrorCode(null);
      }
      try {
        const res = await request<Paginated<InviteFriendItem>>(
          `${API_PATHS.invites}?page=${page}&pageSize=${PAGE_SIZE}`,
        );
        if (seq !== requestSeqRef.current) return;
        pageRef.current = res.page;
        setTotal(res.total);
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
      } catch (error) {
        if (seq !== requestSeqRef.current) return;
        if (!(isApiError(error) && error.status === 401)) {
          setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [request],
  );

  React.useEffect(() => {
    void loadPage(1, false);
  }, [loadPage]);

  const hasMore = items.length < total;

  return (
    <div className="page-enter">
      <PageHeader
        title={t('friends.title')}
        subtitle={t('friends.subtitle')}
        action={
          !loading && !errorCode && total > 0 ? (
            <span className="inline-flex items-center rounded-full bg-accent px-3 py-1.5 text-[12px] font-semibold text-accent-foreground tabular-nums">
              {t('friends.total', { count: total })}
            </span>
          ) : undefined
        }
      />

      {loading && (
        <div className="apple-grouped space-y-3 p-4" aria-busy="true" aria-label={t('common.loading')}>
          {[0, 1, 2, 3].map((key) => (
            <div key={key} className="flex items-center gap-3">
              <Skeleton className="size-10 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-28 rounded-full" />
                <Skeleton className="h-3 w-40 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && errorCode && (
        <InlineError code={errorCode} onRetry={() => void loadPage(1, false)} />
      )}

      {!loading && !errorCode && items.length === 0 && (
        <EmptyState
          icon={<Users className="size-5" aria-hidden="true" />}
          title={t('friends.emptyTitle')}
          description={t('friends.emptyDesc')}
          action={
            <Button asChild size="sm">
              <Link to="/share">
                <UserPlus aria-hidden="true" />
                {t('friends.emptyAction')}
              </Link>
            </Button>
          }
        />
      )}

      {!loading && !errorCode && items.length > 0 && (
        <>
          <ul className="apple-grouped divide-y divide-border overflow-hidden" data-testid="friends-list">
            {items.map((item) => (
              <FriendRow key={item.userId} item={item} />
            ))}
          </ul>
          {hasMore && (
            <div className="mt-4">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={loadingMore}
                onClick={() => void loadPage(pageRef.current + 1, true)}
              >
                {loadingMore && <Loader2 className="animate-spin" aria-hidden="true" />}
                {loadingMore
                  ? t('common.loadingMore')
                  : t('friends.loadMoreCount', { shown: items.length, total })}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
