import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  type ClaimSeasonResponse,
  type PointsMeResponse,
  type SeasonCurrentResponse,
  type SeasonEffectiveStatus,
  type SeasonMetric,
  type SeasonTaskItem,
  type SeasonsMeResponse,
} from '@hash-play/shared-types';
import {
  CalendarCheck,
  CalendarRange,
  CheckCircle2,
  Compass,
  Gamepad2,
  Gift,
  Puzzle,
  RefreshCw,
  Swords,
  Trophy,
} from 'lucide-react';
import { EmptyState } from '@web/components/EmptyState';
import { PageHeader } from '@web/components/PageHeader';
import { InlineError } from '@web/components/StatusScreens';
import { AnimatedNumber } from '@web/components/ui/animated-number';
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
import { cn } from '@web/lib/utils';
import {
  countSeasonProgress,
  effectiveSeasonStatusLabelKey,
  formatCountdown,
  formatUtc7DateTime,
  serverNowFrom,
} from '@web/lib/v11';

const SEASONS_FLAG = 'v11.seasons';

const METRIC_META: Record<SeasonMetric, { icon: typeof Gamepad2; tone: string }> = {
  game_rounds: { icon: Gamepad2, tone: 'bg-grad-cool' },
  daily_signin: { icon: CalendarCheck, tone: 'bg-grad-gold' },
  puzzle_solved: { icon: Puzzle, tone: 'bg-grad-warm' },
  duel_revealed: { icon: Swords, tone: 'bg-grad-warm' },
  explore_activity: { icon: Compass, tone: 'bg-grad-success' },
};

const STATUS_BADGE: Record<SeasonEffectiveStatus, 'success' | 'warning' | 'secondary'> = {
  active: 'success',
  upcoming: 'warning',
  ended: 'secondary',
};

interface ServerClock {
  serverTime: string;
  receivedAt: number;
}

/**
 * V1.1 M5-F01：免费赛季页 `/season`（受 v11.seasons 门禁）。
 * flag 关闭不渲染内容、不发任何业务请求；数据全部来自真实 API；仅固定 HP/XP 奖励，无付费/排名奖励。
 */
export function SeasonPage() {
  const { t } = useTranslation();
  const flags = useFeatureFlags();
  const enabled = flags.enabled(SEASONS_FLAG);

  if (!enabled) {
    return (
      <div className="page-enter min-w-0">
        <PageHeader title={t('seasons.title')} />
        <Card>
          <CardContent
            data-testid="season-unavailable"
            className="py-8 text-center text-[13px] text-muted-foreground"
          >
            {t('seasons.unavailable')}
          </CardContent>
        </Card>
      </div>
    );
  }
  return <SeasonPageInner />;
}

function SeasonPageInner() {
  const { t, i18n } = useTranslation();
  const { request } = useAuth();
  const { toast } = useToast();

  const [data, setData] = React.useState<SeasonCurrentResponse>();
  const [points, setPoints] = React.useState<PointsMeResponse>();
  const [history, setHistory] = React.useState<SeasonsMeResponse>();
  const [loading, setLoading] = React.useState(true);
  const [loadErrorCode, setLoadErrorCode] = React.useState<string | null>(null);
  const [actionErrorKey, setActionErrorKey] = React.useState<string | null>(null);
  const [busyCode, setBusyCode] = React.useState<string | null>(null);
  const [clock, setClock] = React.useState<ServerClock>(() => ({
    serverTime: new Date().toISOString(),
    receivedAt: Date.now(),
  }));
  const [tick, setTick] = React.useState(() => Date.now());

  const seqRef = React.useRef(0);
  const lockRef = React.useRef(false);

  const load = React.useCallback(
    async (silent = false): Promise<void> => {
      const seq = ++seqRef.current;
      if (!silent) {
        setLoading(true);
        setLoadErrorCode(null);
      }
      try {
        const [current, pointsRes] = await Promise.all([
          request<SeasonCurrentResponse>(API_PATHS.seasonsCurrent),
          request<PointsMeResponse>(API_PATHS.pointsMe),
        ]);
        if (seq !== seqRef.current) return;
        setClock({ serverTime: current.serverTime, receivedAt: Date.now() });
        setTick(Date.now());
        setData(current);
        setPoints(pointsRes);
        if (current.season === null) {
          try {
            const me = await request<SeasonsMeResponse>(API_PATHS.seasonsMe);
            if (seq === seqRef.current) setHistory(me);
          } catch {
            /* 历史赛季读取失败不影响空态展示 */
          }
        } else {
          setHistory(undefined);
        }
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (!silent) {
          setData(undefined);
          setLoadErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
        }
      } finally {
        if (seq === seqRef.current && !silent) setLoading(false);
      }
    },
    [request],
  );

  React.useEffect(() => {
    void load(false);
    return () => {
      seqRef.current += 1;
    };
  }, [load]);

  const season = data?.season ?? null;
  const countdownActive = season !== null && season.effectiveStatus === 'active';

  React.useEffect(() => {
    if (!countdownActive) return;
    const timer = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [countdownActive]);

  const claimTask = async (task: SeasonTaskItem) => {
    if (!season || lockRef.current) return;
    lockRef.current = true;
    setBusyCode(task.code);
    setActionErrorKey(null);
    const path = API_PATHS.seasonClaim.replace(':code', encodeURIComponent(season.code));
    try {
      const res = await request<ClaimSeasonResponse>(path, {
        method: 'POST',
        body: { taskCode: task.code },
      });
      setPoints(res.points);
      setData((prev) =>
        prev && prev.season
          ? {
              ...prev,
              season: res.season,
              tasks: prev.tasks.map((item) => (item.code === res.task.code ? res.task : item)),
            }
          : prev,
      );
      notifyPointsChanged();
      toast(t('seasons.claimSuccess', { hp: res.granted.hp, xp: res.granted.xp }), 'success');
    } catch (error) {
      setActionErrorKey(errorMessageKey(error));
      // 状态类错误（已领取/未达标/已结束）回读真实状态，避免本地视图与服务端不一致
      void load(true);
    } finally {
      lockRef.current = false;
      setBusyCode(null);
    }
  };

  return (
    <div className="page-enter min-w-0 space-y-5">
      <PageHeader
        title={t('seasons.title')}
        subtitle={t('seasons.subtitle')}
        action={
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={t('common.refresh')}
            disabled={loading}
            onClick={() => void load(false)}
          >
            <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
          </Button>
        }
      />

      {actionErrorKey && (
        <p
          role="alert"
          data-testid="season-error"
          className="rounded-[16px] bg-destructive/10 px-3.5 py-2.5 text-[13px] font-medium text-destructive"
        >
          {t(actionErrorKey)}
        </p>
      )}

      {loading && !data && (
        <div className="space-y-3" aria-busy="true" aria-label={t('common.loading')}>
          <Skeleton className="h-36 rounded-[26px]" />
          <Skeleton className="h-24 rounded-[22px]" />
          <Skeleton className="h-44 rounded-[22px]" />
        </div>
      )}

      {!loading && loadErrorCode && !data && (
        <InlineError code={loadErrorCode} onRetry={() => void load(false)} />
      )}

      {data && data.season === null && (
        <>
          <div data-testid="season-empty" className="stagger-item">
            <EmptyState
              icon={<CalendarRange className="size-6" aria-hidden="true" />}
              title={t('seasons.empty')}
              description={t('seasons.emptyDesc')}
            />
          </div>
          {history && (
            <section aria-labelledby="season-history-title" className="space-y-3">
              <div>
                <h2 id="season-history-title" className="text-[20px] leading-tight font-semibold">
                  {t('seasons.history')}
                </h2>
                <span aria-hidden="true" className="mt-1.5 block h-1 w-6 rounded-full bg-grad-brand" />
              </div>
              {history.items.length === 0 ? (
                <p
                  data-testid="season-history-empty"
                  className="apple-grouped px-4 py-6 text-center text-[13px] text-muted-foreground"
                >
                  {t('seasons.historyEmpty')}
                </p>
              ) : (
                <div className="apple-grouped divide-y divide-border overflow-hidden" data-testid="season-history">
                  {history.items.map((item, index) => (
                    <article
                      key={item.id}
                      data-testid={`season-history-${item.code}`}
                      className="stagger-item space-y-1.5 p-4"
                      style={{ '--i': index } as React.CSSProperties}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="min-w-0 text-[15px] leading-snug font-semibold break-words">
                          {item.name}
                        </h3>
                        <Badge variant={STATUS_BADGE[item.effectiveStatus]} className="shrink-0">
                          {t(effectiveSeasonStatusLabelKey(item.effectiveStatus))}
                        </Badge>
                      </div>
                      <p className="text-[12px] text-muted-foreground tabular-nums">
                        {t('seasons.range', {
                          start: formatUtc7DateTime(item.startsAt, i18n.language),
                          end: formatUtc7DateTime(item.endsAt, i18n.language),
                        })}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary" className="tabular-nums">
                          {t('seasons.claimedCount', { done: item.claimedCount, total: item.taskCount })}
                        </Badge>
                        <span className="bg-grad-soft inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-semibold text-accent-foreground tabular-nums">
                          {t('seasons.historySummary', {
                            count: item.claimedCount,
                            hp: item.claimedHp,
                            xp: item.claimedXp,
                          })}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {data && data.season !== null && (
        <SeasonContent
          data={data}
          points={points}
          clock={clock}
          tick={tick}
          busyCode={busyCode}
          onClaim={claimTask}
          lang={i18n.language}
        />
      )}
    </div>
  );
}

function SeasonContent({
  data,
  points,
  clock,
  tick,
  busyCode,
  onClaim,
  lang,
}: {
  data: SeasonCurrentResponse;
  points: PointsMeResponse | undefined;
  clock: ServerClock;
  tick: number;
  busyCode: string | null;
  onClaim: (task: SeasonTaskItem) => Promise<void>;
  lang: string;
}) {
  const { t } = useTranslation();
  const season = data.season;
  if (!season) return null;

  const summary = countSeasonProgress(data.tasks);
  const targetIso = season.effectiveStatus === 'upcoming' ? season.startsAt : season.endsAt;
  const remainingMs =
    season.effectiveStatus === 'ended'
      ? 0
      : Date.parse(targetIso) - serverNowFrom(clock.serverTime, clock.receivedAt, tick);
  const countdown = formatCountdown(remainingMs);

  return (
    <>
      <section
        data-testid="season-header"
        className="hero-card relative overflow-hidden rounded-[26px] p-5 shadow-[0_20px_44px_-20px_rgba(79,70,229,0.85)]"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-12 size-48 rounded-full bg-[radial-gradient(circle,rgba(34,211,238,0.55),transparent_70%)]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-20 -left-12 size-52 rounded-full bg-[radial-gradient(circle,rgba(236,72,153,0.4),transparent_70%)]"
        />
        <div className="relative space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="season-status"
              className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white/90 ring-1 ring-white/20 ring-inset"
            >
              <Trophy className="size-3" aria-hidden="true" />
              {t(effectiveSeasonStatusLabelKey(season.effectiveStatus))}
            </span>
            <span className="rounded-full bg-white px-2.5 py-1 text-[11px] leading-none font-bold text-[#4338ca]">
              {t('seasons.freeBadge')}
            </span>
          </div>
          <h2 className="text-[22px] leading-tight font-bold break-words text-white">{season.name}</h2>
          <p className="text-[12.5px] font-medium text-white/80 tabular-nums">
            {t('seasons.range', {
              start: formatUtc7DateTime(season.startsAt, lang),
              end: formatUtc7DateTime(season.endsAt, lang),
            })}
          </p>
          {season.effectiveStatus !== 'ended' ? (
            <p
              data-testid="season-countdown"
              className="text-[15px] font-semibold text-white tabular-nums"
            >
              {t(
                season.effectiveStatus === 'upcoming' ? 'seasons.countdownStarts' : 'seasons.countdownEnds',
                {
                  time:
                    countdown.days > 0
                      ? t('seasons.countdownDays', { days: countdown.days, time: countdown.clock })
                      : countdown.clock,
                },
              )}
            </p>
          ) : (
            <p data-testid="season-countdown" className="text-[15px] font-semibold text-white/85">
              {t('seasons.ended')}
            </p>
          )}
          {points && (
            <div
              data-testid="season-points"
              className="flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-[16px] bg-white/12 px-3.5 py-2.5 ring-1 ring-white/15 ring-inset"
            >
              <span className="text-[11px] font-semibold text-white/75">{t('seasons.myPoints')}</span>
              <AnimatedNumber value={points.hp} suffix=" HP" className="text-[20px] leading-none font-bold text-white" />
              <AnimatedNumber value={points.xp} suffix=" XP" className="text-[16px] leading-none font-semibold text-white/85" />
            </div>
          )}
        </div>
      </section>

      <section data-testid="season-progress" className="apple-grouped space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[17px] leading-snug font-semibold">
            {t('seasons.claimedCount', { done: summary.completed, total: summary.total })}
          </h2>
          <span className="bg-grad-soft inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-semibold text-accent-foreground tabular-nums">
            {t('seasons.totalClaimed', { hp: season.claimedHp, xp: season.claimedXp })}
          </span>
        </div>
        <progress
          className="h-2 w-full accent-primary"
          aria-label={t('seasons.progress')}
          max={Math.max(1, summary.total)}
          value={summary.completed}
        />
        {season.effectiveStatus === 'ended' && (
          <p data-testid="season-readonly" className="text-[12.5px] text-muted-foreground">
            {t('seasons.readOnlyEnded')}
          </p>
        )}
        {season.effectiveStatus === 'upcoming' && (
          <p data-testid="season-readonly" className="text-[12.5px] text-muted-foreground">
            {t('seasons.readOnlyUpcoming')}
          </p>
        )}
      </section>

      <section aria-labelledby="season-tasks-title" className="space-y-3">
        <div>
          <h2 id="season-tasks-title" className="text-[20px] leading-tight font-semibold">
            {t('seasons.tasksTitle')}
          </h2>
          <span aria-hidden="true" className="mt-1.5 block h-1 w-6 rounded-full bg-grad-brand" />
        </div>
        {data.tasks.length === 0 ? (
          <p className="apple-grouped px-4 py-6 text-center text-[13px] text-muted-foreground">
            {t('seasons.empty')}
          </p>
        ) : (
          <div className="space-y-3">
            {data.tasks.map((task, index) => {
              const meta = METRIC_META[task.metric] ?? { icon: Gift, tone: 'bg-grad-cool' };
              const Icon = meta.icon;
              const name = t(`seasons.taskNames.${task.code}`, { defaultValue: task.code });
              const description = t(`seasons.taskDescriptions.${task.code}`, { defaultValue: '' });
              const claiming = busyCode === task.code;
              return (
                <article
                  key={task.code}
                  data-testid={`season-task-${task.code}`}
                  className="apple-grouped stagger-item space-y-3 p-4"
                  style={{ '--i': Math.min(index, 8) } as React.CSSProperties}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={cn(
                        'inline-flex size-11 shrink-0 items-center justify-center rounded-[14px] text-white shadow-[0_8px_18px_-8px_rgba(79,70,229,0.65)] ring-1 ring-white/25 ring-inset',
                        meta.tone,
                      )}
                    >
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-[15px] leading-snug font-semibold break-words">{name}</h3>
                      {description && (
                        <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
                          {description}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0">
                      {task.claimed ? (
                        <Badge variant="success" data-testid={`season-status-${task.code}`}>
                          <CheckCircle2 className="size-3" aria-hidden="true" />
                          {t('seasons.claimed')}
                        </Badge>
                      ) : task.claimable ? (
                        <Button
                          type="button"
                          size="sm"
                          data-testid={`season-claim-${task.code}`}
                          disabled={busyCode !== null}
                          onClick={() => void onClaim(task)}
                        >
                          {claiming ? t('seasons.claiming') : t('seasons.claim')}
                        </Button>
                      ) : (
                        <Badge
                          variant={task.completed ? 'outline' : 'secondary'}
                          data-testid={`season-status-${task.code}`}
                        >
                          {t(task.completed ? 'seasons.completed' : 'seasons.pending')}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="bg-grad-soft inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-semibold text-accent-foreground tabular-nums">
                      {t('seasons.reward', { hp: task.rewardHp, xp: task.rewardXp })}
                    </span>
                    <span
                      data-testid={`season-progress-text-${task.code}`}
                      className="text-[12.5px] font-medium text-muted-foreground tabular-nums"
                    >
                      {task.progress}/{task.target}
                    </span>
                  </div>
                  <progress
                    className="h-2 w-full accent-primary"
                    aria-label={name}
                    max={task.target}
                    value={task.progress}
                  />
                </article>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
