import * as React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { API_PATHS, LEVEL_THRESHOLDS, type PointsMeResponse, type Paginated, type PointLedgerItem, type TasksResponse, type ClaimTaskResponse } from '@hash-play/shared-types';
import {
  BadgeCheck,
  CalendarCheck,
  ChevronRight,
  Coins,
  Flame,
  Gamepad2,
  ListChecks,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import { AdsSlot } from '@web/components/AdsSlot';
import { useAuth } from '@web/contexts/AuthContext';
import { PageHeader } from '@web/components/PageHeader';
import { AnimatedNumber } from '@web/components/ui/animated-number';
import { Badge } from '@web/components/ui/badge';
import { ProgressRing } from '@web/components/ui/progress-ring';
import { Button } from '@web/components/ui/button';
import { useToast } from '@web/components/ui/toast';
import { errorMessageKey } from '@web/lib/errors';
import { POINTS_CHANGED_EVENT } from '@web/lib/points';
import { cn } from '@web/lib/utils';
export function PointsBalance({ data }: { data: PointsMeResponse }) {
  const { t } = useTranslation();
  const floor = LEVEL_THRESHOLDS.find(x => x.level === data.level)?.minXp ?? 0;
  return <section
    data-testid="growth-card"
    className="hero-card relative overflow-hidden rounded-[26px] p-5 shadow-[0_20px_44px_-20px_rgba(79,70,229,0.85)]"
  >
    <span aria-hidden="true" className="pointer-events-none absolute -top-16 -right-12 size-48 rounded-full bg-[radial-gradient(circle,rgba(34,211,238,0.55),transparent_70%)]" />
    <span aria-hidden="true" className="pointer-events-none absolute -bottom-20 -left-12 size-52 rounded-full bg-[radial-gradient(circle,rgba(236,72,153,0.4),transparent_70%)]" />
    <div className="relative flex items-center justify-between gap-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white/90 ring-1 ring-white/20 ring-inset">
            <Sparkles className="size-3" aria-hidden="true" />
            {t('points.level')}
          </span>
          <span className="rounded-full bg-white px-2.5 py-1 text-[12px] leading-none font-bold text-[#4338ca] shadow-[0_4px_12px_-4px_rgba(0,0,0,0.35)]">L{data.level}</span>
        </div>
        <div className="mt-3.5 flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
          <AnimatedNumber value={data.hp} suffix=" HP" className="text-[34px] leading-none font-bold text-white" />
          <AnimatedNumber value={data.xp} suffix=" XP" className="text-[26px] leading-none font-semibold text-white/80" />
        </div>
        <p className="mt-2.5 text-[12.5px] font-medium text-white/80">{t('points.today')} {data.todayEarned.hp} HP · {data.todayEarned.xp} XP</p>
      </div>
      <ProgressRing value={data.progressPercent} size={92} stroke={9}>
        <span className="text-[21px] leading-none font-bold text-white tabular-nums">{data.progressPercent}%</span>
        <span className="mt-0.5 text-[10px] font-medium text-white/75">XP</span>
      </ProgressRing>
    </div>
    <div className="relative mt-4 space-y-2">
      <progress className="h-2 w-full" aria-label={t('points.level')} max={100} value={data.progressPercent} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-white/85">
        <span className="font-medium">{data.nextLevelXp === null ? t('points.max') : `${floor} → ${data.nextLevelXp} XP · ${data.progressPercent}%`}</span>
        {data.nextLevelXp !== null && <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium">{t('points.next')} {data.nextLevelXp}</span>}
      </div>
    </div>
  </section>;
}

export function PointsSummary() {
  const { request } = useAuth();
  const { t } = useTranslation();
  const [data, setData] = React.useState<PointsMeResponse>();
  const [error, setError] = React.useState<unknown>();
  React.useEffect(() => {
    let active = true;
    const load = () => {
      request<PointsMeResponse>(API_PATHS.pointsMe).then(d => {
        if (active)
          setData(d);
      }).catch(e => {
        if (active)
          setError(e);
      });
    };
    load();
    window.addEventListener(POINTS_CHANGED_EVENT, load);
    return () => {
      active = false;
      window.removeEventListener(POINTS_CHANGED_EVENT, load);
    };
  }, [request]);
  return <div className="space-y-3">
    {data && <PointsBalance data={data} />}
    {error ? <p role="alert" className="text-[13px] text-destructive">{t(errorMessageKey(error))}</p> : !data && <p className="text-[13px] text-muted-foreground">{t('common.loading')}</p>}
    <nav className="grid grid-cols-2 gap-3">
      <Link className="apple-press apple-grouped group flex items-center gap-3 p-3.5 hover:border-primary/20 hover:bg-secondary/40" to="/points">
        <span className="bg-grad-gold inline-flex size-10 shrink-0 items-center justify-center rounded-[13px] text-white shadow-[0_6px_14px_-8px_rgba(217,119,6,0.75)] ring-1 ring-white/25 ring-inset">
          <Coins className="size-[18px]" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 text-[14px] leading-tight font-semibold">{t('points.title')}</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
      </Link>
      <Link className="apple-press apple-grouped group flex items-center gap-3 p-3.5 hover:border-primary/20 hover:bg-secondary/40" to="/tasks">
        <span className="bg-grad-cool inline-flex size-10 shrink-0 items-center justify-center rounded-[13px] text-white shadow-[0_6px_14px_-8px_rgba(79,70,229,0.75)] ring-1 ring-white/25 ring-inset">
          <ListChecks className="size-[18px]" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 text-[14px] leading-tight font-semibold">{t('points.tasks')}</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
      </Link>
    </nav>
  </div>;
}

export function PointsPage() {
  const { request } = useAuth();
  const { t, i18n } = useTranslation();
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<Paginated<PointLedgerItem>>();
  const [error, setError] = React.useState<unknown>();
  const [retry, setRetry] = React.useState(0);
  React.useEffect(() => {
    const c = new AbortController();
    setData(undefined);
    setError(undefined);
    void request<Paginated<PointLedgerItem>>(`${API_PATHS.pointsHistory}?page=${page}&pageSize=20`, { signal: c.signal }).then(d => {
      if (!c.signal.aborted)
        setData(d);
    }).catch(e => {
      if (!c.signal.aborted)
        setError(e);
    });
    return () => c.abort();
  }, [request, page, retry]);
  return <div className="page-enter space-y-5">
    <PageHeader title={t('points.title')} />
    <PointsSummary />
    <p className="rounded-[16px] border border-border/70 bg-card/60 px-3.5 py-3 text-[13px] leading-relaxed text-muted-foreground">{t('points.help')}</p>
    <div>
      <h2 className="text-[20px] leading-tight font-semibold">{t('points.history')}</h2>
      <span aria-hidden="true" className="mt-1.5 block h-1 w-6 rounded-full bg-grad-brand" />
    </div>
    {error ? <>
      <p role="alert" className="rounded-[16px] bg-destructive/10 px-3.5 py-2.5 text-[13px] font-medium text-destructive">{t(errorMessageKey(error))}</p>
      <Button onClick={() => setRetry(retry + 1)}>{t('common.retry')}</Button>
    </> : !data ? <p className="text-[13px] text-muted-foreground">{t('common.loading')}</p> : <>
      {!data.items.length && <p className="apple-grouped px-4 py-8 text-center text-[13px] text-muted-foreground">{t('points.empty')}</p>}
      {data.items.length > 0 && <div className="apple-grouped divide-y divide-border overflow-hidden">
        {data.items.map(item => {
          const positive = item.delta > 0;
          const Icon = positive ? TrendingUp : TrendingDown;
          return <article className="flex items-start gap-3 p-4" key={item.id}>
            <span className={cn(
              'mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-[12px] ring-1 ring-inset',
              positive ? 'bg-success/12 text-success ring-success/15' : 'bg-destructive/10 text-destructive ring-destructive/15',
            )}>
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <strong className={cn('text-[16px] leading-none font-bold tabular-nums', positive ? 'text-success' : 'text-destructive')}>{item.delta > 0 ? '+' : ''}{item.delta} {item.currency}</strong>
                <time className="shrink-0 text-[12px] text-muted-foreground">{new Date(item.createdAt).toLocaleString(i18n.language)}</time>
              </div>
              <p className="mt-1.5 text-[13px] text-muted-foreground">{t(`points.names.${item.reason}`, { defaultValue: t(`points.${item.reason}`, { defaultValue: t('points.unknown') }) })}</p>
            </div>
          </article>;
        })}
      </div>}
      <div className="mt-3 flex items-center justify-between gap-2">
        <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('games.previous')}</Button>
        <span className="text-[13px] font-medium text-muted-foreground tabular-nums">{t('games.page', { page })}</span>
        <Button variant="outline" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>{t('games.next')}</Button>
      </div>
    </>}
  </div>;
}

const TASK_ICON: Record<string, { icon: typeof Target; tone: string }> = {
  newbie_bind_invite: { icon: UserPlus, tone: 'bg-grad-cool' },
  newbie_first_game: { icon: Gamepad2, tone: 'bg-grad-brand' },
  newbie_set_nickname: { icon: BadgeCheck, tone: 'bg-grad-warm' },
  daily_signin: { icon: CalendarCheck, tone: 'bg-grad-gold' },
  daily_play_3: { icon: Flame, tone: 'bg-grad-success' },
};

export function TasksPage() {
  const { request } = useAuth();
  const { t } = useTranslation();
  const { toast } = useToast();
  const [data, setData] = React.useState<TasksResponse>();
  const [points, setPoints] = React.useState<PointsMeResponse>();
  const [error, setError] = React.useState<unknown>();
  const [busy, setBusy] = React.useState(false);
  const lock = React.useRef(false);
  const [claimed, setClaimed] = React.useState(false);
  const load = React.useCallback(async () => {
    setError(undefined);
    try {
      const [tasks, p] = await Promise.all([request<TasksResponse>(API_PATHS.tasks), request<PointsMeResponse>(API_PATHS.pointsMe)]);
      setData(tasks);
      setPoints(p);
    }
    catch (e) {
      setError(e);
    }
  }, [request]);
  React.useEffect(() => {
    void load();
  }, [load]);
  async function claim(code: string) {
    if (lock.current)
      return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const r = await request<ClaimTaskResponse>(API_PATHS.taskClaim.replace(':code', encodeURIComponent(code)), { method: 'POST' });
      setPoints(r.points);
      setData(d => d && ({ ...d, items: d.items.map(x => x.code === code ? r.task : x) }));
      toast(t('points.reward', { ...r.granted }), 'success');
      setClaimed(true);
      await load();
    }
    catch (e) {
      setError(e);
    }
    finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return <div className="page-enter space-y-5">
    <PageHeader title={t('points.tasks')} />
    {points && <PointsBalance data={points} />}
    <Link className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary" to="/points">{t('points.title')}<ChevronRight className="size-3.5" aria-hidden="true" /></Link>
    {!!error && <p role="alert" className="rounded-[16px] bg-destructive/10 px-3.5 py-2.5 text-[13px] font-medium text-destructive">{t(errorMessageKey(error))}</p>}
    <Button variant="outline" disabled={busy} onClick={() => void load()}>{t('common.retry')}</Button>
    {!data ? <p className="text-[13px] text-muted-foreground">{t('common.loading')}</p> : <>
      <p className="text-[12px] text-muted-foreground tabular-nums">{data.periodKey} · {data.timezone}</p>
      {(['newbie', 'daily'] as const).map(kind => <section key={kind} className="space-y-3">
        <div>
          <h2 className="text-[20px] leading-tight font-semibold">{t(`points.${kind}`)}</h2>
          <span aria-hidden="true" className="mt-1.5 block h-1 w-6 rounded-full bg-grad-brand" />
        </div>
        {data.items.filter(x => x.kind === kind).map((task, index) => {
          const meta = TASK_ICON[task.code] ?? { icon: Target, tone: 'bg-grad-cool' };
          const Icon = meta.icon;
          const status = !task.enabled ? 'disabled' : task.claimed ? 'claimed' : task.claimable ? 'claimable' : 'pending';
          return <article
            key={task.code}
            className="apple-grouped stagger-item space-y-3 p-4"
            style={{ '--i': index } as React.CSSProperties}
          >
            <div className="flex items-start gap-3">
              <span className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-[14px] text-white shadow-[0_8px_18px_-8px_rgba(79,70,229,0.65)] ring-1 ring-white/25 ring-inset', meta.tone)}>
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-[15px] leading-snug font-semibold">{t(task.nameKey, { defaultValue: t(`points.names.${task.code}`) })}</h3>
                <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{t(task.descriptionKey, { defaultValue: t(`points.descriptions.${task.code}`) })}</p>
              </div>
              <Badge variant={status === 'claimable' ? 'default' : status === 'claimed' ? 'success' : status === 'disabled' ? 'outline' : 'secondary'} className="shrink-0">
                {t(status === 'claimable' ? 'points.ready' : status === 'claimed' ? 'points.claimed' : status === 'disabled' ? 'points.disabled' : 'points.pending')}
              </Badge>
            </div>
            <div className="flex items-center gap-2">
              <span className="bg-grad-soft inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-semibold text-accent-foreground tabular-nums">+{task.rewardHp} HP · +{task.rewardXp} XP</span>
            </div>
            <progress className="h-2 w-full accent-primary" aria-label={t(`points.names.${task.code}`)} max={task.target} value={task.progress} />
            <div className="flex items-center justify-between gap-3">
              <p className="text-[12.5px] text-muted-foreground tabular-nums">{task.progress}/{task.target} · {t(!task.enabled ? 'points.disabled' : task.claimed ? 'points.claimed' : task.claimable ? 'points.ready' : 'points.pending')}</p>
              {task.enabled && task.claimable && !task.claimed && <Button size="sm" disabled={busy} onClick={() => void claim(task.code)}>{t('points.claim')}</Button>}
            </div>
          </article>;
        })}
      </section>)}
    </>}
    {claimed && <AdsSlot slotType="rewarded_placeholder" />}
  </div>;
}

