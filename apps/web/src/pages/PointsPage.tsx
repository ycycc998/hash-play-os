import * as React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { API_PATHS, LEVEL_THRESHOLDS, type PointsMeResponse, type Paginated, type PointLedgerItem, type TasksResponse, type ClaimTaskResponse } from '@hash-play/shared-types';
import { useAuth } from '@web/contexts/AuthContext';
import { PageHeader } from '@web/components/PageHeader';
import { Button } from '@web/components/ui/button';
import { useToast } from '@web/components/ui/toast';
import { errorMessageKey } from '@web/lib/errors';
import { POINTS_CHANGED_EVENT } from '@web/lib/points';
const panel = 'apple-grouped p-4';

export function PointsBalance({ data }: { data: PointsMeResponse }) {
  const { t } = useTranslation();
  const floor = LEVEL_THRESHOLDS.find(x => x.level === data.level)?.minXp ?? 0;
  return <section className="apple-grouped space-y-4 p-5">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-[13px] font-medium text-muted-foreground">{t('points.level')}</h2>
      <span className="rounded-full bg-accent px-2.5 py-1 text-[12px] font-semibold text-accent-foreground">L{data.level}</span>
    </div>
    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1.5">
      <span className="text-[32px] leading-none font-semibold tabular-nums">{data.hp} HP</span>
      <span className="text-[32px] leading-none font-semibold text-muted-foreground tabular-nums">{data.xp} XP</span>
    </div>
    <p className="text-[13px] text-muted-foreground">{t('points.today')} {data.todayEarned.hp} HP · {data.todayEarned.xp} XP</p>
    <progress className="h-2 w-full accent-primary" aria-label={t('points.level')} max={100} value={data.progressPercent} />
    <p className="text-[13px] text-muted-foreground">{data.nextLevelXp === null ? t('points.max') : `${floor} → ${data.nextLevelXp} XP · ${data.progressPercent}%`}</p>
    {data.nextLevelXp !== null && <p className="text-[12px] text-muted-foreground">{t('points.next')} {data.nextLevelXp}</p>}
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
    <nav className="grid grid-cols-2 gap-2.5">
      <Link className="apple-press apple-grouped flex items-center justify-between px-4 py-3.5 text-[15px] font-semibold text-foreground hover:bg-secondary/40" to="/points">{t('points.title')}</Link>
      <Link className="apple-press apple-grouped flex items-center justify-between px-4 py-3.5 text-[15px] font-semibold text-foreground hover:bg-secondary/40" to="/tasks">{t('points.tasks')}</Link>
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
  return <div className="animate-fade-in space-y-5">
    <PageHeader title={t('points.title')} />
    <PointsSummary />
    <p className="text-[13px] leading-relaxed text-muted-foreground">{t('points.help')}</p>
    <h2 className="text-[20px] leading-tight font-semibold">{t('points.history')}</h2>
    {error ? <>
      <p role="alert" className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive">{t(errorMessageKey(error))}</p>
      <Button onClick={() => setRetry(retry + 1)}>{t('common.retry')}</Button>
    </> : !data ? <p className="text-[13px] text-muted-foreground">{t('common.loading')}</p> : <>
      {!data.items.length && <p className="apple-grouped px-4 py-8 text-center text-[13px] text-muted-foreground">{t('points.empty')}</p>}
      {data.items.length > 0 && <div className="apple-grouped divide-y divide-border overflow-hidden">
        {data.items.map(item => <article className="p-4" key={item.id}>
          <div className="flex items-baseline justify-between gap-3">
            <strong className="text-[17px] font-semibold tabular-nums">{item.delta > 0 ? '+' : ''}{item.delta} {item.currency}</strong>
            <time className="text-[12px] text-muted-foreground">{new Date(item.createdAt).toLocaleString(i18n.language)}</time>
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">{t(`points.names.${item.reason}`, { defaultValue: t(`points.${item.reason}`, { defaultValue: t('points.unknown') }) })}</p>
        </article>)}
      </div>}
      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('games.previous')}</Button>
        <span className="text-[13px] text-muted-foreground">{t('games.page', { page })}</span>
        <Button variant="outline" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>{t('games.next')}</Button>
      </div>
    </>}
  </div>;
}

export function TasksPage() {
  const { request } = useAuth();
  const { t } = useTranslation();
  const { toast } = useToast();
  const [data, setData] = React.useState<TasksResponse>();
  const [points, setPoints] = React.useState<PointsMeResponse>();
  const [error, setError] = React.useState<unknown>();
  const [busy, setBusy] = React.useState(false);
  const lock = React.useRef(false);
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
  return <div className="animate-fade-in space-y-5">
    <PageHeader title={t('points.tasks')} />
    {points && <PointsBalance data={points} />}
    <Link className="inline-flex text-[13px] font-medium text-primary" to="/points">{t('points.title')}</Link>
    {!!error && <p role="alert" className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive">{t(errorMessageKey(error))}</p>}
    <Button variant="outline" disabled={busy} onClick={() => void load()}>{t('common.retry')}</Button>
    {!data ? <p className="text-[13px] text-muted-foreground">{t('common.loading')}</p> : <>
      <p className="text-[12px] text-muted-foreground">{data.periodKey} · {data.timezone}</p>
      {(['newbie', 'daily'] as const).map(kind => <section key={kind} className="space-y-3">
        <h2 className="text-[20px] leading-tight font-semibold">{t(`points.${kind}`)}</h2>
        {data.items.filter(x => x.kind === kind).map(task => <article key={task.code} className={`${panel} space-y-2.5`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold">{t(task.nameKey, { defaultValue: t(`points.names.${task.code}`) })}</h3>
              <p className="mt-0.5 text-[13px] text-muted-foreground">{t(task.descriptionKey, { defaultValue: t(`points.descriptions.${task.code}`) })}</p>
            </div>
            <span className="shrink-0 text-[13px] font-medium text-primary">+{task.rewardHp} HP · +{task.rewardXp} XP</span>
          </div>
          <progress className="h-2 w-full accent-primary" aria-label={t(`points.names.${task.code}`)} max={task.target} value={task.progress} />
          <div className="flex items-center justify-between gap-3">
            <p className="text-[12.5px] text-muted-foreground">{task.progress}/{task.target} · {t(!task.enabled ? 'points.disabled' : task.claimed ? 'points.claimed' : task.claimable ? 'points.ready' : 'points.pending')}</p>
            {task.enabled && task.claimable && !task.claimed && <Button size="sm" disabled={busy} onClick={() => void claim(task.code)}>{t('points.claim')}</Button>}
          </div>
        </article>)}
      </section>)}
    </>}
  </div>;
}
