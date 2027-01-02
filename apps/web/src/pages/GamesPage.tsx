import * as React from 'react';
import { Link, NavLink, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  ChevronRight,
  Gift,
  Hash,
  Lock,
  Map,
  Swords,
  Users,
} from 'lucide-react';
import { API_PATHS, type GamesResponse, type GameRound, type GameCommitmentResponse, type PlayGameRequest, type PlayGameResponse, type GameVerificationResponse, type RacingTraceResponse, type Paginated, type GameModule, type ThirdPartyLaunchResponse, THIRD_PARTY_FLAG } from '@hash-play/shared-types';
import { NotFoundPage } from '@web/pages/NotFoundPage';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { AdsSlot } from '@web/components/AdsSlot';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { CopyButton } from '@web/components/CopyButton';
import { FeaturedTodayCard } from '@web/components/FeaturedTodayCard';
import { ThirdPartyGameCard } from '@web/components/ThirdPartyGameCard';
import { ThirdPartyFrame, type ThirdPartySession } from '@web/components/ThirdPartyFrame';
import { isApiError } from '@web/lib/api';
import { errorMessageKey } from '@web/lib/errors';
import { gameMeta } from '@web/lib/gameMeta';
import { isGameFlagOn, isGamePlayable } from '@web/lib/features';
import { buildChannelInviteLink, trackClientEvent } from '@web/lib/growth';
import { notifyPointsChanged } from '@web/lib/points';
import { buildThirdPartyFrameUrl, isThirdPartyGame, thirdPartyTitle } from '@web/lib/thirdParty';
import { buildTelegramShareUrl } from '@web/lib/share';
import { openTelegramShare } from '@web/lib/telegram';
import { cn } from '@web/lib/utils';
const options: Record<string, string[]> = { parity: ['even', 'odd'], 'high-low': ['low', 'high'], 'lucky-number': Array.from({ length: 10 }, (_, n) => String(n)), 'hash-color': ['red', 'blue', 'green', 'yellow'], 'lucky-wheel': Array.from({ length: 8 }, (_, n) => `s${n}`), 'hash-flip': ['heads', 'tails'], 'hash-racing': ['track_1', 'track_2', 'track_3', 'track_4', 'track_5'] };
const panel = 'apple-grouped p-4 space-y-3';

const V10_ENTRIES = [
  { flag: 'v10.games.duel', to: '/duel', titleKey: 'duel.title', descKey: 'duel.subtitle', testId: 'entry-duel', icon: Swords, tone: 'bg-grad-warm', badge: 'hot' as const },
  { flag: 'v10.team_challenge', to: '/team', titleKey: 'team.title', descKey: 'team.subtitle', testId: 'entry-team', icon: Users, tone: 'bg-grad-cool', badge: 'new' as const },
  { flag: 'v10.hash_stages', to: '/stages', titleKey: 'stages.title', descKey: 'stages.subtitle', testId: 'entry-stages', icon: Map, tone: 'bg-grad-brand', badge: 'new' as const },
  { flag: 'v10.explore_chest', to: '/chest', titleKey: 'chests.title', descKey: 'chests.subtitle', testId: 'entry-chest', icon: Gift, tone: 'bg-grad-gold', badge: 'hot' as const },
] as const;

export function GameFrame({ children }: {
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const isHistory = pathname.startsWith('/games/history');
  const tabClass = ({ isActive }: { isActive: boolean }) => cn(
    'relative z-10 rounded-full px-4 py-2 text-center text-[13px] font-semibold transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
    isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
  );
  return <div className="page-enter min-w-0 space-y-5">
    <div>
      <h1 className="text-[30px] leading-[1.12] font-bold">{t('games.title')}
      </h1>
      <span aria-hidden="true" className="mt-2 block h-1 w-8 rounded-full bg-grad-brand" />
      <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">{t('games.free')}
      </p>
    </div>
    <nav aria-label={t('games.title')} className="relative grid w-fit grid-cols-2 rounded-full border border-border/70 bg-secondary/80 p-1 backdrop-blur">
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-card shadow-[var(--shadow-card)] ring-1 ring-border/60 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
        )}
        style={{ transform: isHistory ? 'translateX(100%)' : 'translateX(0)' }}
      />
      <NavLink to="/games" end className={tabClass}>{t('games.title')}
      </NavLink>
      <NavLink to="/games/history" className={tabClass}>{t('games.history')}
      </NavLink>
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
  const entries = V10_ENTRIES.filter((entry) => flags.enabled(entry.flag));
  // 第三方入口只受 v10.third_party 控制：flag 未开启时不渲染卡片，也就不会发出任何 launch 请求。
  const thirdPartyOn = flags.enabled(THIRD_PARTY_FLAG);
  const [launching, setLaunching] = React.useState<string>();
  const [launchError, setLaunchError] = React.useState<unknown>();
  const [session, setSession] = React.useState<ThirdPartySession>();
  const [closed, setClosed] = React.useState(false);
  const launchLock = React.useRef(false);
  const mounted = React.useRef(true);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function launch(game: GameModule) {
    if (launchLock.current || !thirdPartyOn) return;
    launchLock.current = true;
    setLaunching(String(game.code));
    setLaunchError(undefined);
    setClosed(false);
    try {
      const res = await request<ThirdPartyLaunchResponse>(API_PATHS.thirdPartyLaunch.replace(':code', encodeURIComponent(game.code)));
      if (!mounted.current) return;
      const src = buildThirdPartyFrameUrl(res.originUrl, res.ticket);
      if (!src) { setLaunchError({ code: 'THIRD_PARTY_NOT_ALLOWED' }); return; }
      setSession({ src, title: thirdPartyTitle(game, t) });
    } catch (e) {
      if (!mounted.current) return;
      setLaunchError(e);
      // 服务端已下架/关闭：重取开关与列表，让失效卡片消失（错误提示保留在页面级）。
      if (isApiError(e) && e.code === 'FEATURE_DISABLED') flags.reload();
      if (isApiError(e) && (e.code === 'FEATURE_DISABLED' || e.code === 'THIRD_PARTY_NOT_ALLOWED')) load();
    } finally {
      launchLock.current = false;
      if (mounted.current) setLaunching(undefined);
    }
  }
  function closeSession() {
    setSession(undefined);
    setClosed(true);
    // 完成结果由第三方服务端回调上报；前端只广播「积分可能已变化」，让各处重新读取真实值。
    notifyPointsChanged();
  }
  return <GameFrame>{flags.failed ? <section className={`${panel} text-sm`} role="status">
    <p>{t('games.flagsError')}
    </p>
    <Button variant="outline" size="sm" onClick={flags.reload}>{t('games.flagsRetry')}
    </Button>
  </section> : null}{launchError ? <p role="alert" data-testid="third-party-error" className="rounded-[16px] bg-destructive/10 px-3.5 py-2.5 text-[13px] font-medium text-destructive">{t(errorMessageKey(launchError))}
    </p> : null}{closed ? <p role="status" data-testid="third-party-closed" className={`${panel} text-[13px] leading-relaxed text-muted-foreground`}>{t('games.thirdParty.closed')} <Link className="font-semibold text-primary" to="/tasks">{t('points.go')}</Link>
    </p> : null}{session && thirdPartyOn ? <ThirdPartyFrame session={session} onClose={closeSession} /> : null}{/* V1.1 M5-F04：今日精选卡片（游戏列表上方；flag 关 / gameCode=null 时整卡不渲染） */}<FeaturedTodayCard testId="featured-card" />{error ? <>
    <p role="alert" className="rounded-[16px] bg-destructive/10 px-3.5 py-2.5 text-[13px] font-medium text-destructive">{t(errorMessageKey(error))}
    </p>
    <Button onClick={load}>{t('common.retry')}
    </Button>
  </> : !data ? <p className="text-[13px] text-muted-foreground">{t('common.loading')}
  </p> : [...data.items].sort((a, b) => a.sortOrder - b.sortOrder).filter(game => isThirdPartyGame(game) ? thirdPartyOn : isGameFlagOn(game.code, flags.flags)).map((game, index) => {
    if (isThirdPartyGame(game)) {
      return <ThirdPartyGameCard key={`third:${game.code}`} game={game} index={index} busy={launching === game.code} disabled={launching !== undefined} onOpen={() => void launch(game)} />;
    }
    // 新游戏必须同时满足 feature flag 与模块 enabled；任一关闭都不可进入。
    const playable = isGamePlayable(game, flags.flags);
    const meta = gameMeta(game.code);
    const Icon = meta.icon;
    return <article
      key={game.code}
      data-testid={`game-card-${game.code}`}
      style={{ '--i': index } as React.CSSProperties}
      className={cn(
        'apple-reveal stagger-item relative overflow-hidden rounded-[22px] border border-border bg-card p-4 shadow-[var(--shadow-card)] transition-[border-color,box-shadow] duration-200 hover:border-primary/25',
        playable ? '' : 'opacity-50',
      )}
    >
      <span aria-hidden="true" className={cn('absolute inset-x-0 top-0 h-1', meta.tone)} />
      <div className="flex items-start gap-3.5">
        <span className={cn('inline-flex size-12 shrink-0 items-center justify-center rounded-[16px] text-white shadow-[0_8px_18px_-8px_rgba(79,70,229,0.65)] ring-1 ring-white/25 ring-inset', meta.tone)}>
          <Icon className="size-6" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[17px] leading-snug font-semibold">{t(`games.${game.code}.name`)}
            </h2>
            {playable ? <Badge variant="success">{t('games.enabled')}</Badge> : <Badge variant="outline">{t('games.disabled')}</Badge>}
            {meta.badge ? <Badge variant={meta.badge === 'hot' ? 'warning' : 'accent'}>{t(`games.${meta.badge}Badge`)}</Badge> : null}
          </div>
          <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{t(`games.${game.code}.rules`)}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[12px] text-muted-foreground">
            <span className="rounded-full bg-[var(--surface-2)] px-2.5 py-1 font-medium">{t(`games.${game.code}.tag`)}</span>
            <span className="rounded-full bg-[var(--surface-2)] px-2.5 py-1 font-medium tabular-nums">{t('games.version')} {game.rulesVersion}</span>
          </div>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted-foreground">
          {playable ? <span className="size-1.5 rounded-full bg-success" aria-hidden="true" /> : <Lock className="size-3.5" aria-hidden="true" />}
          {playable ? t('games.enabled') : t('games.disabled')}
        </span>
        {playable ? <Button asChild>
          <Link to={`/games/${game.code}`}>{t('games.start')}
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button> : <Button disabled>{t('games.disabled')}
        </Button>}
      </div>
    </article>;
  })}{entries.length === 0 ? null : <section className="space-y-2.5" data-testid="v10-entries">
      <div>
        <h2 className="text-[20px] leading-tight font-semibold">{t('games.moreTitle')}</h2>
        <span aria-hidden="true" className="mt-1.5 block h-1 w-6 rounded-full bg-grad-brand" />
      </div>
      <div className="grid grid-cols-1 gap-2.5">
        {entries.map((entry, index) => {
          const Icon = entry.icon;
          return <Link
            key={entry.to}
            to={entry.to}
            data-testid={entry.testId}
            style={{ '--i': index } as React.CSSProperties}
            className="apple-press apple-grouped stagger-item group flex items-center gap-3.5 p-4 hover:border-primary/20 hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <span className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-[14px] text-white shadow-[0_8px_18px_-8px_rgba(79,70,229,0.65)] ring-1 ring-white/25 ring-inset', entry.tone)}>
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-semibold">{t(entry.titleKey)}</span>
                <Badge variant={entry.badge === 'hot' ? 'warning' : 'accent'}>{t(`games.${entry.badge}Badge`)}</Badge>
              </span>
              <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">{t(entry.descKey)}</span>
            </span>
            <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-muted-foreground transition-[background-color,color,transform] duration-200 group-hover:translate-x-0.5 group-hover:bg-grad-primary group-hover:text-white">
              <ChevronRight className="size-4" />
            </span>
          </Link>;
        })}
      </div>
    </section>}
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
  const meta = gameMeta(round.gameCode);
  const Icon = meta.icon;
  return <article className={cn(panel, 'relative overflow-hidden')}>
    <span aria-hidden="true" className={cn('absolute inset-x-0 top-0 h-1', meta?.tone ?? 'bg-grad-brand')} />
    <div className="flex items-start justify-between gap-3">
      <h2 className="text-[17px] leading-snug font-semibold">
        <Link to={`/games/rounds/${round.id}`}>{t(`games.${round.gameCode}.name`)} · {t(round.hit ? 'games.hit' : 'games.miss')}
        </Link>
      </h2>
      <Badge variant={round.hit ? 'success' : 'secondary'} className="shrink-0">
        {t(round.hit ? 'games.hit' : 'games.miss')}
      </Badge>
    </div>
    <div className="flex items-center gap-3 rounded-[16px] border border-border/60 bg-[var(--surface-2)] p-3.5">
      <span className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-[14px] text-white ring-1 ring-white/25 ring-inset', meta?.tone ?? 'bg-grad-brand')}>
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 text-[38px] leading-none font-bold tabular-nums">
        <span className="text-grad-brand">{t('games.roll')} {round.roll}</span>
      </div>
    </div>
    <dl className="space-y-2 rounded-[16px] border border-border/60 p-3.5 text-sm">{(['option', 'nonce', 'serverSeedHash', 'serverSeed', 'clientSeed'] as const).map(key => <div key={key} className="min-w-0">
      <dt className="text-[12px] text-muted-foreground">{t(`games.${({ serverSeedHash: 'hash', serverSeed: 'seed' } as Record<string, string>)[key] ?? key}`)}
      </dt>
      <dd className="mt-0.5 break-all font-mono text-[13px]">{key === 'option' ? (options[round.gameCode]?.includes(round.option) && round.gameCode !== 'lucky-number' ? t(`games.options.${round.option}`) : round.option) : round[key]}
      </dd>
    </div>)}
    </dl>
    <p className="text-[12px] text-muted-foreground">{t('games.version')} {round.rulesVersion} · <time>{new Date(round.createdAt).toLocaleString()}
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
/** 低端设备 / 减少动态效果：降级为静态 CSS 进度条，不做逐帧动画。 */
function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined')
    return true;
  try {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      return true;
  }
  catch {
    /* matchMedia 不可用时按普通模式处理 */
  }
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : undefined;
  return typeof cores === 'number' && cores > 0 && cores <= 2;
}
/** 哈希赛车轨迹：从服务端获取确定性逐帧轨迹，动画结束值与服务端排名/分数一致。 */
export function RacingTracePanel({ round }: {
  round: GameRound;
}) {
  const { request } = useAuth();
  const { t } = useTranslation();
  const [trace, setTrace] = React.useState<RacingTraceResponse['trace']>();
  const [error, setError] = React.useState<unknown>();
  const [reduced, setReduced] = React.useState(false);
  const [frame, setFrame] = React.useState(0);
  const load = React.useCallback(() => {
    setError(undefined);
    setTrace(undefined);
    void request<RacingTraceResponse>(API_PATHS.gamesRacingTrace.replace(':id', encodeURIComponent(round.id)))
      .then((res) => {
        setReduced(prefersReducedMotion());
        setTrace(res.trace);
      })
      .catch(setError);
  }, [request, round.id]);
  React.useEffect(load, [load]);
  const steps = trace?.steps ?? 0;
  React.useEffect(() => {
    if (!trace)
      return;
    if (reduced) {
      setFrame(Math.max(0, steps - 1));
      return;
    }
    setFrame(0);
    if (steps <= 1)
      return;
    const timer = window.setInterval(() => {
      setFrame((prev) => {
        if (prev >= steps - 1) {
          window.clearInterval(timer);
          return prev;
        }
        return prev + 1;
      });
    }, 60);
    return () => window.clearInterval(timer);
  }, [trace, reduced, steps]);
  const maxScore = trace ? Math.max(...trace.tracks.map((entry) => entry.frames[entry.frames.length - 1] ?? entry.score), 1) : 1;
  const trackTones = ['bg-grad-bar', 'bg-grad-warm', 'bg-grad-success', 'bg-grad-gold', 'bg-grad-cool'];
  return <section className={panel} data-testid="racing-trace" data-reduced-motion={reduced ? 'true' : 'false'}>
    <h3 className="text-[15px] font-semibold">{t('games.racing.traceTitle')}
    </h3>{error ? <>
      <p role="alert" className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-[13px] font-medium text-destructive">{t(errorMessageKey(error))}
      </p>
      <Button variant="outline" size="sm" onClick={load}>{t('common.retry')}
      </Button>
    </> : !trace ? <p className="text-[13px] text-muted-foreground">{t('games.racing.loading')}
    </p> : <>
      <p className="rounded-[14px] bg-grad-soft px-3.5 py-2.5 text-[13px] font-semibold text-accent-foreground">{t('games.racing.winner')}：{t(`games.options.${trace.winner}`)}
      </p>{reduced ? <p className="text-xs text-muted-foreground">{t('games.racing.reducedHint')}
      </p> : null}<ol className="space-y-3">{trace.tracks.map((track, index) => {
        const current = track.frames[Math.min(frame, track.frames.length - 1)] ?? track.score;
        const pct = Math.max(2, Math.min(100, Math.round((current / maxScore) * 100)));
        const label = t(`games.options.${track.track}`);
        const isWinner = track.track === trace.winner;
        return <li key={track.track} data-testid={`racing-track-${track.track}`}>
          <div className="mb-1 flex justify-between text-sm">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span className={cn('inline-flex size-5 items-center justify-center rounded-full text-[10px] font-bold text-white', trackTones[index % trackTones.length])}>{track.rank}</span>
              {label} · {t('games.racing.rank', { rank: track.rank })}
              {isWinner ? <Badge variant="success" className="ml-1">{t('games.racing.winner')}</Badge> : null}
            </span>
            <span className="font-semibold tabular-nums">{current}
            </span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-secondary">
            <div className={reduced ? cn('h-full rounded-full', trackTones[index % trackTones.length]) : cn('h-full rounded-full transition-[width] duration-75', trackTones[index % trackTones.length])} style={{ width: `${pct}%` }} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={maxScore} aria-valuenow={current} />
          </div>
        </li>;
      })}
      </ol>
      <Link className="inline-flex items-center gap-1 text-sm font-semibold text-primary" to={`/games/rounds/${round.id}`}>{t('games.racing.recompute')}<ChevronRight className="size-4" aria-hidden="true" /></Link>
    </>}
  </section>;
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
      const result = await request<PlayGameResponse>(APIPathsPlay(code), { method: 'POST', body: pending.current });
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
  const meta = gameMeta(code);
  const Icon = meta.icon;
  if (locked)
    return <GameFrame>
      <section className={cn(panel, 'items-start')} role="status">
        <span className="inline-flex size-11 items-center justify-center rounded-[14px] bg-secondary text-muted-foreground">
          <Lock className="size-5" aria-hidden="true" />
        </span>
        <h2 className="text-[20px] font-bold">{flags.loading ? t('common.loading') : t('games.unavailable')}
        </h2>{flags.loading ? null : <>
          <p className="text-[13px] leading-relaxed text-muted-foreground">{t(`games.${code}.name`)} · {t('games.lockedHint')}
          </p>{flags.failed ? <Button variant="outline" size="sm" onClick={flags.reload}>{t('games.flagsRetry')}
          </Button> : null}
        </>}<Button asChild variant="outline">
          <Link to="/games">{t('common.back')}
          </Link>
        </Button>
      </section>
    </GameFrame>;
  return <GameFrame>
    <div className="flex items-center gap-3">
      <span className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-[14px] text-white shadow-[0_8px_18px_-8px_rgba(79,70,229,0.65)] ring-1 ring-white/25 ring-inset', meta.tone)}>
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <h2 className="text-[22px] leading-tight font-bold">{t(`games.${code}.name`)}
      </h2>
    </div>{error ? <p role="alert" className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-[13px] font-medium text-destructive">{t(errorMessageKey(error))}
    </p> : null}{round ? <>
      <RoundCard round={round} />{round.gameCode === 'hash-racing' ? <RacingTracePanel round={round} /> : null}<Link className="apple-press apple-grouped flex items-center justify-between gap-2 px-4 py-3.5 text-[14px] font-semibold text-primary hover:bg-secondary/40" to="/tasks">{t('points.go')}<ChevronRight className="size-4" aria-hidden="true" /></Link>
      <Button className="w-full" size="lg" onClick={() => { setRound(undefined); setOption(''); void load(); }}>{t('games.again')}
      </Button>
      <AdsSlot slotType="rewarded_placeholder" />
    </> : <>
      <section className={cn(panel, 'relative overflow-hidden')}>
        <div className="flex items-center gap-2">
          <span className="inline-flex size-8 items-center justify-center rounded-[10px] bg-accent text-accent-foreground">
            <Hash className="size-4" aria-hidden="true" />
          </span>
          <h3 className="text-[15px] font-semibold">{t('games.commitment')}
          </h3>
        </div>{commitment ? <>
          <p className="rounded-[14px] border border-border/60 bg-[var(--surface-2)] px-3.5 py-3 font-mono text-[13px] break-all">{commitment.serverSeedHash.slice(0, 16)}…</p>
          <CopyButton value={commitment.serverSeedHash} size="sm" variant="outline">{t('games.copy')}
          </CopyButton>
        </> : <Button disabled={busy} onClick={() => void load()}>{t(error ? 'common.retry' : 'common.loading')}
        </Button>}<p className="text-[13px] leading-relaxed text-muted-foreground">{t('games.commitmentHelp')}
        </p>
      </section>
      <p className="rounded-[16px] border border-border/70 bg-card/60 px-3.5 py-3 text-[14px] leading-relaxed text-foreground/90">{t(`games.${code}.rules`)}
      </p>
      <div className="grid grid-cols-2 gap-2.5">{options[code]?.map(value => <Button key={value} className="h-12 rounded-[16px] text-[14px]" variant={value === option ? 'default' : 'outline'} aria-pressed={value === option} disabled={busy || !commitment || !!pending.current} onClick={() => setOption(value)}>{code === 'lucky-number' ? value : t(`games.options.${value}`)}
      </Button>)}
      </div>{pending.current && <p className="text-[13px] text-muted-foreground">{t('games.pending')}
      </p>}<Button className="w-full" size="lg" disabled={busy || !commitment || !option || !options[code]} onClick={() => void play()}>{t(busy ? 'common.loading' : pending.current ? 'common.retry' : 'games.start')}
      </Button>
    </>}
  </GameFrame>;
}
function APIPathsPlay(code: string): string {
  return API_PATHS.gamesPlay.replace(':code', encodeURIComponent(code));
}
export function GameVerifyPage() {
  const { id = '' } = useParams();
  const { request } = useAuth();
  const { t } = useTranslation();
  const flags = useFeatureFlags();
  const [data, setData] = React.useState<GameVerificationResponse>();
  const [error, setError] = React.useState<unknown>();
  const load = React.useCallback(() => { setError(undefined); setData(undefined); void request<GameVerificationResponse>(API_PATHS.gamesVerify.replace(':id', encodeURIComponent(id))).then(setData).catch(setError); }, [id, request]);
  React.useEffect(load, [load]);
  return <GameFrame>{error ? <>
    <p role="alert" className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-[13px] font-medium text-destructive">{t(errorMessageKey(error))}
    </p>
    <Button onClick={load}>{t('common.retry')}
    </Button>
  </> : !data ? <p className="text-[13px] text-muted-foreground">{t('common.loading')}
  </p> : <>
    <section className={cn(panel, 'border-primary/25')} role="status">
      <div className="flex items-center gap-2">
        <Badge variant={data.valid ? 'success' : 'destructive'}>{data.valid ? '✓' : '✗'}</Badge>
        <h2 className="text-[18px] font-bold">{t(data.valid ? 'games.valid' : 'games.invalid')}
        </h2>
      </div>
      <div className="space-y-2">{(['hashMatches', 'rollMatches', 'resultMatches'] as const).map((key, i) => <p key={key} className="flex items-center justify-between gap-2 text-[14px]">{t(`games.${['hashCheck', 'rollCheck', 'resultCheck'][i]}`)} {data[key] ? '✓' : '✗'}
      </p>)}</div>
    </section>
    <RoundCard round={data.round} />{data.round.gameCode === 'hash-racing' && flags.enabled('v10.games.racing') ? <RacingTracePanel round={data.round} /> : null}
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
    <div>
      <h2 className="text-[20px] leading-tight font-semibold">{t('games.history')}
      </h2>
      <span aria-hidden="true" className="mt-1.5 block h-1 w-6 rounded-full bg-grad-brand" />
    </div>{error ? <>
      <p role="alert" className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-[13px] font-medium text-destructive">{t(errorMessageKey(error))}
      </p>
      <Button onClick={() => load()}>{t('common.retry')}
      </Button>
    </> : !data ? <p className="text-[13px] text-muted-foreground">{t('common.loading')}
    </p> : <>{data.items.length ? data.items.map(round => <RoundCard key={round.id} round={round} />) : <p className="apple-grouped px-4 py-8 text-center text-[13px] text-muted-foreground">{t('games.empty')}
    </p>}<div className="flex items-center justify-between gap-2">
        <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('games.previous')}
        </Button>
        <span className="text-[13px] font-medium text-muted-foreground tabular-nums">{t('games.page', { page })}
        </span>
        <Button variant="outline" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>{t('games.next')}
        </Button>
      </div>
    </>}
  </GameFrame>;
}
