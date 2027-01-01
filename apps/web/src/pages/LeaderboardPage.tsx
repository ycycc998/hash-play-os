import * as React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  LEADERBOARD_SCOPES,
  type LeaderboardItem,
  type LeaderboardResponse,
  type LeaderboardScope,
  type PrivacySettingsResponse,
} from '@hash-play/shared-types';
import { BarChart3, CalendarRange, RefreshCw, Trophy, UserPlus, Users } from 'lucide-react';
import { EmptyState } from '@web/components/EmptyState';
import { PageHeader } from '@web/components/PageHeader';
import { InlineError } from '@web/components/StatusScreens';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card } from '@web/components/ui/card';
import { Skeleton } from '@web/components/ui/skeleton';
import { Switch } from '@web/components/ui/switch';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { isApiError } from '@web/lib/api';
import { errorMessageKey } from '@web/lib/errors';
import { cn } from '@web/lib/utils';
import { formatUtc7DateTime } from '@web/lib/v11';

const LEADERBOARD_FLAG = 'v11.leaderboard';

/**
 * V1.1 M5-F03：真实榜单页 `/leaderboard`（受 v11.leaderboard 门禁）。
 * 只展示真实聚合数据（XP，不含 admin_adjust），不发放任何奖励；displayName 直接来自 API。
 * flag 关闭不渲染业务内容、不发业务请求。
 */
export function LeaderboardPage() {
  const { t } = useTranslation();
  const flags = useFeatureFlags();
  const enabled = flags.enabled(LEADERBOARD_FLAG);

  if (!enabled) {
    return (
      <div className="page-enter min-w-0">
        <PageHeader title={t('leaderboard.title')} />
        <Card>
          <div
            data-testid="leaderboard-unavailable"
            className="py-8 text-center text-[13px] text-muted-foreground"
          >
            {t('leaderboard.unavailable')}
          </div>
        </Card>
      </div>
    );
  }
  return <LeaderboardPageInner />;
}

function rankTone(rank: number): string {
  if (rank === 1) return 'bg-grad-gold text-white shadow-[0_6px_14px_-8px_rgba(217,119,6,0.75)]';
  if (rank === 2) return 'bg-grad-warm text-white shadow-[0_6px_14px_-8px_rgba(124,58,237,0.7)]';
  if (rank === 3) return 'bg-grad-cool text-white shadow-[0_6px_14px_-8px_rgba(79,70,229,0.7)]';
  return 'bg-secondary text-muted-foreground';
}

function LeaderboardPageInner() {
  const { t, i18n } = useTranslation();
  const { request } = useAuth();
  const { toast } = useToast();

  const [scope, setScope] = React.useState<LeaderboardScope>('friends');
  const [data, setData] = React.useState<LeaderboardResponse | undefined>(undefined);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [privacyBusy, setPrivacyBusy] = React.useState(false);
  const [privacyErrorKey, setPrivacyErrorKey] = React.useState<string | null>(null);

  const seqRef = React.useRef(0);
  const privacyLockRef = React.useRef(false);

  const load = React.useCallback(
    async (nextScope: LeaderboardScope, silent = false): Promise<void> => {
      const seq = ++seqRef.current;
      if (!silent) {
        setLoading(true);
        setErrorCode(null);
        setData(undefined);
      }
      try {
        const res = await request<LeaderboardResponse>(
          `${API_PATHS.leaderboard}?scope=${encodeURIComponent(nextScope)}`,
        );
        if (seq !== seqRef.current) return;
        setData(res);
        setErrorCode(null);
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (isApiError(error) && error.status === 401) return;
        if (!silent) {
          setData(undefined);
          setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
        } else {
          setPrivacyErrorKey(errorMessageKey(error));
        }
      } finally {
        if (seq === seqRef.current && !silent) setLoading(false);
      }
    },
    [request],
  );

  React.useEffect(() => {
    void load(scope, false);
    return () => {
      seqRef.current += 1;
    };
  }, [load, scope]);

  const toggleOptIn = async (next: boolean) => {
    if (privacyLockRef.current) return;
    privacyLockRef.current = true;
    setPrivacyBusy(true);
    setPrivacyErrorKey(null);
    try {
      await request<PrivacySettingsResponse>(API_PATHS.mePrivacy, {
        method: 'PATCH',
        body: { leaderboardOptIn: next },
      });
      toast(t('leaderboard.privacySaved'), 'success');
      // 后端已即时清空榜单缓存；重新拉取当前范围以反映真实可见集合
      await load(scope, true);
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setPrivacyErrorKey(errorMessageKey(error));
    } finally {
      privacyLockRef.current = false;
      setPrivacyBusy(false);
    }
  };

  return (
    <div className="page-enter min-w-0 space-y-5">
      <PageHeader
        title={t('leaderboard.title')}
        subtitle={t('leaderboard.subtitle')}
        action={
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={t('leaderboard.refresh')}
            disabled={loading}
            onClick={() => void load(scope, false)}
          >
            <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
          </Button>
        }
      />

      <div
        role="tablist"
        aria-label={t('leaderboard.tabsLabel')}
        className="relative grid grid-cols-2 rounded-full border border-border/70 bg-secondary/80 p-1 backdrop-blur"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-card shadow-[var(--shadow-card)] ring-1 ring-border/60 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: `translateX(${scope === 'team' ? '100%' : '0'})` }}
        />
        {LEADERBOARD_SCOPES.map((value) => {
          const active = scope === value;
          return (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`leaderboard-tab-${value}`}
              onClick={() => {
                if (value !== scope) {
                  setPrivacyErrorKey(null);
                  setScope(value);
                }
              }}
              className={cn(
                'relative z-10 h-11 rounded-full text-[13px] font-semibold transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`leaderboard.${value}`)}
            </button>
          );
        })}
      </div>

      {loading && !data && (
        <div className="space-y-3" aria-busy="true" aria-label={t('common.loading')}>
          <Skeleton className="h-20 rounded-[18px]" />
          <Skeleton className="h-56 rounded-[22px]" />
          <Skeleton className="h-16 rounded-[22px]" />
        </div>
      )}

      {!loading && errorCode && !data && (
        <InlineError code={errorCode} onRetry={() => void load(scope, false)} />
      )}

      {data && (
        <LeaderboardContent
          data={data}
          scope={scope}
          lang={i18n.language}
          privacyBusy={privacyBusy}
          privacyErrorKey={privacyErrorKey}
          onToggleOptIn={toggleOptIn}
        />
      )}
    </div>
  );
}

function LeaderboardContent({
  data,
  scope,
  lang,
  privacyBusy,
  privacyErrorKey,
  onToggleOptIn,
}: {
  data: LeaderboardResponse;
  scope: LeaderboardScope;
  lang: string;
  privacyBusy: boolean;
  privacyErrorKey: string | null;
  onToggleOptIn: (next: boolean) => Promise<void>;
}) {
  const { t } = useTranslation();
  const onlyMe =
    data.items.length <= 1 && data.items.every((item: LeaderboardItem) => item.isMe);

  return (
    <div className="space-y-5">
      {/* 我的排名固定条：即使不在 Top50 也展示真实 me.rank / me.score */}
      <section
        data-testid="leaderboard-me"
        className="glass-bar sticky top-[60px] z-20 flex items-center justify-between gap-3 rounded-[18px] border border-border px-4 py-3 shadow-[var(--shadow-card)]"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="bg-grad-brand inline-flex size-10 shrink-0 items-center justify-center rounded-[13px] text-white ring-1 ring-white/25 ring-inset">
            <Trophy className="size-[18px]" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-muted-foreground">
              {t('leaderboard.myRank')}
            </div>
            <div
              data-testid="leaderboard-me-rank"
              className="text-[20px] leading-tight font-bold tabular-nums"
            >
              {data.me.rank === null ? t('leaderboard.notRanked') : `#${data.me.rank}`}
            </div>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div
            data-testid="leaderboard-me-score"
            className="text-[20px] leading-tight font-bold tabular-nums"
          >
            {t('leaderboard.scoreUnit', { score: data.me.score })}
          </div>
          <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
            {t('leaderboard.totalCount', { count: data.total })}
          </div>
        </div>
      </section>

      {!data.me.optIn && (
        <Card data-testid="leaderboard-privacy-guide">
          <div className="space-y-3 p-4">
            <div className="flex items-start gap-3">
              <span className="bg-grad-soft inline-flex size-10 shrink-0 items-center justify-center rounded-[13px] text-primary ring-1 ring-primary/10 ring-inset">
                <Users className="size-[18px]" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[17px] leading-snug font-semibold">
                  {t('leaderboard.privacyTitle')}
                </h2>
                <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
                  {t('leaderboard.privacyDesc')}
                </p>
              </div>
            </div>
            <p className="text-[12.5px] leading-relaxed text-muted-foreground">
              {t('leaderboard.privacyHint')}
            </p>
            <div className="flex items-center justify-between gap-4 rounded-[16px] border border-border/60 bg-[var(--surface-2)] px-3.5 py-3">
              <div className="min-w-0">
                <label htmlFor="leaderboard-optin" className="text-[14px] font-semibold">
                  {t('leaderboard.optIn')}
                </label>
                {privacyBusy && (
                  <p className="mt-0.5 text-[12px] text-muted-foreground">
                    {t('leaderboard.privacySaving')}
                  </p>
                )}
              </div>
              <Switch
                id="leaderboard-optin"
                aria-label={t('leaderboard.optIn')}
                checked={data.me.optIn}
                disabled={privacyBusy}
                onCheckedChange={(checked) => void onToggleOptIn(checked)}
              />
            </div>
            {privacyErrorKey && (
              <p
                role="alert"
                data-testid="leaderboard-privacy-error"
                className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-[13px] font-medium text-destructive"
              >
                {t(privacyErrorKey)}
              </p>
            )}
          </div>
        </Card>
      )}

      {scope === 'friends' && onlyMe && (
        <section
          data-testid="leaderboard-friends-guide"
          className="apple-grouped flex flex-col items-start gap-3 p-4"
        >
          <div className="flex items-start gap-3">
            <span className="bg-grad-cool inline-flex size-10 shrink-0 items-center justify-center rounded-[13px] text-white ring-1 ring-white/25 ring-inset">
              <UserPlus className="size-[18px]" aria-hidden="true" />
            </span>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              {t('leaderboard.friendsGuide')}
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link to="/share" data-testid="leaderboard-invite-link">
              {t('leaderboard.inviteFriends')}
            </Link>
          </Button>
        </section>
      )}

      {scope === 'team' && onlyMe && (
        <section
          data-testid="leaderboard-team-guide"
          className="apple-grouped flex flex-col items-start gap-3 p-4"
        >
          <div className="flex items-start gap-3">
            <span className="bg-grad-warm inline-flex size-10 shrink-0 items-center justify-center rounded-[13px] text-white ring-1 ring-white/25 ring-inset">
              <Users className="size-[18px]" aria-hidden="true" />
            </span>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              {t('leaderboard.teamGuide')}
            </p>
          </div>
          <Button asChild size="sm">
            <Link to="/team" data-testid="leaderboard-go-team">
              {t('leaderboard.goTeam')}
            </Link>
          </Button>
        </section>
      )}

      <section aria-labelledby="leaderboard-list-title" className="space-y-3">
        <div className="flex items-end justify-between gap-2">
          <div>
            <h2 id="leaderboard-list-title" className="text-[20px] leading-tight font-semibold">
              {t(`leaderboard.${scope}`)}
            </h2>
            <span aria-hidden="true" className="mt-1.5 block h-1 w-6 rounded-full bg-grad-brand" />
          </div>
          <span className="text-[12px] text-muted-foreground tabular-nums">
            {t('leaderboard.totalCount', { count: data.total })}
          </span>
        </div>

        {data.items.length === 0 ? (
          <div data-testid="leaderboard-empty">
            <EmptyState
              icon={<BarChart3 className="size-6" aria-hidden="true" />}
              title={t('leaderboard.empty')}
            />
          </div>
        ) : (
          <div
            role="list"
            data-testid="leaderboard-list"
            className="apple-grouped divide-y divide-border overflow-hidden"
          >
            {data.items.map((item, index) => (
              <article
                key={item.userId}
                role="listitem"
                data-testid={`leaderboard-row-${item.userId}`}
                data-rank={item.rank}
                data-me={item.isMe ? 'true' : 'false'}
                style={{ '--i': Math.min(index, 8) } as React.CSSProperties}
                className={cn(
                  'stagger-item flex items-center gap-3 px-4 py-3',
                  item.isMe && 'bg-accent/50',
                )}
              >
                <span
                  data-testid={`leaderboard-rank-${item.userId}`}
                  className={cn(
                    'inline-flex size-9 shrink-0 items-center justify-center rounded-full text-[13px] font-bold tabular-nums ring-1 ring-white/20 ring-inset',
                    rankTone(item.rank),
                  )}
                >
                  {item.rank}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 text-[15px] leading-snug font-semibold break-words">
                      {item.displayName}
                    </span>
                    {item.isMe && (
                      <Badge variant="accent" className="shrink-0">
                        {t('leaderboard.meBadge')}
                      </Badge>
                    )}
                  </span>
                </span>
                <span
                  data-testid={`leaderboard-score-${item.userId}`}
                  className="shrink-0 text-[15px] font-bold tabular-nums"
                >
                  {t('leaderboard.scoreUnit', { score: item.score })}
                </span>
              </article>
            ))}
          </div>
        )}
      </section>

      <section
        data-testid="leaderboard-period"
        className="apple-grouped space-y-2 p-4 text-[12.5px] leading-relaxed text-muted-foreground"
      >
        <p className="flex items-start gap-2">
          <CalendarRange className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span className="tabular-nums">
            {t('leaderboard.period', {
              start: formatUtc7DateTime(data.periodStart, lang),
              end: formatUtc7DateTime(data.periodEnd, lang),
            })}
          </span>
        </p>
        <p>{t('leaderboard.rules')}</p>
      </section>
    </div>
  );
}
