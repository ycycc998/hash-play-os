import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  type CampaignItem,
  type CampaignJoinResponse,
  type CampaignsResponse,
} from '@hash-play/shared-types';
import { CalendarClock, Check, Gift, Loader2, Megaphone, RefreshCw } from 'lucide-react';
import { EmptyState } from '@web/components/EmptyState';
import { PageHeader } from '@web/components/PageHeader';
import { InlineError } from '@web/components/StatusScreens';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card, CardContent } from '@web/components/ui/card';
import { Skeleton } from '@web/components/ui/skeleton';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { isApiError } from '@web/lib/api';
import { errorMessageKey } from '@web/lib/errors';
import { notifyPointsChanged } from '@web/lib/points';
import { formatDateTime } from '@web/lib/utils';
import { CAMPAIGN_STATUS_KEYS, hasReward } from '@web/lib/v05';

function errorCodeOf(error: unknown): string {
  return isApiError(error) ? error.code : 'UNKNOWN';
}

function statusVariant(status: CampaignItem['status']): 'success' | 'warning' | 'secondary' {
  if (status === 'active') return 'success';
  if (status === 'upcoming') return 'warning';
  return 'secondary';
}

export function CampaignsPage() {
  const { t, i18n } = useTranslation();
  const { request } = useAuth();
  const flags = useFeatureFlags();
  const { toast } = useToast();
  const enabled = flags.enabled('v05.campaigns');

  const [items, setItems] = React.useState<CampaignItem[] | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [joiningCode, setJoiningCode] = React.useState<string | null>(null);
  const [actionErrorCode, setActionErrorCode] = React.useState<string | null>(null);
  const joinLockRef = React.useRef<Set<string>>(new Set());
  const seqRef = React.useRef(0);

  const load = React.useCallback(
    async (silent: boolean): Promise<void> => {
      if (!enabled) return;
      const seq = ++seqRef.current;
      if (!silent) {
        setLoading(true);
        setErrorCode(null);
      }
      try {
        const res = await request<CampaignsResponse>(API_PATHS.campaigns);
        if (seq !== seqRef.current) return;
        setItems(res.items);
        setErrorCode(null);
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (!silent) {
          setItems(null);
          setErrorCode(errorCodeOf(error));
        }
      } finally {
        if (seq === seqRef.current && !silent) setLoading(false);
      }
    },
    [enabled, request],
  );

  React.useEffect(() => {
    if (!enabled) {
      setItems(null);
      setErrorCode(null);
      setActionErrorCode(null);
      setLoading(false);
      return;
    }
    void load(false);
  }, [enabled, load]);

  const handleJoin = async (item: CampaignItem) => {
    if (!enabled || item.status !== 'active' || item.joined) return;
    if (joinLockRef.current.has(item.code)) return;
    joinLockRef.current.add(item.code);
    setJoiningCode(item.code);
    setActionErrorCode(null);
    try {
      const res = await request<CampaignJoinResponse>(
        API_PATHS.campaignJoin.replace(':code', encodeURIComponent(item.code)),
        { method: 'POST' },
      );
      setItems((prev) =>
        prev ? prev.map((entry) => (entry.code === item.code ? res.campaign : entry)) : prev,
      );
      notifyPointsChanged();
      toast(
        t('campaigns.joinSuccess', {
          hp: res.granted.hp,
          xp: res.granted.xp,
          cosmetic: res.granted.cosmeticCode ?? '',
        }),
        'success',
      );
      void load(true);
    } catch (error) {
      const code = errorCodeOf(error);
      setActionErrorCode(code);
      toast(t(errorMessageKey(error)), 'error');
      if (code === 'CAMPAIGN_ALREADY_JOINED' || code === 'CAMPAIGN_INACTIVE' || code === 'CAMPAIGN_NOT_FOUND') {
        void load(true);
      }
    } finally {
      joinLockRef.current.delete(item.code);
      setJoiningCode(null);
    }
  };

  if (!enabled) {
    return (
      <div className="animate-fade-in">
        <PageHeader title={t('campaigns.title')} />
        <Card>
          <CardContent className="py-8 text-center text-[13px] text-muted-foreground">
            {t('campaigns.unavailable')}
          </CardContent>
        </Card>
      </div>
    );
  }

  const nameFor = (item: CampaignItem) =>
    item.nameKey && i18n.exists(item.nameKey) ? t(item.nameKey) : item.name;
  const descriptionFor = (item: CampaignItem) =>
    item.descriptionKey && i18n.exists(item.descriptionKey) ? t(item.descriptionKey) : null;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title={t('campaigns.title')}
        subtitle={t('campaigns.subtitle')}
        action={
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={t('common.refresh')}
            disabled={loading}
            onClick={() => void load(false)}
          >
            <RefreshCw className={loading ? 'animate-spin' : undefined} aria-hidden="true" />
          </Button>
        }
      />

      <p className="mb-4 rounded-xl border border-border/70 bg-secondary/40 px-3.5 py-2.5 text-[12px] leading-relaxed text-muted-foreground">
        {t('campaigns.rewardNotice')}
      </p>

      {loading && !items && (
        <div className="space-y-3" data-testid="campaigns-loading">
          {[0, 1].map((key) => (
            <Card key={key}>
              <CardContent className="space-y-2.5 py-4">
                <Skeleton className="h-5 w-1/2" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-9 w-28" />
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {!loading && errorCode && <InlineError code={errorCode} onRetry={() => void load(false)} />}

      {!errorCode && items && items.length === 0 && (
        <EmptyState
          icon={<Megaphone className="size-5" aria-hidden="true" />}
          title={t('campaigns.emptyTitle')}
          description={t('campaigns.emptyDesc')}
        />
      )}

      {actionErrorCode && (
        <p
          role="alert"
          data-testid="campaign-action-error"
          className="mb-3 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
        >
          {t(errorMessageKey({ code: actionErrorCode }))}
        </p>
      )}

      {!errorCode && items && items.length > 0 && (
        <div className="space-y-3" data-testid="campaigns-list">
          {items.map((item) => {
            const desc = descriptionFor(item);
            const active = item.status === 'active';
            const joinDisabled = !active || item.joined || joiningCode === item.code;
            return (
              <Card key={item.code} data-testid={`campaign-card-${item.code}`} className="min-w-0">
                <CardContent className="space-y-3 py-4">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="min-w-0 text-[16px] leading-snug font-bold break-words">
                      {nameFor(item)}
                    </h2>
                    <Badge variant={statusVariant(item.status)} data-testid={`campaign-status-${item.code}`}>
                      {t(CAMPAIGN_STATUS_KEYS[item.status])}
                    </Badge>
                  </div>

                  {desc && (
                    <p className="text-[13px] leading-relaxed break-words text-muted-foreground">{desc}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
                      <span data-testid={`campaign-window-${item.code}`}>
                        {formatDateTime(item.startsAt, i18n.language)} ~{' '}
                        {formatDateTime(item.endsAt, i18n.language)}
                      </span>
                    </span>
                  </div>

                  {hasReward(item) && (
                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      data-testid={`campaign-rewards-${item.code}`}
                    >
                      <Gift className="size-3.5 text-primary" aria-hidden="true" />
                      {item.rewardHp > 0 && (
                        <Badge variant="accent" data-testid={`campaign-reward-hp-${item.code}`}>
                          +{item.rewardHp} HP
                        </Badge>
                      )}
                      {item.rewardXp > 0 && (
                        <Badge variant="accent" data-testid={`campaign-reward-xp-${item.code}`}>
                          +{item.rewardXp} XP
                        </Badge>
                      )}
                      {item.rewardCosmeticCode && (
                        <Badge variant="outline" data-testid={`campaign-reward-cosmetic-${item.code}`}>
                          {t('campaigns.rewardCosmetic', { code: item.rewardCosmeticCode })}
                        </Badge>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {item.joined ? (
                      <Badge variant="success" data-testid={`campaign-joined-${item.code}`}>
                        <Check className="size-3" aria-hidden="true" />
                        {item.claimedAt ? t('campaigns.joinedClaimed') : t('campaigns.joined')}
                      </Badge>
                    ) : null}
                    {!active ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled
                        data-testid={`campaign-action-${item.code}`}
                      >
                        {item.status === 'upcoming' ? t('campaigns.notStarted') : t('campaigns.ended')}
                      </Button>
                    ) : item.joined ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled
                        data-testid={`campaign-action-${item.code}`}
                      >
                        {t('campaigns.joined')}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        disabled={joinDisabled}
                        data-testid={`campaign-action-${item.code}`}
                        onClick={() => void handleJoin(item)}
                      >
                        {joiningCode === item.code && (
                          <Loader2 className="animate-spin" aria-hidden="true" />
                        )}
                        {t('campaigns.join')}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
