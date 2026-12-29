import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  type AchievementItem,
  type AchievementsResponse,
  type ClaimAchievementResponse,
  type PointsMeResponse,
} from '@hash-play/shared-types';
import { Loader2, Trophy } from 'lucide-react';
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
import { PointsBalance } from '@web/pages/PointsPage';

function errorCodeOf(error: unknown): string {
  return isApiError(error) ? error.code : 'UNKNOWN';
}

export function AchievementsPage() {
  const { t, i18n } = useTranslation();
  const { request } = useAuth();
  const flags = useFeatureFlags();
  const { toast } = useToast();
  const enabled = flags.enabled('v04.achievements');

  const [items, setItems] = React.useState<AchievementItem[] | null>(null);
  const [points, setPoints] = React.useState<PointsMeResponse>();
  const [loading, setLoading] = React.useState(false);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [actionErrorCode, setActionErrorCode] = React.useState<string | null>(null);
  const [claimingCode, setClaimingCode] = React.useState<string | null>(null);
  const claimLockRef = React.useRef<Set<string>>(new Set());
  const seqRef = React.useRef(0);

  const loadAchievements = React.useCallback(
    async (silent: boolean): Promise<void> => {
      if (!enabled) return;
      const seq = ++seqRef.current;
      if (!silent) {
        setLoading(true);
        setErrorCode(null);
      }
      try {
        const res = await request<AchievementsResponse>(API_PATHS.achievements);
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

  const loadPoints = React.useCallback(async (): Promise<void> => {
    if (!enabled) return;
    try {
      const res = await request<PointsMeResponse>(API_PATHS.pointsMe);
      setPoints(res);
    } catch {
      /* 顶部积分读取失败不阻塞成就列表；领取成功响应仍会回填积分 */
    }
  }, [enabled, request]);

  React.useEffect(() => {
    if (!enabled) {
      setItems(null);
      setPoints(undefined);
      setErrorCode(null);
      setActionErrorCode(null);
      return;
    }
    void loadAchievements(false);
    void loadPoints();
  }, [enabled, loadAchievements, loadPoints]);

  const handleClaim = async (item: AchievementItem) => {
    if (!enabled || claimLockRef.current.has(item.code)) return;
    claimLockRef.current.add(item.code);
    setClaimingCode(item.code);
    setActionErrorCode(null);
    try {
      const res = await request<ClaimAchievementResponse>(
        API_PATHS.achievementClaim.replace(':code', encodeURIComponent(item.code)),
        { method: 'POST' },
      );
      setPoints(res.points);
      setItems((prev) =>
        prev ? prev.map((entry) => (entry.code === item.code ? res.achievement : entry)) : prev,
      );
      notifyPointsChanged();
      toast(t('achievements.claimSuccess', { hp: res.granted.hp, xp: res.granted.xp }), 'success');
      // 重新读取成就列表与徽章状态（真实服务端状态为准）
      void loadAchievements(true);
    } catch (error) {
      const code = errorCodeOf(error);
      setActionErrorCode(code);
      toast(t(errorMessageKey(error)), 'error');
    } finally {
      claimLockRef.current.delete(item.code);
      setClaimingCode(null);
    }
  };

  if (!enabled) {
    return (
      <div className="animate-fade-in">
        <PageHeader title={t('achievements.title')} />
        <Card>
          <CardContent className="py-8 text-center text-[13px] text-muted-foreground">
            {t('achievements.unavailable')}
          </CardContent>
        </Card>
      </div>
    );
  }

  const nameFor = (item: AchievementItem) =>
    i18n.exists(item.nameKey) ? t(item.nameKey) : item.name;
  const descFor = (item: AchievementItem) =>
    i18n.exists(item.descriptionKey) ? t(item.descriptionKey) : t('achievements.unknownDesc');

  return (
    <div className="animate-fade-in">
      <PageHeader title={t('achievements.title')} subtitle={t('achievements.subtitle')} />

      <div className="mb-4">{points && <PointsBalance data={points} />}</div>

      {actionErrorCode && (
        <p
          role="alert"
          className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
        >
          {t(errorMessageKey({ code: actionErrorCode }))}
        </p>
      )}

      {loading && !items && (
        <div className="space-y-2.5" aria-busy="true" aria-label={t('achievements.loading')}>
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} className="h-[132px] rounded-2xl" />
          ))}
        </div>
      )}

      {!loading && errorCode && (
        <InlineError code={errorCode} onRetry={() => void loadAchievements(false)} />
      )}

      {!loading && !errorCode && items && items.length === 0 && (
        <EmptyState
          icon={<Trophy className="size-5" aria-hidden="true" />}
          title={t('achievements.empty')}
        />
      )}

      {!loading && !errorCode && items && items.length > 0 && (
        <ul className="space-y-3" data-testid="achievements-list">
          {items.map((item) => {
            const status = item.claimed
              ? 'claimed'
              : item.unlocked
                ? 'claimable'
                : 'locked';
            const statusLabel =
              status === 'claimed'
                ? t('achievements.statusClaimed')
                : status === 'claimable'
                  ? t('achievements.statusClaimable')
                  : t('achievements.statusLocked');
            const claiming = claimingCode === item.code;
            return (
              <li key={item.code} data-testid={`achievement-${item.code}`}>
                <Card>
                  <CardContent className="space-y-3 pt-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <h2 className="text-[15px] leading-snug font-semibold">{nameFor(item)}</h2>
                        <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                          {descFor(item)}
                        </p>
                      </div>
                      <Badge
                        data-testid={`achievement-status-${item.code}`}
                        variant={status === 'claimed' ? 'success' : status === 'claimable' ? 'accent' : 'secondary'}
                      >
                        {statusLabel}
                      </Badge>
                    </div>

                    <div className="space-y-1.5">
                      <progress
                        className="h-2 w-full accent-primary"
                        aria-label={`${nameFor(item)} ${t('achievements.progress', {
                          progress: item.progress,
                          threshold: item.threshold,
                        })}`}
                        max={item.threshold}
                        value={Math.min(item.progress, item.threshold)}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted-foreground">
                        <span>
                          {t('achievements.progress', {
                            progress: item.progress,
                            threshold: item.threshold,
                          })}
                        </span>
                        <span className="font-medium text-foreground">
                          {t('achievements.reward', { hp: item.rewardHp, xp: item.rewardXp })}
                        </span>
                      </div>
                      {item.claimed && item.claimedAt && (
                        <p className="text-[12px] text-muted-foreground">
                          {t('achievements.claimedAt', {
                            time: formatDateTime(item.claimedAt, i18n.language),
                          })}
                        </p>
                      )}
                    </div>

                    {item.enabled && item.unlocked && !item.claimed && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={claiming}
                        onClick={() => void handleClaim(item)}
                      >
                        {claiming && <Loader2 className="animate-spin" aria-hidden="true" />}
                        {claiming ? t('achievements.claiming') : t('achievements.claim')}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
