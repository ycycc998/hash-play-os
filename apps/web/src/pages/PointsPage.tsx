import * as React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { API_PATHS, LEVEL_THRESHOLDS, type PointsMeResponse, type Paginated, type PointLedgerItem, type TasksResponse, type ClaimTaskResponse } from '@hash-play/shared-types';
import { useAuth } from '@web/contexts/AuthContext';
import { Button } from '@web/components/ui/button';
import { useToast } from '@web/components/ui/toast';
import { errorMessageKey } from '@web/lib/errors';
import { POINTS_CHANGED_EVENT } from '@web/lib/points';
const panel = 'rounded-2xl border border-border bg-card p-4 space-y-3';
export function PointsBalance({ data }: {
  data: PointsMeResponse;
}) {
  const { t } = useTranslation();
  const floor = LEVEL_THRESHOLDS.find(x => x.level === data.level)?.minXp ?? 0;
  return <section className={panel}>
    <h2>{t('points.level')} L{data.level}</h2>
    <div className="flex flex-wrap gap-6 text-2xl font-bold">
      <span>{data.hp} HP</span>
      <span>{data.xp} XP</span>
    </div>
    <p>{t('points.today')} {data.todayEarned.hp} HP · {data.todayEarned.xp} XP</p>
    <progress className="h-2 w-full accent-primary" aria-label={t('points.level')} max={100} value={data.progressPercent} />
    <p className="text-sm text-muted-foreground">{data.nextLevelXp === null ? t('points.max') : `${floor} → ${data.nextLevelXp} XP · ${data.progressPercent}%`}</p>
    {data.nextLevelXp !== null && <p>{t('points.next')} {data.nextLevelXp}</p>}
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
  return <div className="mb-4 space-y-3">{data && <PointsBalance data={data} />}{error ? <p role="alert">{t(errorMessageKey(error))}</p> : !data && <p>{t('common.loading')}</p>}<nav className="grid grid-cols-2 gap-3 text-primary">
    <Link className="rounded-2xl border border-border bg-card p-4 font-semibold" to="/points">{t('points.title')}</Link>
    <Link className="rounded-2xl border border-border bg-card p-4 font-semibold" to="/tasks">{t('points.tasks')}</Link>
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
  return <div className="space-y-4">
    <h1 className="text-xl font-bold">{t('points.title')}</h1>
    <PointsSummary />
    <p className="text-sm text-muted-foreground">{t('points.help')}</p>
    <h2>{t('points.history')}</h2>{error ? <>
      <p role="alert">{t(errorMessageKey(error))}</p>
      <Button onClick={() => setRetry(retry + 1)}>{t('common.retry')}</Button>
    </> : !data ? <p>{t('common.loading')}</p> : <>{!data.items.length && <p>{t('points.empty')}</p>}{data.items.map(item => <article className={panel} key={item.id}>
      <strong>{item.delta > 0 ? '+' : ''}{item.delta} {item.currency}</strong>
      <p>{t(`points.names.${item.reason}`, { defaultValue: t(`points.${item.reason}`, { defaultValue: t('points.unknown') }) })}</p>
      <time>{new Date(item.createdAt).toLocaleString(i18n.language)}</time>
    </article>)}<div className="flex items-center justify-between">
        <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('games.previous')}</Button>
        <span>{t('games.page', { page })}</span>
        <Button disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>{t('games.next')}</Button>
      </div>
    </>}</div>;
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
  return <div className="space-y-4">
    <h1 className="text-xl font-bold">{t('points.tasks')}</h1>{points && <PointsBalance data={points} />}<Link className="text-primary" to="/points">{t('points.title')}</Link>{!!error && <p role="alert">{t(errorMessageKey(error))}</p>}<Button variant="outline" disabled={busy} onClick={() => void load()}>{t('common.retry')}</Button>{!data ? <p>{t('common.loading')}</p> : <>
      <p className="text-sm text-muted-foreground">{data.periodKey} · {data.timezone}</p>{(['newbie', 'daily'] as const).map(kind => <section key={kind} className="space-y-3">
        <h2 className="font-bold">{t(`points.${kind}`)}</h2>{data.items.filter(x => x.kind === kind).map(task => <article key={task.code} className={panel}>
          <h3 className="font-semibold">{t(task.nameKey, { defaultValue: t(`points.names.${task.code}`) })}</h3>
          <p>{t(task.descriptionKey, { defaultValue: t(`points.descriptions.${task.code}`) })}</p>
          <p>+{task.rewardHp} HP · +{task.rewardXp} XP</p>
          <progress className="w-full accent-primary" aria-label={t(`points.names.${task.code}`)} max={task.target} value={task.progress} />
          <p>{task.progress}/{task.target} · {t(!task.enabled ? 'points.disabled' : task.claimed ? 'points.claimed' : task.claimable ? 'points.ready' : 'points.pending')}</p>{task.enabled && task.claimable && !task.claimed && <Button disabled={busy} onClick={() => void claim(task.code)}>{t('points.claim')}</Button>}</article>)}</section>)}</>}</div>;
}
