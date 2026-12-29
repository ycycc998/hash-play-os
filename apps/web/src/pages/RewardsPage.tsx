import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import {
  API_PATHS,
  type Paginated,
  type PointsMeResponse,
  type RedeemRewardResponse,
  type RewardGrantType,
  type RewardItem,
  type RewardRedemptionItem,
  type RewardsResponse,
} from '@hash-play/shared-types';
import { Loader2, ShoppingBag } from 'lucide-react';
import { EmptyState } from '@web/components/EmptyState';
import { PageHeader } from '@web/components/PageHeader';
import { InlineError } from '@web/components/StatusScreens';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card, CardContent } from '@web/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@web/components/ui/dialog';
import { Skeleton } from '@web/components/ui/skeleton';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { isApiError } from '@web/lib/api';
import { errorCodeToI18nKey } from '@web/lib/errors';
import { notifyPointsChanged } from '@web/lib/points';
import { cn, formatDateTime } from '@web/lib/utils';
import { PointsBalance } from '@web/pages/PointsPage';

const PAGE_SIZE = 20;

const GRANT_LABEL_KEYS: Record<RewardGrantType, string> = {
  cosmetic: 'rewards.grantCosmetic',
  title: 'rewards.grantTitle',
  event_pass: 'rewards.grantEventPass',
};

function errorCodeOf(error: unknown): string {
  return isApiError(error) ? error.code : 'UNKNOWN';
}

function isRetryableError(error: unknown): boolean {
  if (!isApiError(error)) return false;
  return error.code === 'NETWORK_ERROR' || error.status === 0 || error.status >= 500;
}

function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `reward-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function RewardsPage() {
  const { t, i18n } = useTranslation();
  const { request } = useAuth();
  const flags = useFeatureFlags();
  const { toast } = useToast();
  const location = useLocation();
  const enabled = flags.enabled('v04.rewards');
  const historyTab = location.pathname.endsWith('/history');

  const [rewards, setRewards] = React.useState<RewardItem[] | null>(null);
  const [rewardsLoading, setRewardsLoading] = React.useState(false);
  const [rewardsErrorCode, setRewardsErrorCode] = React.useState<string | null>(null);
  const [points, setPoints] = React.useState<PointsMeResponse>();
  const [notice, setNotice] = React.useState('');

  const [history, setHistory] = React.useState<Paginated<RewardRedemptionItem> | null>(null);
  const [historyLoading, setHistoryLoading] = React.useState(false);
  const [historyLoadingMore, setHistoryLoadingMore] = React.useState(false);
  const [historyErrorCode, setHistoryErrorCode] = React.useState<string | null>(null);
  const historyPageRef = React.useRef(1);

  const [dialogItem, setDialogItem] = React.useState<RewardItem | null>(null);
  const [dialogErrorCode, setDialogErrorCode] = React.useState<string | null>(null);
  const [redeemBusy, setRedeemBusy] = React.useState(false);

  const redeemLockRef = React.useRef(false);
  const pendingKeysRef = React.useRef<Map<string, string>>(new Map());
  const rewardsSeqRef = React.useRef(0);
  const historySeqRef = React.useRef(0);

  const loadRewards = React.useCallback(
    async (silent: boolean): Promise<void> => {
      if (!enabled) return;
      const seq = ++rewardsSeqRef.current;
      if (!silent) {
        setRewardsLoading(true);
        setRewardsErrorCode(null);
      }
      try {
        const res = await request<RewardsResponse>(API_PATHS.rewards);
        if (seq !== rewardsSeqRef.current) return;
        setRewards(res.items);
        setRewardsErrorCode(null);
      } catch (error) {
        if (seq !== rewardsSeqRef.current) return;
        if (!silent) {
          setRewards(null);
          setRewardsErrorCode(errorCodeOf(error));
        }
      } finally {
        if (seq === rewardsSeqRef.current && !silent) setRewardsLoading(false);
      }
    },
    [enabled, request],
  );

  const loadPoints = React.useCallback(async (): Promise<void> => {
    if (!enabled) return;
    try {
      setPoints(await request<PointsMeResponse>(API_PATHS.pointsMe));
    } catch {
      /* 积分展示失败不阻塞商城；兑换成功响应会回填真实积分 */
    }
  }, [enabled, request]);

  const loadHistory = React.useCallback(
    async (page: number, append: boolean): Promise<void> => {
      if (!enabled) return;
      const seq = ++historySeqRef.current;
      if (append) setHistoryLoadingMore(true);
      else {
        setHistoryLoading(true);
        setHistoryErrorCode(null);
      }
      try {
        const res = await request<Paginated<RewardRedemptionItem>>(
          `${API_PATHS.rewardsHistory}?page=${page}&pageSize=${PAGE_SIZE}`,
        );
        if (seq !== historySeqRef.current) return;
        historyPageRef.current = res.page;
        setHistory((prev) =>
          append && prev ? { ...res, items: [...prev.items, ...res.items] } : res,
        );
        setHistoryErrorCode(null);
      } catch (error) {
        if (seq !== historySeqRef.current) return;
        setHistoryErrorCode(errorCodeOf(error));
      } finally {
        if (seq === historySeqRef.current) {
          setHistoryLoading(false);
          setHistoryLoadingMore(false);
        }
      }
    },
    [enabled, request],
  );

  React.useEffect(() => {
    if (!enabled) {
      setRewards(null);
      setPoints(undefined);
      setRewardsErrorCode(null);
      setHistory(null);
      setHistoryErrorCode(null);
      setDialogItem(null);
      setDialogErrorCode(null);
      pendingKeysRef.current.clear();
      return;
    }
    void loadRewards(false);
    void loadPoints();
  }, [enabled, loadRewards, loadPoints]);

  React.useEffect(() => {
    if (!enabled || !historyTab) return;
    void loadHistory(1, false);
  }, [enabled, historyTab, loadHistory]);

  if (!enabled) {
    return (
      <div className="animate-fade-in">
        <PageHeader title={t('rewards.title')} />
        <Card>
          <CardContent className="py-8 text-center text-[13px] text-muted-foreground">
            {t('rewards.unavailable')}
          </CardContent>
        </Card>
      </div>
    );
  }

  const nameFor = (item: Pick<RewardItem, 'name' | 'nameKey'>) =>
    i18n.exists(item.nameKey) ? t(item.nameKey) : item.name;

  const descFor = (item: Pick<RewardItem, 'descriptionKey'>) =>
    i18n.exists(item.descriptionKey) ? t(item.descriptionKey) : t('rewards.unknownDesc');

  const openConfirm = (item: RewardItem) => {
    if (redeemLockRef.current) return;
    setDialogErrorCode(null);
    setNotice('');
    setDialogItem(item);
  };

  const confirmRedeem = async () => {
    if (!enabled || !dialogItem || redeemLockRef.current) return;
    const item = dialogItem;
    if (!pendingKeysRef.current.has(item.code)) {
      pendingKeysRef.current.set(item.code, newIdempotencyKey());
    }
    const idempotencyKey = pendingKeysRef.current.get(item.code)!;
    redeemLockRef.current = true;
    setRedeemBusy(true);
    setDialogErrorCode(null);
    setNotice('');
    try {
      const res = await request<RedeemRewardResponse>(
        API_PATHS.rewardRedeem.replace(':code', encodeURIComponent(item.code)),
        { method: 'POST', body: { idempotencyKey } },
      );
      pendingKeysRef.current.delete(item.code);
      setPoints(res.points);
      setRewards((prev) =>
        prev
          ? prev.map((entry) => {
              if (entry.code !== item.code) return entry;
              const nextStock =
                typeof entry.stock === 'number'
                  ? Math.max(0, entry.stock - (res.replayed ? 0 : 1))
                  : entry.stock;
              return {
                ...entry,
                stock: nextStock,
                redeemedByMe: entry.redeemedByMe + (res.replayed ? 0 : 1),
              };
            })
          : prev,
      );
      notifyPointsChanged();
      setDialogItem(null);
      const message = res.replayed
        ? t('rewards.redeemReplayed')
        : t('rewards.redeemSuccess', { hp: res.redemption.costHp });
      setNotice(message);
      toast(message, 'success');
      if (historyTab) void loadHistory(1, false);
    } catch (error) {
      const code = errorCodeOf(error);
      setDialogErrorCode(code);
      if (!isRetryableError(error)) {
        pendingKeysRef.current.delete(item.code);
      }
      if (
        [
          'REWARD_OUT_OF_STOCK',
          'REWARD_LIMIT_REACHED',
          'REWARD_DISABLED',
          'REWARD_NOT_FOUND',
          'INSUFFICIENT_POINTS',
          'IDEMPOTENCY_CONFLICT',
        ].includes(code)
      ) {
        void loadRewards(true);
      }
    } finally {
      redeemLockRef.current = false;
      setRedeemBusy(false);
    }
  };

  const historyTotal = history?.total ?? 0;
  const historyHasMore = Boolean(history && history.items.length < historyTotal);

  return (
    <div className="animate-fade-in">
      <PageHeader title={t('rewards.title')} subtitle={t('rewards.subtitle')} />

      <div
        data-testid="rewards-noncash-notice"
        className="mb-4 rounded-xl border border-border bg-accent px-3.5 py-2.5 text-[12.5px] leading-relaxed font-medium text-accent-foreground"
      >
        {t('rewards.nonCashNotice')}
      </div>

      <nav className="mb-4 flex gap-2" aria-label={t('rewards.title')}>
        <Link
          to="/rewards"
          aria-current={!historyTab ? 'page' : undefined}
          className={cn(
            'rounded-xl px-3 py-2 text-[13px] font-medium transition-colors',
            !historyTab ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground',
          )}
        >
          {t('rewards.mallTab')}
        </Link>
        <Link
          to="/rewards/history"
          aria-current={historyTab ? 'page' : undefined}
          className={cn(
            'rounded-xl px-3 py-2 text-[13px] font-medium transition-colors',
            historyTab ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground',
          )}
        >
          {t('rewards.historyTab')}
        </Link>
      </nav>

      {!historyTab && (
        <>
          <div className="mb-4">{points && <PointsBalance data={points} />}</div>

          {notice && (
            <p
              role="status"
              data-testid="rewards-notice"
              className="mb-4 rounded-xl bg-success/10 px-3.5 py-2.5 text-[13px] text-success"
            >
              {notice}
            </p>
          )}

          {rewardsLoading && !rewards && (
            <div className="space-y-2.5" aria-busy="true" aria-label={t('rewards.loading')}>
              {[0, 1, 2].map((key) => (
                <Skeleton key={key} className="h-[132px] rounded-2xl" />
              ))}
            </div>
          )}

          {!rewardsLoading && rewardsErrorCode && (
            <div className="space-y-3">
              <InlineError code={rewardsErrorCode} onRetry={() => void loadRewards(false)} />
            </div>
          )}

          {!rewardsLoading && !rewardsErrorCode && rewards && rewards.length === 0 && (
            <EmptyState
              icon={<ShoppingBag className="size-5" aria-hidden="true" />}
              title={t('rewards.empty')}
            />
          )}

          {!rewardsLoading && !rewardsErrorCode && rewards && rewards.length > 0 && (
            <ul className="space-y-3" data-testid="rewards-list">
              {rewards.map((item) => {
                const soldOut = item.stock === 0;
                const limitReached =
                  item.perUserLimit !== null && item.redeemedByMe >= item.perUserLimit;
                return (
                  <li key={item.code} data-testid={`reward-${item.code}`}>
                    <Card>
                      <CardContent className="space-y-3 pt-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <h2 className="text-[15px] leading-snug font-semibold">{nameFor(item)}</h2>
                            <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                              {descFor(item)}
                            </p>
                          </div>
                          <Badge variant="accent">{t(GRANT_LABEL_KEYS[item.grantType])}</Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground">
                          <span className="font-semibold text-foreground">
                            {t('rewards.cost', { hp: item.costHp })}
                          </span>
                          <span>
                            {item.stock === null
                              ? t('rewards.stockUnlimited')
                              : soldOut
                                ? t('rewards.stockOut')
                                : t('rewards.stock', { stock: item.stock })}
                          </span>
                          {item.perUserLimit !== null && (
                            <span>{t('rewards.perUserLimit', { limit: item.perUserLimit })}</span>
                          )}
                          <span>{t('rewards.redeemedByMe', { count: item.redeemedByMe })}</span>
                        </div>

                        {limitReached && (
                          <p className="text-[12px] text-muted-foreground">{t('rewards.limitReached')}</p>
                        )}

                        <Button
                          type="button"
                          size="sm"
                          disabled={redeemBusy}
                          onClick={() => openConfirm(item)}
                        >
                          {t('rewards.redeem')}
                        </Button>
                      </CardContent>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {historyTab && (
        <section className="space-y-3" data-testid="rewards-history-section">
          <h2 className="text-[15px] font-semibold">{t('rewards.historyTitle')}</h2>

          {historyLoading && !history && (
            <div className="space-y-2.5" aria-busy="true" aria-label={t('rewards.loading')}>
              {[0, 1, 2].map((key) => (
                <Skeleton key={key} className="h-[84px] rounded-2xl" />
              ))}
            </div>
          )}

          {!historyLoading && historyErrorCode && (
            <InlineError code={historyErrorCode} onRetry={() => void loadHistory(1, false)} />
          )}

          {!historyLoading && !historyErrorCode && history && history.items.length === 0 && (
            <EmptyState
              icon={<ShoppingBag className="size-5" aria-hidden="true" />}
              title={t('rewards.historyEmpty')}
            />
          )}

          {!historyErrorCode && history && history.items.length > 0 && (
            <>
              <p className="text-[12px] text-muted-foreground">
                {t('rewards.historyTotal', { count: historyTotal })}
              </p>
              <ul className="space-y-2.5" data-testid="rewards-history-list">
                {history.items.map((entry) => (
                  <li key={entry.id} data-testid={`redemption-${entry.id}`}>
                    <Card>
                      <CardContent className="space-y-1.5 pt-4 text-[12.5px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[12px] font-semibold">{entry.rewardCode}</span>
                          <Badge variant="success">{t('rewards.historyStatus')}</Badge>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
                          <span className="font-medium text-foreground">
                            {t('rewards.cost', { hp: entry.costHp })}
                          </span>
                          <span>{t(GRANT_LABEL_KEYS[entry.grantType])}</span>
                          <span className="font-mono">{entry.grantRef}</span>
                        </div>
                        <p className="text-muted-foreground">
                          {t('rewards.historyTime')}: {formatDateTime(entry.createdAt, i18n.language)}
                        </p>
                      </CardContent>
                    </Card>
                  </li>
                ))}
              </ul>
              {historyHasMore && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={historyLoadingMore}
                  onClick={() => void loadHistory(historyPageRef.current + 1, true)}
                >
                  {historyLoadingMore && <Loader2 className="animate-spin" aria-hidden="true" />}
                  {historyLoadingMore
                    ? t('common.loadingMore')
                    : t('rewards.historyLoadMore', {
                        shown: history.items.length,
                        total: historyTotal,
                      })}
                </Button>
              )}
            </>
          )}
        </section>
      )}

      <Dialog
        open={Boolean(dialogItem)}
        onOpenChange={(open) => {
          if (!open && !redeemLockRef.current) {
            setDialogItem(null);
            setDialogErrorCode(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('rewards.confirmTitle')}</DialogTitle>
            <DialogDescription>
              {dialogItem
                ? t('rewards.confirmBody', {
                    hp: dialogItem.costHp,
                    name: nameFor(dialogItem),
                    notice: t('rewards.nonCashNotice'),
                  })
                : null}
            </DialogDescription>
          </DialogHeader>

          {dialogErrorCode && (
            <p
              role="alert"
              className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-[13px] text-destructive"
            >
              {t(errorCodeToI18nKey(dialogErrorCode))}
            </p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={redeemBusy}
              onClick={() => {
                setDialogItem(null);
                setDialogErrorCode(null);
              }}
            >
              {t('rewards.cancel')}
            </Button>
            <Button type="button" disabled={redeemBusy} onClick={() => void confirmRedeem()}>
              {redeemBusy && <Loader2 className="animate-spin" aria-hidden="true" />}
              {t('rewards.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
