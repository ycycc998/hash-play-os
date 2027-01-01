import * as React from 'react';
import { API_PATHS, type AdminGameModule, type AdminGameRound, type GameModule, type Paginated } from '@hash-play/shared-types';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { Button } from '@admin/components/ui/button';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { gameMessages } from '@admin/lib/game-i18n';
import { canWrite } from '@admin/lib/utils';
import { errorText } from '@admin/lib/errors';
export function GamesPage() {
  const { request, admin } = useAdminAuth();
  const [language, setLanguage] = React.useState<'zh' | 'en'>('zh');
  const t = (key: keyof typeof gameMessages.zh) => gameMessages[language][key];
  const [items, setItems] = React.useState<AdminGameModule[]>();
  const [rounds, setRounds] = React.useState<Paginated<AdminGameRound>>();
  const [page, setPage] = React.useState(1);
  const [target, setTarget] = React.useState<AdminGameModule>();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const load = React.useCallback(() => {
    setError(''); void request<{
      items: AdminGameModule[];
    }>(API_PATHS.adminGames).then(r => setItems(r.items)).catch(e => setError(errorText(e)));
  }, [request]);
  React.useEffect(load, [load]);
  React.useEffect(() => {
    const controller = new AbortController(); setRounds(undefined); void request<Paginated<AdminGameRound>>(`${API_PATHS.adminGameRounds}?page=${page}&pageSize=20`, { signal: controller.signal }).then(setRounds).catch(e => {
      if (e.name !== 'AbortError')
        setError(errorText(e));
    }); return () => controller.abort();
  }, [request, page]);
  async function toggle() {
    if (!target || busy || !canWrite(admin?.role))
      return;
    setBusy(true);
    setError('');
    try {
      const { game } = await request<{
        game: GameModule;
      }>(API_PATHS.adminGame.replace(':code', target.code), { method: 'PATCH', body: { enabled: !target.enabled } });
      setItems(prev => prev?.map(item => item.code === game.code ? { ...item, ...game, code: item.code } : item));
      setTarget(undefined);
    }
    catch (e) {
      setError(errorText(e));
    }
    finally {
      setBusy(false);
    }
  }
  return <div className="space-y-5">
    <div className="flex justify-between gap-3">
      <h1 className="text-2xl font-bold">{t('title')}
      </h1>
      <select aria-label="Language" value={language} onChange={e => setLanguage(e.target.value as 'zh' | 'en')} className="bg-card">
        <option value="zh">中文</option>
        <option value="en">English</option>
      </select>
    </div>
    <p>{t('subtitle')}
    </p>{error && <p role="alert">{error}
    </p>}<Button variant="outline" onClick={load}>{t('refresh')}
    </Button>{!items ? <p>{t('loading')}
    </p> : items.map(game => <section key={game.code} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
      <div>
        <h2 className="font-bold">{(language === 'zh' ? game.name : t(game.code))}
        </h2>
        <p>{t(game.enabled ? 'enabled' : 'disabled')} · {t('rounds')} {game.rounds} · {t('hits')} {game.hits} · {t('version')} {game.rulesVersion}
        </p>
      </div>{canWrite(admin?.role) && <Button onClick={() => { setError(''); setTarget(game); }}>{t(game.enabled ? 'disable' : 'enable')} {language === 'zh' ? game.name : t(game.code)}
      </Button>}
    </section>)}<h2 className="text-lg font-bold">{t('history')}
    </h2>{!rounds ? <p>{t('loading')}
    </p> : <>{!rounds.items.length && <p>{t('empty')}
    </p>}<div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>{(['time', 'user', 'module', 'option', 'roll', 'result', 'version'] as const).map(label => <th key={label} className="whitespace-nowrap p-3">{t(label)}
            </th>)}
            </tr>
          </thead>
          <tbody>{rounds.items.map(round => <tr key={round.id}>
            <td className="p-3 whitespace-nowrap">{new Date(round.createdAt).toLocaleString()}
            </td>
            <td className="p-3">{round.userId.slice(0, 8)}…</td>
            <td className="p-3">{language === 'zh' ? items?.find(g => g.code === round.gameCode)?.name ?? round.gameCode : t(round.gameCode)}
            </td>
            <td className="p-3">{round.option}
            </td>
            <td className="p-3">{round.roll}
            </td>
            <td className="p-3">{t(round.hit ? 'hit' : 'miss')}
            </td>
            <td className="p-3">{round.rulesVersion}
            </td>
          </tr>)}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-3">
        <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('previous')}
        </Button>
        <span>{page}
        </span>
        <Button disabled={page * rounds.pageSize >= rounds.total} onClick={() => setPage(page + 1)}>{t('next')}
        </Button>
      </div>
    </>}<ConfirmDialog open={!!target} onOpenChange={open => {
      if (!open)
        setTarget(undefined);
    }} title={t('confirmTitle')} description={`${t(target?.enabled ? 'disable' : 'enable')} ${target ? (language === 'zh' ? target.name : t(target.code)) : ''}？${t('confirmHelp')}`} confirmLabel={t('confirm')} cancelLabel={t('cancel')} loading={busy} error={error} onConfirm={() => void toggle()} />
  </div>;
}
