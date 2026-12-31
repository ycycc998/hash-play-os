import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  type DuelItem,
  type DuelRevealResponse,
  type DuelResponse,
  type DuelsMeResponse,
  type DuelVerification,
} from '@hash-play/shared-types';
import { Copy, RefreshCw, Swords, Users } from 'lucide-react';
import { CopyButton } from '@web/components/CopyButton';
import { PageHeader } from '@web/components/PageHeader';
import { InlineError } from '@web/components/StatusScreens';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@web/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@web/components/ui/dialog';
import { Input } from '@web/components/ui/input';
import { Label } from '@web/components/ui/label';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { isApiError } from '@web/lib/api';
import { errorMessageKey } from '@web/lib/errors';
import { notifyPointsChanged } from '@web/lib/points';
import { buildTelegramShareUrl } from '@web/lib/share';
import { openTelegramShare } from '@web/lib/telegram';
import { formatDateTime } from '@web/lib/utils';

const DUEL_FLAG = 'v10.games.duel';

function errorCodeOf(error: unknown): string {
  return isApiError(error) ? error.code : 'UNKNOWN';
}
const DUEL_CODE_RE = /^[A-Z0-9]{8}$/;

function normalizeDuelCode(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  return DUEL_CODE_RE.test(code) ? code : null;
}

/** 支持直接输入 8 位房间码，或粘贴对战链接（/duel?code=XXXXXXXX / duel?code=...）。 */
export function parseDuelCodeInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?') || trimmed.includes('/')) {
    try {
      const url = new URL(trimmed, typeof window !== 'undefined' ? window.location.origin : 'https://localhost');
      const code = url.searchParams.get('code') ?? url.searchParams.get('duel');
      return code ? normalizeDuelCode(code) : null;
    } catch {
      return null;
    }
  }
  return normalizeDuelCode(trimmed);
}

function statusVariant(status: DuelItem['status']): 'success' | 'secondary' | 'outline' | 'destructive' {
  switch (status) {
    case 'ready':
      return 'success';
    case 'waiting':
      return 'secondary';
    case 'revealed':
      return 'success';
    case 'expired':
      return 'destructive';
    default:
      return 'outline';
  }
}

/**
 * V1.0 M4-F08（补齐 M4-F07 好友对战页）：好友对战（受 v10.games.duel 门禁）。
 * 建房 / 按邀请码或链接加入 / 等待对手 / 揭示结果（双 seed 可复算）/ 取消 / 过期。
 * 仅两位玩家，固定参与奖励双方相同（无任何积分扣除或输赢转移）；flag 关闭时不发业务请求。
 */
export function DuelPage() {
  const { t, i18n } = useTranslation();
  const { request, user } = useAuth();
  const flags = useFeatureFlags();
  const { toast } = useToast();
  const enabled = flags.enabled(DUEL_FLAG);
  const [searchParams] = useSearchParams();
  const initialCode = searchParams.get('code');
  const initialId = searchParams.get('id');

  const [list, setList] = React.useState<DuelItem[] | undefined>(undefined);
  const [loading, setLoading] = React.useState(false);
  const [loadErrorKey, setLoadErrorKey] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<DuelItem | null>(null);
  const [verification, setVerification] = React.useState<DuelVerification | null>(null);
  const [rewarded, setRewarded] = React.useState<boolean | null>(null);
  const [granted, setGranted] = React.useState<{ hp: number; xp: number } | null>(null);
  const [actionErrorKey, setActionErrorKey] = React.useState<string | null>(null);
  const [busyAction, setBusyAction] = React.useState<
    'create' | 'join' | 'reveal' | 'cancel' | 'refresh' | null
  >(null);
  const [createSeed, setCreateSeed] = React.useState('');
  const [joinInput, setJoinInput] = React.useState('');
  const [cancelDialog, setCancelDialog] = React.useState(false);
  const lockRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const loadList = React.useCallback(
    async (silent = false): Promise<void> => {
      if (!enabled) return;
      const seq = ++seqRef.current;
      if (!silent) {
        setLoading(true);
        setLoadErrorKey(null);
      }
      try {
        const res = await request<DuelsMeResponse>(API_PATHS.duelsMe);
        if (seq !== seqRef.current) return;
        setList(res.items);
        setLoadErrorKey(null);
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (!silent) {
          setList(undefined);
          setLoadErrorKey(errorCodeOf(error));
        }
      } finally {
        if (seq === seqRef.current && !silent) setLoading(false);
      }
    },
    [enabled, request],
  );

  const loadDuel = React.useCallback(
    async (id: string): Promise<void> => {
      if (!enabled) return;
      try {
        const res = await request<DuelResponse>(API_PATHS.duel.replace(':id', encodeURIComponent(id)));
        setSelected(res.duel);
        setVerification(null);
        setRewarded(null);
        setGranted(null);
      } catch (error) {
        setActionErrorKey(errorMessageKey(error));
      }
    },
    [enabled, request],
  );

  React.useEffect(() => {
    if (!enabled) {
      setList(undefined);
      setLoading(false);
      setLoadErrorKey(null);
      setSelected(null);
      setVerification(null);
      setRewarded(null);
      setGranted(null);
      setActionErrorKey(null);
      setCancelDialog(false);
      return;
    }
    void loadList(false);
    if (initialId) void loadDuel(initialId);
  }, [enabled, loadList, loadDuel, initialId]);

  React.useEffect(() => {
    if (initialCode) setJoinInput(initialCode.toUpperCase());
  }, [initialCode]);

  const upsertList = (duel: DuelItem) => {
    setList((prev) => {
      const rest = (prev ?? []).filter((item) => item.id !== duel.id);
      return [duel, ...rest];
    });
  };

  const createDuel = async () => {
    if (!enabled || lockRef.current) return;
    const seed = createSeed.trim();
    if (seed.length > 128) {
      setActionErrorKey('duel.seedInvalid');
      return;
    }
    lockRef.current = true;
    setBusyAction('create');
    setActionErrorKey(null);
    try {
      const res = await request<DuelResponse>(API_PATHS.duels, {
        method: 'POST',
        body: seed ? { seed } : {},
      });
      setSelected(res.duel);
      setVerification(null);
      setRewarded(null);
      setGranted(null);
      upsertList(res.duel);
      setCreateSeed('');
      toast(t('duel.createSuccess'), 'success');
    } catch (error) {
      setActionErrorKey(errorMessageKey(error));
    } finally {
      lockRef.current = false;
      setBusyAction(null);
    }
  };

  const joinDuel = async () => {
    if (!enabled || lockRef.current) return;
    const code = parseDuelCodeInput(joinInput);
    if (!code) {
      setActionErrorKey('duel.joinInvalid');
      return;
    }
    lockRef.current = true;
    setBusyAction('join');
    setActionErrorKey(null);
    try {
      const res = await request<DuelResponse>(
        API_PATHS.duelJoin.replace(':code', encodeURIComponent(code)),
        { method: 'POST', body: {} },
      );
      setSelected(res.duel);
      setVerification(null);
      setRewarded(null);
      setGranted(null);
      upsertList(res.duel);
      setJoinInput('');
      toast(t('duel.joinSuccess'), 'success');
    } catch (error) {
      setActionErrorKey(errorMessageKey(error));
      if (isApiError(error) && error.status >= 400 && error.status < 500) {
        void loadList(true);
      }
    } finally {
      lockRef.current = false;
      setBusyAction(null);
    }
  };

  const refreshCurrent = async () => {
    if (!enabled || !selected || lockRef.current) return;
    lockRef.current = true;
    setBusyAction('refresh');
    setActionErrorKey(null);
    try {
      const res = await request<DuelResponse>(
        API_PATHS.duel.replace(':id', encodeURIComponent(selected.id)),
      );
      setSelected(res.duel);
      upsertList(res.duel);
    } catch (error) {
      setActionErrorKey(errorMessageKey(error));
    } finally {
      lockRef.current = false;
      setBusyAction(null);
    }
  };

  const revealDuel = async () => {
    if (!enabled || !selected || lockRef.current) return;
    lockRef.current = true;
    setBusyAction('reveal');
    setActionErrorKey(null);
    const code = selected.code;
    try {
      const res = await request<DuelRevealResponse>(
        API_PATHS.duelReveal.replace(':code', encodeURIComponent(code)),
        { method: 'POST' },
      );
      setSelected(res.duel);
      setVerification(res.verification);
      setRewarded(res.rewarded);
      setGranted(res.granted);
      upsertList(res.duel);
      if (res.rewarded && res.granted) {
        notifyPointsChanged();
        toast(t('duel.rewardGranted', { hp: res.granted.hp, xp: res.granted.xp }), 'success');
      } else {
        toast(t('duel.revealSuccess'), 'success');
      }
    } catch (error) {
      setActionErrorKey(errorMessageKey(error));
      if (isApiError(error) && error.status >= 400 && error.status < 500) {
        void loadList(true);
        void loadDuel(selected.id);
      }
    } finally {
      lockRef.current = false;
      setBusyAction(null);
    }
  };

  const cancelDuel = async () => {
    if (!enabled || !selected || lockRef.current) return;
    const code = selected.code;
    setCancelDialog(false);
    lockRef.current = true;
    setBusyAction('cancel');
    setActionErrorKey(null);
    try {
      const res = await request<DuelResponse>(
        API_PATHS.duelCancel.replace(':code', encodeURIComponent(code)),
        { method: 'POST' },
      );
      setSelected(res.duel);
      upsertList(res.duel);
      toast(t('duel.cancelSuccess'), 'success');
    } catch (error) {
      setActionErrorKey(errorMessageKey(error));
      if (isApiError(error) && error.status >= 400 && error.status < 500) {
        void loadList(true);
        void loadDuel(selected.id);
      }
    } finally {
      lockRef.current = false;
      setBusyAction(null);
    }
  };

  const selectFromList = (duel: DuelItem) => {
    setSelected(duel);
    setVerification(null);
    setRewarded(null);
    setGranted(null);
    setActionErrorKey(null);
  };

  if (!enabled) {
    return (
      <div className="animate-fade-in min-w-0">
        <PageHeader title={t('duel.title')} />
        <Card>
          <CardContent className="py-8 text-center text-[13px] text-muted-foreground">
            {t('duel.unavailable')}
          </CardContent>
        </Card>
      </div>
    );
  }

  const myId = user?.id ?? '';
  const isCreator = selected ? selected.creatorId === myId : false;
  const inviteLink = selected
    ? `${typeof window !== 'undefined' ? window.location.origin : ''}/duel?code=${selected.code}`
    : '';
  const recomputeLink = selected
    ? `${typeof window !== 'undefined' ? window.location.origin : ''}/duel?id=${selected.id}`
    : '';
  const outcomeText = selected?.outcome
    ? t(
        selected.outcome === 'creator'
          ? 'duel.outcomeCreator'
          : selected.outcome === 'opponent'
            ? 'duel.outcomeOpponent'
            : 'duel.outcomeDraw',
      )
    : '';
  const winnerText = selected?.winnerId
    ? selected.winnerId === selected.creatorId
      ? t('duel.winnerCreator')
      : t('duel.winnerOpponent')
    : t('duel.noWinner');
  const shareInvite = () => {
    if (!selected) return;
    openTelegramShare(
      buildTelegramShareUrl(inviteLink, t('duel.shareInviteText', { code: selected.code })),
    );
  };
  const shareResult = () => {
    if (!selected) return;
    openTelegramShare(
      buildTelegramShareUrl(
        recomputeLink,
        t('duel.shareResultText', {
          code: selected.code,
          creatorRoll: selected.creatorRoll ?? 0,
          opponentRoll: selected.opponentRoll ?? 0,
          outcome: outcomeText,
          serverSeed: selected.serverSeed ?? '',
        }),
      ),
    );
  };

  return (
    <div className="page-enter min-w-0">
      <PageHeader title={t('duel.title')} subtitle={t('duel.subtitle')} />

      <div className="mb-4 rounded-[16px] border border-primary/15 bg-grad-soft px-3.5 py-3 text-[12.5px] leading-relaxed font-medium text-accent-foreground">
        {t('duel.notice')}
      </div>

      {actionErrorKey && (
        <p
          role="alert"
          data-testid="duel-error"
          className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
        >
          {t(actionErrorKey)}
        </p>
      )}

      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2.5">
                <span className="bg-grad-cool inline-flex size-9 items-center justify-center rounded-[12px] text-white ring-1 ring-white/25 ring-inset">
                  <Swords className="size-4" aria-hidden="true" />
                </span>
                {t('duel.createTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">{t('duel.createDesc')}</p>
              <div className="space-y-1.5">
                <Label htmlFor="duel-create-seed">{t('duel.seedLabel')}</Label>
                <Input
                  id="duel-create-seed"
                  value={createSeed}
                  maxLength={128}
                  disabled={busyAction !== null}
                  placeholder={t('duel.seedPlaceholder')}
                  onChange={(event) => setCreateSeed(event.target.value)}
                />
              </div>
              <Button
                type="button"
                className="w-full"
                disabled={busyAction !== null}
                data-testid="duel-create"
                onClick={() => void createDuel()}
              >
                {t(busyAction === 'create' ? 'duel.creating' : 'duel.create')}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2.5">
                <span className="bg-grad-warm inline-flex size-9 items-center justify-center rounded-[12px] text-white ring-1 ring-white/25 ring-inset">
                  <Users className="size-4" aria-hidden="true" />
                </span>
                {t('duel.joinTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">{t('duel.joinDesc')}</p>
              <div className="space-y-1.5">
                <Label htmlFor="duel-join-input">{t('duel.joinLabel')}</Label>
                <Input
                  id="duel-join-input"
                  value={joinInput}
                  maxLength={256}
                  autoComplete="off"
                  disabled={busyAction !== null}
                  placeholder={t('duel.joinPlaceholder')}
                  onChange={(event) => setJoinInput(event.target.value)}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={busyAction !== null}
                data-testid="duel-join"
                onClick={() => void joinDuel()}
              >
                {t(busyAction === 'join' ? 'duel.joining' : 'duel.join')}
              </Button>
            </CardContent>
          </Card>
        </div>

        {selected && (
          <Card data-testid="duel-current">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <Swords className="size-4" aria-hidden="true" />
                  {t('duel.roomCode')}
                </CardTitle>
                <Badge variant={statusVariant(selected.status)} data-testid="duel-status">
                  {t(`duel.${selected.status}`)}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="rounded-xl bg-secondary/50 p-3">
                <div
                  data-testid="duel-code"
                  className="font-mono text-xl font-bold tracking-[0.16em] break-all"
                >
                  {selected.code}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <CopyButton value={selected.code} size="sm" variant="outline">
                    <Copy aria-hidden="true" />
                    {t('common.copy')}
                  </CopyButton>
                  <CopyButton value={inviteLink} size="sm" variant="outline" data-testid="duel-copy-link">
                    {t('duel.copyLink')}
                  </CopyButton>
                  <Button type="button" size="sm" variant="outline" onClick={shareInvite}>
                    {t('duel.shareInvite')}
                  </Button>
                </div>
                <p className="mt-2 font-mono text-[11px] break-all text-muted-foreground" data-testid="duel-invite-link">
                  {inviteLink}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px]">
                <span className="inline-flex items-center gap-1">
                  <Users className="size-3.5" aria-hidden="true" />
                  {t('duel.players', { count: selected.opponentId ? 2 : 1 })}
                </span>
                <span className="text-muted-foreground">
                  {t('duel.expiresAt', { time: formatDateTime(selected.expiresAt, i18n.language) })}
                </span>
              </div>

              <div className="flex flex-wrap gap-2 text-[12px]">
                <Badge variant="outline">
                  {t('duel.creator')}
                  {selected.creatorId === myId ? ` · ${t('duel.you')}` : ''}
                </Badge>
                <Badge variant="outline">
                  {t('duel.opponent')}
                  {selected.opponentId
                    ? selected.opponentId === myId
                      ? ` · ${t('duel.you')}`
                      : ''
                    : ' · —'}
                </Badge>
              </div>

              {selected.status === 'waiting' && (
                <p className="text-[12.5px] leading-relaxed text-muted-foreground" data-testid="duel-waiting-hint">
                  {t('duel.waitingHint')}
                </p>
              )}
              {selected.status === 'ready' && (
                <p className="text-[12.5px] leading-relaxed text-success">{t('duel.ready')}</p>
              )}
              {selected.status === 'expired' && (
                <p className="text-[12.5px] leading-relaxed text-destructive" data-testid="duel-expired-hint">
                  {t('duel.expiredHint')}
                </p>
              )}
              {selected.status === 'cancelled' && (
                <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                  {t('duel.cancelledHint')}
                </p>
              )}

              {(selected.status === 'waiting' || selected.status === 'ready') && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busyAction !== null}
                    data-testid="duel-refresh"
                    onClick={() => void refreshCurrent()}
                  >
                    <RefreshCw aria-hidden="true" />
                    {t('duel.refresh')}
                  </Button>
                  {selected.status === 'ready' && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyAction !== null}
                      data-testid="duel-reveal"
                      onClick={() => void revealDuel()}
                    >
                      {t(busyAction === 'reveal' ? 'duel.revealing' : 'duel.reveal')}
                    </Button>
                  )}
                  {isCreator && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busyAction !== null}
                      data-testid="duel-cancel"
                      onClick={() => setCancelDialog(true)}
                    >
                      {t(busyAction === 'cancel' ? 'duel.cancelling' : 'duel.cancel')}
                    </Button>
                  )}
                </div>
              )}

              {selected.status === 'revealed' && (
                <div className="space-y-3" data-testid="duel-result">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-xl border border-border/70 p-3 text-center">
                      <div className="text-[11px] text-muted-foreground">{t('duel.creatorRoll')}</div>
                      <div className="mt-1 text-2xl font-bold tabular-nums" data-testid="duel-creator-roll">
                        {selected.creatorRoll ?? '—'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-border/70 p-3 text-center">
                      <div className="text-[11px] text-muted-foreground">{t('duel.opponentRoll')}</div>
                      <div className="mt-1 text-2xl font-bold tabular-nums" data-testid="duel-opponent-roll">
                        {selected.opponentRoll ?? '—'}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[13px]">
                    <Badge variant="secondary">{t('duel.outcomeLabel')}：{outcomeText}</Badge>
                    <Badge variant="outline">{t('duel.winner')}：{winnerText}</Badge>
                  </div>
                  {rewarded !== null && (
                    <p className="text-[12.5px] font-medium text-success" data-testid="duel-reward">
                      {rewarded
                        ? t('duel.rewardGranted', {
                            hp: granted?.hp ?? 1,
                            xp: granted?.xp ?? 2,
                          })
                        : t('duel.rewardNotGranted')}
                    </p>
                  )}

                  {verification && (
                    <div
                      data-testid="duel-verify"
                      className="rounded-xl bg-secondary/50 p-3 text-[12.5px]"
                    >
                      <p
                        className={
                          verification.valid
                            ? 'font-semibold text-success'
                            : 'font-semibold text-destructive'
                        }
                      >
                        {t('duel.verifyTitle')} · {t(verification.valid ? 'duel.verifyValid' : 'duel.verifyInvalid')}
                      </p>
                      <ul className="mt-1.5 space-y-1">
                        <li>{t('duel.hashCheck')} {verification.hashMatches ? '✓' : '✗'}</li>
                        <li>{t('duel.rollsCheck')} {verification.rollsMatch ? '✓' : '✗'}</li>
                        <li>{t('duel.winnerCheck')} {verification.winnerMatches ? '✓' : '✗'}</li>
                      </ul>
                    </div>
                  )}

                  <div data-testid="duel-seeds" className="rounded-xl border border-border/70 p-3">
                    <h3 className="mb-2 text-[13px] font-semibold">{t('duel.seedsTitle')}</h3>
                    <dl className="space-y-1.5 text-[11.5px]">
                      <div>
                        <dt className="text-muted-foreground">{t('duel.serverSeedHash')}</dt>
                        <dd className="font-mono break-all">{selected.serverSeedHash}</dd>
                      </div>
                      {selected.serverSeed ? (
                        <div>
                          <dt className="text-muted-foreground">{t('duel.serverSeed')}</dt>
                          <dd className="font-mono break-all" data-testid="duel-server-seed">{selected.serverSeed}</dd>
                        </div>
                      ) : null}
                      {selected.creatorSeed ? (
                        <div>
                          <dt className="text-muted-foreground">{t('duel.creatorSeed')}</dt>
                          <dd className="font-mono break-all" data-testid="duel-creator-seed">{selected.creatorSeed}</dd>
                        </div>
                      ) : null}
                      {selected.opponentSeed ? (
                        <div>
                          <dt className="text-muted-foreground">{t('duel.opponentSeed')}</dt>
                          <dd className="font-mono break-all" data-testid="duel-opponent-seed">{selected.opponentSeed}</dd>
                        </div>
                      ) : null}
                    </dl>
                    <div className="mt-3 space-y-1.5">
                      <div className="text-[11px] text-muted-foreground">{t('duel.recomputeLink')}</div>
                      <p className="font-mono text-[11px] break-all" data-testid="duel-recompute-link">
                        {recomputeLink}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <CopyButton value={recomputeLink} size="sm" variant="outline">
                          {t('duel.copyRecomputeLink')}
                        </CopyButton>
                        <Button type="button" size="sm" onClick={shareResult}>
                          {t('duel.shareResult')}
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <section className="space-y-2.5">
          <h2 className="text-[15px] font-semibold">{t('duel.myDuels')}</h2>
          {loading && list === undefined && (
            <p className="text-[13px] text-muted-foreground">{t('duel.loading')}</p>
          )}
          {!loading && loadErrorKey && list === undefined && (
            <InlineError code={loadErrorKey} onRetry={() => void loadList(false)} />
          )}
          {list !== undefined && list.length === 0 && (
            <Card>
              <CardContent className="py-6 text-center text-[13px] text-muted-foreground">
                {t('duel.empty')}
              </CardContent>
            </Card>
          )}
          {list !== undefined && list.length > 0 && (
            <ul className="space-y-2">
              {list.map((duel) => (
                <li key={duel.id}>
                  <button
                    type="button"
                    data-testid={`duel-item-${duel.id}`}
                    onClick={() => selectFromList(duel)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-border/70 bg-card px-3.5 py-3 text-left transition-colors hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <span className="min-w-0">
                      <span className="block font-mono text-[13.5px] font-semibold tracking-[0.12em]">
                        {duel.code}
                      </span>
                      <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                        {formatDateTime(duel.createdAt, i18n.language)}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <Badge variant={statusVariant(duel.status)}>{t(`duel.${duel.status}`)}</Badge>
                      <span className="text-[12px] text-primary">{t('duel.open')}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Dialog open={cancelDialog} onOpenChange={(open) => (open ? setCancelDialog(true) : setCancelDialog(false))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('duel.confirmCancelTitle')}</DialogTitle>
            <DialogDescription>{t('duel.confirmCancelBody')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busyAction !== null}
              onClick={() => setCancelDialog(false)}
            >
              {t('duel.close')}
            </Button>
            <Button
              type="button"
              disabled={busyAction !== null}
              data-testid="duel-confirm-cancel"
              onClick={() => void cancelDuel()}
            >
              {t('duel.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
