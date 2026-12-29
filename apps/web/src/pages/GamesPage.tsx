import * as React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { API_PATHS, type GamesResponse, type GameRound, type GameCommitmentResponse, type PlayGameRequest, type PlayGameResponse, type GameVerificationResponse, type Paginated } from '@hash-play/shared-types';
import { NotFoundPage } from '@web/pages/NotFoundPage';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { Button } from '@web/components/ui/button';
import { CopyButton } from '@web/components/CopyButton';
import { isApiError } from '@web/lib/api';
import { errorMessageKey } from '@web/lib/errors';
import { isGameFlagOn, isGamePlayable } from '@web/lib/features';
import { buildChannelInviteLink, trackClientEvent } from '@web/lib/growth';
import { buildTelegramShareUrl } from '@web/lib/share';
import { openTelegramShare } from '@web/lib/telegram';
const options: Record<string, string[]> = { parity: ['even', 'odd'], 'high-low': ['low', 'high'], 'lucky-number': Array.from({ length: 10 }, (_, n) => String(n)), 'hash-color': ['red', 'blue', 'green', 'yellow'], 'lucky-wheel': Array.from({ length: 8 }, (_, n) => `s${n}`), 'hash-flip': ['heads', 'tails'] };
const panel = 'rounded-2xl border border-border bg-card p-4 space-y-3';
export function GameFrame({ children }: {
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  return <div className="space-y-4">
    <h1 className="text-xl font-bold">{t('games.title')}
    </h1>
    <p className="rounded-xl bg-accent p-3 text-sm">{t('games.free')}
    </p>
    <nav className="flex gap-4 text-primary">
      <Link to="/games">{t('games.title')}
      </Link>
      <Link to="/games/history">{t('games.history')}
      </Link>
    </nav>{children}
  </div>;
}
export function GamesPage() {
  const { request } = useAuth();
  const { t } = useTranslation();
  const flags = useFeatureFlags();
  const [data, setData] = React.useState<GamesResponse>();
  const [error, setError] = React.useState<unknown>();
  const load = React.useCallback(() => { setError(undefined); void request<GamesResponse>(API_PATHS.games).then(setData).catch(setError); }, [request]);
  React.useEffect(load, [load]);
  return <GameFrame>{flags.failed ? <section className={`${panel} text-sm`} role="status">
    <p>{t('games.flagsError')}
    </p>
    <Button variant="outline" size="sm" onClick={flags.reload}>{t('games.flagsRetry')}
    </Button>
  </section> : null}{error ? <>
    <p role="alert">{t(errorMessageKey(error))}
    </p>
    <Button onClick={load}>{t('common.retry')}
    </Button>
  </> : !data ? <p>{t('common.loading')}
  </p> : [...data.items].sort((a, b) => a.sortOrder - b.sortOrder).filter(game => isGameFlagOn(game.code, flags.flags)).map(game => {
    // 新游戏必须同时满足 feature flag 与模块 enabled；任一关闭都不可进入。
    const playable = isGamePlayable(game, flags.flags);
    return <article key={game.code} data-testid={`game-card-${game.code}`} className={`${panel} ${playable ? '' : 'opacity-50'}`}>
      <h2 className="font-bold">{t(`games.${game.code}.name`)}
      </h2>
      <p>{t(`games.${game.code}.rules`)}
      </p>
      <p className="text-sm text-muted-foreground">{playable && <span>{t('games.enabled')} · </span>}{t(`games.${game.code}.tag`)} · {t('games.version')} {game.rulesVersion}
      </p>{playable ? <Button asChild>
        <Link to={`/games/${game.code}`}>{t('games.start')}
        </Link>
      </Button> : <Button disabled>{t('games.disabled')}
      </Button>}
    </article>;
  })}
  </GameFrame>;
}
export function RoundCard({ round }: {
  round: GameRound;
}) {
  const { t } = useTranslation();
  const { invite, request } = useAuth();
  const share = () => {
    // 成绩卡带渠道后缀：分享链接 = 邀请码--dm（无邀请码数据时退回通用链接）
    const link = invite ? buildChannelInviteLink(invite, 'dm') : 'https://t.me/hashtoy_bot';
    trackClientEvent(request, 'share_click', { shareType: 'result', channel: 'dm', gameId: round.gameCode });
    openTelegramShare(buildTelegramShareUrl(link, t('games.shareText', { game: t(`games.${round.gameCode}.name`), roll: round.roll, result: t(round.hit ? 'games.hit' : 'games.miss'), version: round.rulesVersion })));
  };
  return <article className={panel}>
    <h2 className="font-bold">
      <Link to={`/games/rounds/${round.id}`}>{t(`games.${round.gameCode}.name`)} · {t(round.hit ? 'games.hit' : 'games.miss')}
      </Link>
    </h2>
    <div className="text-4xl font-bold tabular-nums">{t('games.roll')} {round.roll}
    </div>
    <dl className="space-y-2 text-sm">{(['option', 'nonce', 'serverSeedHash', 'serverSeed', 'clientSeed'] as const).map(key => <div key={key}>
      <dt className="text-muted-foreground">{t(`games.${({ serverSeedHash: 'hash', serverSeed: 'seed' } as Record<string, string>)[key] ?? key}`)}
      </dt>
      <dd className="break-all font-mono">{key === 'option' ? (options[round.gameCode]?.includes(round.option) && round.gameCode !== 'lucky-number' ? t(`games.options.${round.option}`) : round.option) : round[key]}
      </dd>
    </div>)}
    </dl>
    <p>{t('games.version')} {round.rulesVersion} · <time>{new Date(round.createdAt).toLocaleString()}
    </time>
    </p>
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="outline">
        <Link to={`/games/rounds/${round.id}`}>{t('games.verify')}
        </Link>
      </Button>
      <Button onClick={share}>{t('games.share')}
      </Button>
    </div>
  </article>;
}
export function GamePage() {
  const { code = '' } = useParams();
  return Object.hasOwn(options, code) ? <GameSession key={code} code={code} /> : <NotFoundPage />;
}
function GameSession({ code }: {
  code: string;
}) {
  const { request } = useAuth();
  const { t } = useTranslation();
  const flags = useFeatureFlags();
  // 三款新游戏：flag 关闭时直接不进入挑战流程，也不请求承诺/挑战接口。
  const locked = !isGameFlagOn(code, flags.flags);
  const [commitment, setCommitment] = React.useState<GameCommitmentResponse>();
  const [option, setOption] = React.useState('');
  const [round, setRound] = React.useState<GameRound>();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>();
  // Keep the entire request after an ambiguous failure: changing only the key can consume another round.
  const pending = React.useRef<PlayGameRequest | null>(null);
  const lock = React.useRef(false);
  const load = React.useCallback(async () => {
    setCommitment(undefined); setError(undefined); try {
      setCommitment(await request<GameCommitmentResponse>(API_PATHS.gamesCommitment));
    }
      catch (e) {
        setError(e);
      }
  }, [request]);
  React.useEffect(() => { if (!locked) void load(); }, [load, locked]);
  async function play() {
    if (lock.current || !commitment || !option)
      return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    // A synchronous lock also prevents two clicks before React renders the disabled button.
    pending.current ??= { option, idempotencyKey: crypto.randomUUID(), commitmentHash: commitment.serverSeedHash };
    try {
      const result = await request<PlayGameResponse>(API_PATHS.gamesPlay.replace(':code', encodeURIComponent(code)), { method: 'POST', body: pending.current });
      setRound(result.round);
      pending.current = null;
      setCommitment(undefined);
    }
    catch (e) {
      setError(e);
      if (isApiError(e) && e.status >= 400 && e.status < 500) {
        pending.current = null;
        if (['COMMITMENT_MISMATCH', 'COMMITMENT_REQUIRED'].includes(e.code))
          setCommitment(undefined);
      }
    }
    finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (locked)
    return <GameFrame>
      <section className={panel} role="status">
        <h2 className="text-lg font-bold">{flags.loading ? t('common.loading') : t('games.unavailable')}
        </h2>{flags.loading ? null : <>
          <p>{t(`games.${code}.name`)} · {t('games.lockedHint')}
          </p>{flags.failed ? <Button variant="outline" size="sm" onClick={flags.reload}>{t('games.flagsRetry')}
          </Button> : null}
        </>}<Button asChild variant="outline">
          <Link to="/games">{t('common.back')}
          </Link>
        </Button>
      </section>
    </GameFrame>;
  return <GameFrame>
    <h2 className="text-lg font-bold">{t(`games.${code}.name`)}
    </h2>{error ? <p role="alert">{t(errorMessageKey(error))}
    </p> : null}{round ? <>
      <RoundCard round={round} />
      <Link className="block text-primary" to="/tasks">{t('points.go')}</Link>
      <Button onClick={() => { setRound(undefined); setOption(''); void load(); }}>{t('games.again')}
      </Button>
    </> : <>
      <section className={panel}>
        <h3>{t('games.commitment')}
        </h3>{commitment ? <>
          <p className="font-mono">{commitment.serverSeedHash.slice(0, 16)}…</p>
          <CopyButton value={commitment.serverSeedHash}>{t('games.copy')}
          </CopyButton>
        </> : <Button disabled={busy} onClick={() => void load()}>{t(error ? 'common.retry' : 'common.loading')}
        </Button>}<p className="text-sm text-muted-foreground">{t('games.commitmentHelp')}
        </p>
      </section>
      <p>{t(`games.${code}.rules`)}
      </p>
      <div className="grid grid-cols-2 gap-2">{options[code]?.map(value => <Button key={value} variant={value === option ? 'default' : 'outline'} aria-pressed={value === option} disabled={busy || !commitment || !!pending.current} onClick={() => setOption(value)}>{code === 'lucky-number' ? value : t(`games.options.${value}`)}
      </Button>)}
      </div>{pending.current && <p>{t('games.pending')}
      </p>}<Button className="w-full" disabled={busy || !commitment || !option || !options[code]} onClick={() => void play()}>{t(busy ? 'common.loading' : pending.current ? 'common.retry' : 'games.start')}
      </Button>
    </>}
  </GameFrame>;
}
export function GameVerifyPage() {
  const { id = '' } = useParams();
  const { request } = useAuth();
  const { t } = useTranslation();
  const [data, setData] = React.useState<GameVerificationResponse>();
  const [error, setError] = React.useState<unknown>();
  const load = React.useCallback(() => { setError(undefined); setData(undefined); void request<GameVerificationResponse>(API_PATHS.gamesVerify.replace(':id', encodeURIComponent(id))).then(setData).catch(setError); }, [id, request]);
  React.useEffect(load, [load]);
  return <GameFrame>{error ? <>
    <p role="alert">{t(errorMessageKey(error))}
    </p>
    <Button onClick={load}>{t('common.retry')}
    </Button>
  </> : !data ? <p>{t('common.loading')}
  </p> : <>
    <section className={panel} role="status">
      <h2>{t(data.valid ? 'games.valid' : 'games.invalid')}
      </h2>{(['hashMatches', 'rollMatches', 'resultMatches'] as const).map((key, i) => <p key={key}>{t(`games.${['hashCheck', 'rollCheck', 'resultCheck'][i]}`)} {data[key] ? '✓' : '✗'}
      </p>)}
    </section>
    <RoundCard round={data.round} />
  </>}
  </GameFrame>;
}
export function GameHistoryPage() {
  const { request } = useAuth();
  const { t } = useTranslation();
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<Paginated<GameRound>>();
  const [error, setError] = React.useState<unknown>();
  const load = React.useCallback(() => {
    setData(undefined); setError(undefined); const controller = new AbortController(); void request<Paginated<GameRound>>(`${API_PATHS.gamesHistory}?page=${page}&pageSize=10`, { signal: controller.signal }).then(setData).catch(e => {
      if (e.name !== 'AbortError')
        setError(e);
    }); return () => controller.abort();
  }, [request, page]);
  React.useEffect(load, [load]);
  return <GameFrame>
    <h2>{t('games.history')}
    </h2>{error ? <>
      <p role="alert">{t(errorMessageKey(error))}
      </p>
      <Button onClick={() => load()}>{t('common.retry')}
      </Button>
    </> : !data ? <p>{t('common.loading')}
    </p> : <>{data.items.length ? data.items.map(round => <RoundCard key={round.id} round={round} />) : <p>{t('games.empty')}
    </p>}<div className="flex items-center justify-between gap-2">
        <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('games.previous')}
        </Button>
        <span>{t('games.page', { page })}
        </span>
        <Button disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>{t('games.next')}
        </Button>
      </div>
    </>}
  </GameFrame>;
}
