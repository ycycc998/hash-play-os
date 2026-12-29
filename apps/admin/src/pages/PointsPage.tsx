import * as React from 'react';
import { API_PATHS, type AdminPointsOverviewResponse, type AdminPointLedgerItem, type Paginated, type AdminTasksResponse, type AdminTaskDefinition, type AdminAdjustPointsRequest } from '@hash-play/shared-types';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { Button } from '@admin/components/ui/button';
import { Input } from '@admin/components/ui/input';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { canWrite } from '@admin/lib/utils';
import { errorText } from '@admin/lib/errors';
const panel = 'rounded-xl border border-border bg-card p-4 space-y-3';
import { pointMessages } from '@admin/lib/points-i18n';
export { pointMessages } from '@admin/lib/points-i18n';
function useMessages() {
  const [language, setLanguage] = React.useState<'zh' | 'en'>('zh');
  return {
    t: (key: keyof typeof pointMessages.zh) => pointMessages[language][key], taskName: (task: AdminTaskDefinition) => pointMessages[language][task.code as keyof typeof pointMessages.zh] ?? task.name, selector: <select aria-label="Language" className="bg-card" value={language} onChange={e => setLanguage(e.target.value as 'zh' | 'en')}>
      <option value="zh">中文</option>
      <option value="en">English</option>
    </select>
  };
}
export function PointsPage() {
  const { request, admin } = useAdminAuth();
  const { t, selector } = useMessages();
  const [overview, setOverview] = React.useState<AdminPointsOverviewResponse>();
  const [ledger, setLedger] = React.useState<Paginated<AdminPointLedgerItem>>();
  const [page, setPage] = React.useState(1);
  const [currency, setCurrency] = React.useState('');
  const [userId, setUserId] = React.useState('');
  const [filter, setFilter] = React.useState({ userId: '', currency: '' });
  const [revision, setRevision] = React.useState(0);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const lock = React.useRef(false);
  const [form, setForm] = React.useState({ userId: '', currency: 'HP' as 'HP' | 'XP', delta: '', reason: '' });
  const [pending, setPending] = React.useState<AdminAdjustPointsRequest>();
  React.useEffect(() => {
    const c = new AbortController();
    setLedger(undefined);
    setError('');
    void Promise.all([request<AdminPointsOverviewResponse>(API_PATHS.adminPointsOverview, { signal: c.signal }), request<Paginated<AdminPointLedgerItem>>(`${API_PATHS.adminPointsLedger}?${new URLSearchParams({ page: String(page), pageSize: '20', ...(filter.userId ? { userId: filter.userId } : {}), ...(filter.currency ? { currency: filter.currency } : {}) })}`, { signal: c.signal })]).then(([o, l]) => {
      if (!c.signal.aborted) {
        setOverview(o);
        setLedger(l);
      }
    }).catch(e => {
      if (!c.signal.aborted)
        setError(errorText(e));
    });
    return () => c.abort();
  }, [request, page, filter, revision]);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const delta = Number(form.delta);
    if (!form.userId.trim() || !form.reason.trim() || !/^[-+]?\d+$/.test(form.delta) || !Number.isSafeInteger(delta) || !delta) {
      setError(t('invalid'));
      return;
    } if (form.currency === 'XP' && delta < 0) {
      setError(t('xp'));
      return;
    } setPending({ userId: form.userId.trim(), currency: form.currency, delta, reason: form.reason.trim(), idempotencyKey: crypto.randomUUID() });
  }
  async function adjust() {
    if (!pending || lock.current || !canWrite(admin?.role))
      return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await request(API_PATHS.adminPointsAdjust, { method: 'POST', body: pending });
      setPending(undefined);
      setNotice(t('done'));
      setForm({ ...form, delta: '', reason: '' });
      setRevision(x => x + 1);
    }
    catch (e) {
      setError(errorText(e));
    }
    finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return <div className="space-y-5">
    <header className="flex justify-between">
      <h1 className="text-2xl font-bold">{t('title')}</h1>{selector}</header>
    <p>{t('help')}</p>{error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}<Button onClick={() => setRevision(x => x + 1)}>{t('refresh')}</Button>{overview ? <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{(['accountCount', 'totalHpGranted', 'totalXpGranted', 'totalHpBalance', 'totalXp', 'todayHpGranted', 'todayXpGranted'] as const).map(k => <div key={k} className={panel}>
      <p>{t(k)}</p>
      <strong className="text-2xl">{overview[k]}</strong>
    </div>)}</div> : <p>{t('loading')}</p>}
    <h2>{t('ledger')}</h2>
    <form className="flex flex-wrap gap-3" onSubmit={e => {
      e.preventDefault();
      setPage(1);
      setFilter({ userId: userId.trim(), currency });
    }}>
      <Input aria-label={t('user')} value={userId} onChange={e => setUserId(e.target.value)} placeholder={t('user')} className="max-w-sm" />
      <select className="bg-card" aria-label={t('currency')} value={currency} onChange={e => setCurrency(e.target.value)}>
        <option value="">HP / XP</option>
        <option>HP</option>
        <option>XP</option>
      </select>
      <Button>{t('filter')}</Button>
    </form>
    {!ledger ? <p>{t('loading')}</p> : <>{!ledger.items.length && <p>{t('empty')}</p>}<div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr>{[t('user'), t('currency'), t('delta'), t('reason'), t('time')].map(x => <th key={x} className="p-3">{x}</th>)}</tr>
        </thead>
        <tbody>{ledger.items.map(x => <tr key={x.id}>
          <td className="p-3 break-all">{x.userId}</td>
          <td>{x.currency}</td>
          <td>{x.delta > 0 ? '+' : ''}{x.delta}</td>
          <td className="break-all">{x.reason}</td>
          <td>{new Date(x.createdAt).toLocaleString()}</td>
        </tr>)}</tbody>
      </table>
    </div>
      <div className="flex gap-3">
        <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('previous')}</Button>
        <span>{page}</span>
        <Button disabled={page * ledger.pageSize >= ledger.total} onClick={() => setPage(page + 1)}>{t('next')}</Button>
      </div>
    </>}
    {canWrite(admin?.role) && <form className={panel} onSubmit={submit}>
      <h2>{t('adjust')}</h2>{(['userId', 'delta', 'reason'] as const).map(k => <label key={k} className="block">{t(k === 'userId' ? 'user' : k)}<Input maxLength={k === 'reason' ? 200 : undefined} aria-label={`adjust-${k}`} value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })} />
      </label>)}<label>{t('currency')}<select aria-label="adjust-currency" className="ml-3 bg-card" value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value as 'HP' | 'XP' })}>
        <option>HP</option>
        <option>XP</option>
      </select>
      </label>
      <Button className="block" disabled={busy}>{t('adjust')}</Button>
    </form>}
    <ConfirmDialog open={!!pending} onOpenChange={o => {
      if (!o)
        setPending(undefined);
    }} title={t('adjust')} description={pending ? `${pending.userId} · ${pending.delta > 0 ? '+' : ''}${pending.delta} ${pending.currency} · ${pending.reason}` : ''} confirmLabel={t('confirm')} cancelLabel={t('cancel')} loading={busy} error={error} onConfirm={() => void adjust()} />
  </div>;
}
export function TasksPage() {
  const { request, admin } = useAdminAuth();
  const { t, selector, taskName } = useMessages();
  const [items, setItems] = React.useState<AdminTaskDefinition[]>();
  const [target, setTarget] = React.useState<AdminTaskDefinition>();
  const [busy, setBusy] = React.useState(false);
  const lock = React.useRef(false);
  const [error, setError] = React.useState('');
  const load = React.useCallback(() => {
    setError('');
    void request<AdminTasksResponse>(API_PATHS.adminTasks).then(r => setItems(r.items)).catch(e => setError(errorText(e)));
  }, [request]);
  React.useEffect(load, [load]);
  async function toggle() {
    if (!target || lock.current || !canWrite(admin?.role))
      return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await request(API_PATHS.adminTask.replace(':code', encodeURIComponent(target.code)), { method: 'PATCH', body: { enabled: !target.enabled } });
      setTarget(undefined);
      load();
    }
    catch (e) {
      setError(errorText(e));
    }
    finally {
      lock.current = false;
      setBusy(false);
    }
  } return <div className="space-y-4">
    <header className="flex justify-between">
      <h1 className="text-2xl font-bold">{t('tasks')}</h1>{selector}</header>{error && <p role="alert">{error}</p>}<Button onClick={load}>{t('refresh')}</Button>{!items ? <p>{t('loading')}</p> : !items.length ? <p>{t('empty')}</p> : items.map(x => <section key={x.code} className={panel}>
        <h2>{taskName(x)}</h2>
        <p>{x.code} · +{x.rewardHp} HP · +{x.rewardXp} XP</p>
        <p>{t('claims')} {x.claimCount} · {t('today')} {x.todayClaimCount}</p>
        <p>{t(x.enabled ? 'enable' : 'disable')}</p>{canWrite(admin?.role) && <Button disabled={busy} onClick={() => {
          setError('');
          setTarget(x);
        }}>{t(x.enabled ? 'disable' : 'enable')} {x.name}</Button>}</section>)}<ConfirmDialog open={!!target} onOpenChange={o => {
          if (!o)
            setTarget(undefined);
        }} title={t('tasks')} description={target ? `${t(target.enabled ? 'disable' : 'enable')} ${taskName(target)}` : ''} confirmLabel={t('confirm')} cancelLabel={t('cancel')} loading={busy} error={error} onConfirm={() => void toggle()} />
  </div>;
}
