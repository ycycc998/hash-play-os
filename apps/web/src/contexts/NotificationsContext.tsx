import * as React from 'react';
import {
  API_PATHS,
  type MarkNotificationsReadResponse,
  type NotificationItem,
  type NotificationsResponse,
} from '@hash-play/shared-types';
import { isApiError } from '@web/lib/api';
import { useAuth } from './AuthContext';

const PAGE_SIZE = 20;
const POLL_INTERVAL_MS = 60_000;

interface NotificationsContextValue {
  items: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  loaded: boolean;
  errorCode: string | null;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  markAllRead: () => Promise<void>;
  markRead: (ids: string[]) => Promise<void>;
}

const NotificationsContext = React.createContext<NotificationsContextValue | null>(null);

export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const { request } = useAuth();
  const [items, setItems] = React.useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const pageRef = React.useRef(1);
  const hasMoreRef = React.useRef(false);
  const [hasMore, setHasMore] = React.useState(false);

  React.useEffect(() => {
    pageRef.current = 1;
    hasMoreRef.current = false;
    setHasMore(false);
  }, []);

  const loadFirstPage = React.useCallback(
    async (silent: boolean): Promise<void> => {
      if (!silent) {
        setLoading(true);
        setErrorCode(null);
      }
      try {
        const res = await request<NotificationsResponse>(
          `${API_PATHS.notifications}?page=1&pageSize=${PAGE_SIZE}`,
        );
        setItems(res.items);
        setUnreadCount(res.unreadCount);
        pageRef.current = 1;
        const more = res.items.length === PAGE_SIZE;
        hasMoreRef.current = more;
        setHasMore(more);
        setErrorCode(null);
        setLoaded(true);
      } catch (error) {
        if (!silent) {
          setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
          setLoaded(true);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [request],
  );

  React.useEffect(() => {
    void loadFirstPage(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadFirstPage(true);
    }, POLL_INTERVAL_MS);
    const onFocus = () => void loadFirstPage(true);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [loadFirstPage]);

  const refresh = React.useCallback(() => loadFirstPage(false), [loadFirstPage]);

  const loadMore = React.useCallback(async (): Promise<void> => {
    if (loadingMore || !hasMoreRef.current) return;
    const nextPage = pageRef.current + 1;
    setLoadingMore(true);
    try {
      const res = await request<NotificationsResponse>(
        `${API_PATHS.notifications}?page=${nextPage}&pageSize=${PAGE_SIZE}`,
      );
      pageRef.current = nextPage;
      const more = res.items.length === PAGE_SIZE;
      hasMoreRef.current = more;
      setHasMore(more);
      setItems((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        return [...prev, ...res.items.filter((item) => !seen.has(item.id))];
      });
      setUnreadCount(res.unreadCount);
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, request]);

  const applyRead = React.useCallback(async (ids?: string[]): Promise<void> => {
    const res = await request<MarkNotificationsReadResponse>(API_PATHS.notificationsRead, {
      method: 'POST',
      body: ids && ids.length > 0 ? { ids } : {},
    });
    const now = new Date().toISOString();
    setItems((prev) =>
      prev.map((item) =>
        item.readAt
          ? item
          : !ids || ids.length === 0 || ids.includes(item.id)
            ? { ...item, readAt: now }
            : item,
      ),
    );
    setUnreadCount(res.unreadCount);
  }, [request]);

  const markAllRead = React.useCallback(() => applyRead(), [applyRead]);
  const markRead = React.useCallback((ids: string[]) => applyRead(ids), [applyRead]);

  const value = React.useMemo<NotificationsContextValue>(
    () => ({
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
    }),
    [items, unreadCount, loading, loadingMore, hasMore, loaded, errorCode, refresh, loadMore, markAllRead, markRead],
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsContextValue {
  const ctx = React.useContext(NotificationsContext);
  if (!ctx) throw new Error('useNotifications must be used within NotificationsProvider');
  return ctx;
}
