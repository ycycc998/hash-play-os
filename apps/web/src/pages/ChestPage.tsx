import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  type ChestLootEntry,
  type ChestOpenRequest,
  type ChestOpenResponse,
  type ChestPoolItem,
  type ChestsResponse,
  type ChestOpeningItem,
} from '@hash-play/shared-types';
import { Clock, Gift, RefreshCw, Sparkles } from 'lucide-react';
import { PageHeader } from '@web/components/PageHeader';
import { InlineError } from '@web/components/StatusScreens';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@web/components/ui/card';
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
import { errorMessageKey } from '@web/lib/errors';
import { notifyPointsChanged } from '@web/lib/points';
import { formatDateTime } from '@web/lib/utils';

const CHEST_FLAG = 'v10.explore_chest';

function errorCodeOf(error: unknown): string {
  return isApiError(error) ? error.code : 'UNKNOWN';
}

function secondsUntil(iso: string | null, now: number): number {
  if (!iso) return 0;
  const target = new Date(iso).getTime();
  if (!Number.isFinite(target)) return 0;
  return Math.max(0, Math.ceil((target - now) / 1000));
}

export function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function lootSum(lootTable: ChestLootEntry[]): number {
  return lootTable.reduce((total, entry) => total + entry.probability, 0);
}

/**
 * V1.0 M4-F08：探索宝箱（受 v10.explore_chest 门禁）。
 * 免费开箱，无付费入口；完整展示接口返回的公开概率表（合计 100%）与冷却倒计时/今日剩余次数。
 * flag 关闭时不发任何业务请求。
 */
export function ChestPage() {
  const { t, i18n } = useTranslation();
  const { request } = useAuth();
  const flags = useFeatureFlags();
  const { toast } = useToast();
  const enabled = flags.enabled(CHEST_FLAG);

  const [data, setData] = React.useState<ChestsResponse | undefined>(undefined);
  const [loading, setLoading] = React.useState(false);
  const [loadErrorKey, setLoadErrorKey] = React.useState<string | null>(null);
  const [actionErrorKey, setActionErrorKey] = React.useState<string | null>(null);
  const [busyCode, setBusyCode] = React.useState<string | null>(null);
  const [dialog, setDialog] = React.useState<{ code: string; name: string } | null>(null);
  const [result, setResult] = React.useState<{
    opening: ChestOpeningItem;
    chestName: string;
    replayed: boolean;
  } | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  const lockRef = React.useRef(false);
  const pendingRef = React.useRef<{ code: string; body: ChestOpenRequest } | null>(null);
  const seqRef = React.useRef(0);

  const load = React.useCallback(
    async (silent = false): Promise<void> => {
      if (!enabled) return;
      const seq = ++seqRef.current;
      if (!silent) {
        setLoading(true);
        setLoadErrorKey(null);
      }
      try {
        const res = await request<ChestsResponse>(API_PATHS.chests);
        if (seq !== seqRef.current) return;
        setData(res);
        setLoadErrorKey(null);
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (!silent) {
          setData(undefined);
          setLoadErrorKey(errorCodeOf(error));
        }
      } finally {
        if (seq === seqRef.current && !silent) setLoading(false);
      }
    },
    [enabled, request],
  );

  React.useEffect(() => {
    if (!enabled) {
      setData(undefined);
      setLoading(false);
      setLoadErrorKey(null);
      setActionErrorKey(null);
      setDialog(null);
      setResult(null);
      setBusyCode(null);
      pendingRef.current = null;
      return;
    }
    setResult(null);
    setActionErrorKey(null);
    void load(false);
  }, [enabled, load]);

  React.useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [enabled]);

  const chestName = (chest: ChestPoolItem): string =>
    i18n.exists(chest.nameKey) ? t(chest.nameKey) : chest.code;

  const openConfirm = (chest: ChestPoolItem) => {
    if (!data || busyCode !== null) return;
    const remaining = secondsUntil(chest.nextAvailableAt, Date.now());
    if (remaining > 0 || chest.remainingToday <= 0) return;
    setActionErrorKey(null);
    setDialog({ code: chest.code, name: chestName(chest) });
  };

  const confirmOpen = async () => {
    if (!enabled || !data || !dialog || lockRef.current) return;
    const target = dialog;
    lockRef.current = true;
    setBusyCode(target.code);
    setActionErrorKey(null);
    // 不确定响应（网络/5xx）时保留同一 idempotencyKey 与请求体原样重试，避免重复开箱。
    if (!pendingRef.current || pendingRef.current.code !== target.code) {
      pendingRef.current = {
        code: target.code,
        body: { idempotencyKey: crypto.randomUUID(), commitmentHash: data.commitment.serverSeedHash },
      };
    }
    const body = pendingRef.current.body;
    try {
      const res = await request<ChestOpenResponse>(
        API_PATHS.chestOpen.replace(':code', encodeURIComponent(target.code)),
        { method: 'POST', body },
      );
      pendingRef.current = null;
      setDialog(null);
      setData((prev) =>
        prev
          ? {
              items: prev.items.map((item) => (item.code === res.chest.code ? res.chest : item)),
              commitment: res.nextCommitment,
            }
          : prev,
      );
      setResult({ opening: res.opening, chestName: target.name, replayed: res.replayed });
      notifyPointsChanged();
      toast(t(res.replayed ? 'chests.replayed' : 'chests.openSuccess'), 'success');
    } catch (error) {
      setDialog(null);
      setActionErrorKey(errorMessageKey(error));
      if (isApiError(error) && error.status >= 400 && error.status < 500) {
        pendingRef.current = null;
        // 冷却/日限/承诺等错误：回读服务端真实状态（含新承诺），不做乐观假设。
        void load(true);
      }
    } finally {
      lockRef.current = false;
      setBusyCode(null);
    }
  };

  if (!enabled) {
    return (
      <div className="page-enter min-w-0">
        <PageHeader title={t('chests.title')} />
        <Card>
          <CardContent className="py-8 text-center text-[13px] text-muted-foreground">
            {t('chests.unavailable')}
          </CardContent>
        </Card>
      </div>
    );
  }

  const items = data?.items ?? [];

  return (
    <div className="page-enter min-w-0">
      <PageHeader
        title={t('chests.title')}
        subtitle={t('chests.subtitle')}
        action={
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={t('chests.refresh')}
            disabled={loading}
            onClick={() => void load(false)}
          >
            <RefreshCw aria-hidden="true" />
          </Button>
        }
      />

      <div
        data-testid="chest-free-notice"
        className="mb-4 rounded-[16px] border border-primary/15 bg-grad-soft px-3.5 py-3 text-[12.5px] leading-relaxed font-medium text-accent-foreground"
      >
        {t('chests.freeNotice')}
      </div>

      {actionErrorKey && (
        <p
          role="alert"
          data-testid="chest-error"
          className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
        >
          {t(actionErrorKey)}
        </p>
      )}

      {result && (
        <Card
          data-testid="chest-result"
          role="status"
          className="mb-4 animate-fade-in overflow-hidden border-primary/30 shadow-[0_18px_40px_-22px_rgba(79,70,229,0.6)]"
        >
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <Sparkles className="size-4 text-primary" aria-hidden="true" />
                {t('chests.resultTitle')}
              </CardTitle>
              <Badge variant="success">{result.chestName}</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <p className="text-lg font-bold" data-testid="chest-result-reward">
              {result.opening.reward.kind === 'hp'
                ? t('chests.resultHp', { amount: result.opening.reward.amount })
                : result.opening.reward.kind === 'xp'
                  ? t('chests.resultXp', { amount: result.opening.reward.amount })
                  : t('chests.resultCosmetic', {
                      name:
                        result.opening.reward.cosmeticCode &&
                        i18n.exists(`cosmetics.${result.opening.reward.cosmeticCode}.name`)
                          ? t(`cosmetics.${result.opening.reward.cosmeticCode}.name`)
                          : (result.opening.reward.cosmeticCode ?? result.opening.lootCode),
                    })}
            </p>
            {result.opening.reward.kind === 'cosmetic' && !result.opening.reward.granted ? (
              <p className="text-[12px] text-muted-foreground">{t('chests.resultAlready')}</p>
            ) : null}
            <p className="text-[12.5px] text-muted-foreground">
              {t('chests.roll')} <span className="font-mono tabular-nums">{result.opening.roll}</span>
            </p>
            {result.replayed ? <Badge variant="outline">{t('chests.replayed')}</Badge> : null}
            <div>
              <Button type="button" size="sm" variant="outline" onClick={() => setResult(null)}>
                {t('chests.closeResult')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {loading && !data && (
        <div className="space-y-2.5" aria-busy="true" aria-label={t('chests.loading')}>
          {[0, 1].map((key) => (
            <Skeleton key={key} className="h-64 rounded-2xl" />
          ))}
        </div>
      )}

      {!loading && loadErrorKey && !data && (
        <InlineError code={loadErrorKey} onRetry={() => void load(false)} />
      )}

      {data && items.length === 0 && (
        <Card>
          <CardContent className="py-8 text-center text-[13px] text-muted-foreground">
            {t('chests.empty')}
          </CardContent>
        </Card>
      )}

      {data && items.length > 0 && (
        <div className="space-y-4">
          {items.map((chest) => {
            const nameText = chestName(chest);
            const descText = i18n.exists(chest.descriptionKey) ? t(chest.descriptionKey) : '';
            const sum = lootSum(chest.lootTable);
            const sumValid = sum === 100;
            const remainingSeconds = secondsUntil(chest.nextAvailableAt, now);
            const cooling = remainingSeconds > 0;
            const exhausted = chest.remainingToday <= 0;
            const busy = busyCode === chest.code;
            const canOpen = !cooling && !exhausted && busyCode === null;
            return (
              <Card key={chest.code} data-testid={`chest-card-${chest.code}`}>
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="bg-grad-gold inline-flex size-11 shrink-0 items-center justify-center rounded-[14px] text-white shadow-[0_8px_18px_-8px_rgba(217,119,6,0.75)] ring-1 ring-white/25 ring-inset">
                        <Gift className="size-5" aria-hidden="true" />
                      </span>
                      <CardTitle className="min-w-0 break-words">{nameText}</CardTitle>
                    </div>
                    <Badge variant={exhausted ? 'outline' : 'success'} data-testid={`chest-remaining-${chest.code}`}>
                      {t('chests.remainingToday', {
                        remaining: chest.remainingToday,
                        limit: chest.dailyLimit,
                      })}
                    </Badge>
                  </div>
                  {descText ? (
                    <p className="text-[12.5px] leading-relaxed text-muted-foreground">{descText}</p>
                  ) : null}
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
                    <span
                      data-testid={`chest-cooldown-${chest.code}`}
                      className={cooling ? 'font-medium text-warning' : 'font-medium text-success'}
                    >
                      <Clock className="mr-1 inline size-3.5" aria-hidden="true" />
                      {cooling
                        ? t('chests.cooldown', { time: formatCountdown(remainingSeconds) })
                        : t('chests.cooldownReady')}
                    </span>
                    {chest.nextAvailableAt ? (
                      <span className="text-muted-foreground">
                        {t('chests.nextAvailable', {
                          time: formatDateTime(chest.nextAvailableAt, i18n.language),
                        })}
                      </span>
                    ) : null}
                  </div>

                  <div className="rounded-xl border border-border/70 p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[13px] font-semibold">{t('chests.lootTitle')}</h3>
                      <span
                        data-testid={`chest-loot-sum-${chest.code}`}
                        className={sumValid ? 'text-[12px] text-muted-foreground' : 'text-[12px] text-destructive'}
                      >
                        {sumValid
                          ? t('chests.lootSum', { sum })
                          : t('chests.lootSumError', { sum })}
                      </span>
                    </div>
                    <table className="w-full table-fixed text-left text-[12px]">
                      <thead className="text-[11px] text-muted-foreground">
                        <tr>
                          <th scope="col" className="w-[46%] pb-1.5 font-medium">
                            {t('chests.colName')}
                          </th>
                          <th scope="col" className="w-[26%] pb-1.5 font-medium">
                            {t('chests.colKind')}
                          </th>
                          <th scope="col" className="w-[28%] pb-1.5 text-right font-medium">
                            {t('chests.colProbability')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {chest.lootTable.map((loot) => {
                          const lootName = i18n.exists(loot.nameKey) ? t(loot.nameKey) : loot.code;
                          const amountText =
                            loot.kind === 'hp'
                              ? t('chests.amountHp', { amount: loot.amount })
                              : loot.kind === 'xp'
                                ? t('chests.amountXp', { amount: loot.amount })
                                : t('chests.amountCosmetic');
                          return (
                            <tr
                              key={loot.code}
                              data-testid={`chest-loot-${chest.code}-${loot.code}`}
                              className="border-t border-border/50"
                            >
                              <td className="py-1.5 pr-2 align-top break-words">
                                <span className="font-medium">{lootName}</span>
                                <span className="block text-[11px] text-muted-foreground">
                                  {loot.kind === 'cosmetic' ? loot.cosmeticCode ?? '' : amountText}
                                </span>
                              </td>
                              <td className="py-1.5 pr-2 align-top break-words">
                                {loot.kind === 'hp'
                                  ? t('chests.kindHp')
                                  : loot.kind === 'xp'
                                    ? t('chests.kindXp')
                                    : t('chests.kindCosmetic')}
                              </td>
                              <td className="py-1.5 text-right align-top font-mono tabular-nums">
                                {loot.probability}%
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {exhausted ? (
                    <p className="text-[12.5px] text-warning" data-testid={`chest-exhausted-${chest.code}`}>
                      {t('chests.dailyLimitReached')}
                    </p>
                  ) : null}

                  <Button
                    type="button"
                    className="w-full"
                    disabled={!canOpen}
                    data-testid={`chest-open-${chest.code}`}
                    onClick={() => openConfirm(chest)}
                  >
                    <Gift aria-hidden="true" />
                    {t(busy ? 'chests.opening' : 'chests.open')}
                  </Button>
                </CardContent>
              </Card>
            );
          })}
          <p className="text-[12px] leading-relaxed text-muted-foreground">{t('chests.tip')}</p>
        </div>
      )}

      <Dialog open={dialog !== null} onOpenChange={(open) => (open ? undefined : busyCode ? undefined : setDialog(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('chests.confirmTitle')}</DialogTitle>
            <DialogDescription>
              {dialog ? t('chests.confirmBody', { name: dialog.name }) : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busyCode !== null}
              onClick={() => setDialog(null)}
            >
              {t('chests.cancel')}
            </Button>
            <Button type="button" disabled={busyCode !== null} onClick={() => void confirmOpen()}>
              {t('chests.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
