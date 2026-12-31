import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  TEAM_CODE_LENGTH,
  TEAM_MAX_MEMBERS_DEFAULT,
  TEAM_MAX_MEMBERS_MAX,
  TEAM_MAX_MEMBERS_MIN,
  type LeaveTeamResponse,
  type TeamChallengeClaimResponse,
  type TeamItem,
  type TeamsMeResponse,
  type TeamResponse,
} from '@hash-play/shared-types';
import { CheckCircle2, Clock, Copy, LogOut, Plus, RefreshCw, ShieldCheck, Users } from 'lucide-react';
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
import { Skeleton } from '@web/components/ui/skeleton';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { isApiError } from '@web/lib/api';
import { errorMessageKey } from '@web/lib/errors';
import { notifyPointsChanged } from '@web/lib/points';
import { formatDateTime } from '@web/lib/utils';

const TEAM_FLAG = 'v10.team_challenge';

function errorCodeOf(error: unknown): string {
  return isApiError(error) ? error.code : 'UNKNOWN';
}
const CODE_RE = new RegExp(`^[A-Z0-9]{${TEAM_CODE_LENGTH}}$`);

type TeamDialog =
  | { kind: 'create'; name: string; maxMembers: number }
  | { kind: 'join'; code: string }
  | { kind: 'leave'; teamId: string }
  | { kind: 'claim'; teamId: string; code: string; name: string; hp: number; xp: number };

function isValidTeamName(raw: string): boolean {
  const value = raw.trim();
  if (value.length < 1 || value.length > 32) return false;
  return !/[\u0000-\u001f\u007f]/.test(value);
}

function normalizeTeamCode(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  return CODE_RE.test(code) ? code : null;
}

/**
 * V1.0 M4-F08：团队挑战（受 v10.team_challenge 门禁）。
 * flag 关闭时不发任何业务请求；建队/加入/领取/离开前二次确认，单人限 1 队。
 */
export function TeamPage() {
  const { t, i18n } = useTranslation();
  const { request } = useAuth();
  const flags = useFeatureFlags();
  const { toast } = useToast();
  const enabled = flags.enabled(TEAM_FLAG);

  const [team, setTeam] = React.useState<TeamItem | null | undefined>(undefined);
  const [loading, setLoading] = React.useState(false);
  const [loadErrorCode, setLoadErrorCode] = React.useState<string | null>(null);
  const [actionErrorKey, setActionErrorKey] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const [name, setName] = React.useState('');
  const [maxMembers, setMaxMembers] = React.useState(String(TEAM_MAX_MEMBERS_DEFAULT));
  const [joinCode, setJoinCode] = React.useState('');
  const [dialog, setDialog] = React.useState<TeamDialog | null>(null);

  const loadTeam = React.useCallback(
    async (silent = false): Promise<void> => {
      if (!enabled) return;
      const seq = ++seqRef.current;
      if (!silent) {
        setLoading(true);
        setLoadErrorCode(null);
      }
      try {
        const res = await request<TeamsMeResponse>(API_PATHS.teamsMe);
        if (seq !== seqRef.current) return;
        setTeam(res.team);
        setLoadErrorCode(null);
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (!silent) {
          setTeam(undefined);
          setLoadErrorCode(errorCodeOf(error));
        }
      } finally {
        if (seq === seqRef.current && !silent) setLoading(false);
      }
    },
    [enabled, request],
  );

  React.useEffect(() => {
    if (!enabled) {
      setTeam(undefined);
      setLoading(false);
      setLoadErrorCode(null);
      setActionErrorKey(null);
      setDialog(null);
      return;
    }
    void loadTeam(false);
  }, [enabled, loadTeam]);

  const closeDialog = () => {
    if (busyRef.current) return;
    setDialog(null);
  };

  const openCreateDialog = () => {
    const trimmed = name.trim();
    if (!isValidTeamName(trimmed)) {
      setActionErrorKey('team.nameInvalid');
      return;
    }
    const max = Number(maxMembers);
    if (!Number.isInteger(max) || max < TEAM_MAX_MEMBERS_MIN || max > TEAM_MAX_MEMBERS_MAX) {
      setActionErrorKey('team.maxMembersInvalid');
      return;
    }
    setActionErrorKey(null);
    setDialog({ kind: 'create', name: trimmed, maxMembers: max });
  };

  const openJoinDialog = () => {
    const code = normalizeTeamCode(joinCode);
    if (!code) {
      setActionErrorKey('team.joinInvalid');
      return;
    }
    setActionErrorKey(null);
    setDialog({ kind: 'join', code });
  };

  const confirmDialog = async () => {
    if (!dialog || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionErrorKey(null);
    try {
      if (dialog.kind === 'create') {
        const res = await request<TeamResponse>(API_PATHS.teams, {
          method: 'POST',
          body: { name: dialog.name, maxMembers: dialog.maxMembers },
        });
        setTeam(res.team);
        setName('');
        setDialog(null);
        toast(t('team.createSuccess'), 'success');
      } else if (dialog.kind === 'join') {
        const res = await request<TeamResponse>(
          API_PATHS.teamJoin.replace(':code', encodeURIComponent(dialog.code)),
          { method: 'POST' },
        );
        setTeam(res.team);
        setJoinCode('');
        setDialog(null);
        toast(t('team.joinSuccess'), 'success');
      } else if (dialog.kind === 'claim') {
        const res = await request<TeamChallengeClaimResponse>(
          API_PATHS.teamChallengeClaim
            .replace(':id', encodeURIComponent(dialog.teamId))
            .replace(':code', encodeURIComponent(dialog.code)),
          { method: 'POST' },
        );
        setTeam(res.team);
        setDialog(null);
        notifyPointsChanged();
        toast(t('team.claimSuccess', { hp: res.granted.hp, xp: res.granted.xp }), 'success');
      } else {
        const res = await request<LeaveTeamResponse>(
          API_PATHS.teamLeave.replace(':id', encodeURIComponent(dialog.teamId)),
          { method: 'POST' },
        );
        setDialog(null);
        setTeam(null);
        toast(
          t(res.disbanded ? 'team.leaveDisbanded' : res.newOwnerId ? 'team.leaveTransferred' : 'team.leaveSuccess'),
          'success',
        );
        void loadTeam(true);
      }
    } catch (error) {
      // 所有失败都关闭确认框并展示错误码文案；状态类错误再回读真实队伍状态（并发/幂等对齐）。
      setDialog(null);
      setActionErrorKey(errorMessageKey(error));
      void loadTeam(true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  if (!enabled) {
    return (
      <div className="animate-fade-in min-w-0">
        <PageHeader title={t('team.title')} />
        <Card>
          <CardContent className="py-8 text-center text-[13px] text-muted-foreground">
            {t('team.unavailable')}
          </CardContent>
        </Card>
      </div>
    );
  }

  const dialogTitle =
    dialog?.kind === 'create'
      ? t('team.confirmCreateTitle')
      : dialog?.kind === 'join'
        ? t('team.confirmJoinTitle')
        : dialog?.kind === 'leave'
          ? t('team.confirmLeaveTitle')
          : t('team.confirmClaimTitle');
  const dialogBody =
    dialog?.kind === 'create'
      ? t('team.confirmCreateBody', { name: dialog.name, max: dialog.maxMembers })
      : dialog?.kind === 'join'
        ? t('team.confirmJoinBody', { code: dialog.code })
        : dialog?.kind === 'leave'
          ? t('team.confirmLeaveBody')
          : dialog?.kind === 'claim'
            ? t('team.confirmClaimBody', { name: dialog.name, hp: dialog.hp, xp: dialog.xp })
            : '';

  return (
    <div className="page-enter min-w-0">
      <PageHeader
        title={t('team.title')}
        subtitle={t('team.subtitle')}
        action={
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={t('team.refresh')}
            disabled={loading}
            onClick={() => void loadTeam(false)}
          >
            <RefreshCw aria-hidden="true" />
          </Button>
        }
      />

      {actionErrorKey && (
        <p
          role="alert"
          data-testid="team-error"
          className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
        >
          {t(actionErrorKey)}
        </p>
      )}

      {loading && team === undefined && (
        <div className="space-y-2.5" aria-busy="true" aria-label={t('team.loading')}>
          <Skeleton className="h-36 rounded-2xl" />
          <Skeleton className="h-48 rounded-2xl" />
        </div>
      )}

      {!loading && loadErrorCode && team === undefined && (
        <InlineError code={loadErrorCode} onRetry={() => void loadTeam(false)} />
      )}

      {team === null && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2.5">
                <span className="bg-grad-brand inline-flex size-9 items-center justify-center rounded-[12px] text-white ring-1 ring-white/25 ring-inset">
                  <Plus className="size-4" aria-hidden="true" />
                </span>
                {t('team.createTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">{t('team.createDesc')}</p>
              <div className="space-y-1.5">
                <Label htmlFor="team-name">{t('team.nameLabel')}</Label>
                <Input
                  id="team-name"
                  value={name}
                  maxLength={32}
                  disabled={busy}
                  placeholder={t('team.namePlaceholder')}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="team-max">{t('team.maxMembersLabel')}</Label>
                <Input
                  id="team-max"
                  type="number"
                  inputMode="numeric"
                  min={TEAM_MAX_MEMBERS_MIN}
                  max={TEAM_MAX_MEMBERS_MAX}
                  value={maxMembers}
                  disabled={busy}
                  onChange={(event) => setMaxMembers(event.target.value)}
                />
                <p className="text-[12px] text-muted-foreground">
                  {t('team.maxMembersHint', { min: TEAM_MAX_MEMBERS_MIN, max: TEAM_MAX_MEMBERS_MAX })}
                </p>
              </div>
              <Button type="button" className="w-full" disabled={busy} onClick={openCreateDialog}>
                <Plus aria-hidden="true" />
                {t('team.createButton')}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2">
                <Users className="size-4" aria-hidden="true" />
                {t('team.joinTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">{t('team.joinDesc')}</p>
              <div className="space-y-1.5">
                <Label htmlFor="team-join-code">{t('team.joinLabel')}</Label>
                <Input
                  id="team-join-code"
                  value={joinCode}
                  maxLength={TEAM_CODE_LENGTH}
                  autoComplete="off"
                  disabled={busy}
                  placeholder={t('team.joinPlaceholder')}
                  onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
                />
              </div>
              <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={openJoinDialog}>
                {t('team.joinButton')}
              </Button>
            </CardContent>
          </Card>

          <p className="text-[12px] leading-relaxed text-muted-foreground">{t('team.tip')}</p>
        </div>
      )}

      {team && (
        <div className="space-y-4">
          <Card data-testid="team-card">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="min-w-0 break-words">{team.name}</CardTitle>
                <Badge variant="secondary">
                  {t('team.memberCount', { count: team.memberCount, max: team.maxMembers })}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-secondary/50 p-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] text-muted-foreground">{t('team.teamCode')}</div>
                  <div
                    data-testid="team-code"
                    className="font-mono text-lg font-bold tracking-[0.14em] break-all"
                  >
                    {team.code}
                  </div>
                </div>
                <CopyButton value={team.code} size="sm" variant="outline">
                  <Copy aria-hidden="true" />
                  {t('common.copy')}
                </CopyButton>
              </div>

              <div>
                <h3 className="mb-2 text-[14px] font-semibold">{t('team.membersTitle')}</h3>
                <ul className="space-y-2" data-testid="team-members">
                  {team.members.map((member) => (
                    <li
                      key={member.userId}
                      className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13.5px] font-medium">{member.displayName}</div>
                        <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                          {t('team.memberJoinedAt', {
                            time: formatDateTime(member.joinedAt, i18n.language),
                          })}
                        </div>
                      </div>
                      <Badge variant={member.role === 'owner' ? 'success' : 'outline'}>
                        {member.role === 'owner' ? (
                          <ShieldCheck className="size-3" aria-hidden="true" />
                        ) : null}
                        {t(member.role === 'owner' ? 'team.owner' : 'team.member')}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setDialog({ kind: 'leave', teamId: team.id })}
              >
                <LogOut aria-hidden="true" />
                {t('team.leave')}
              </Button>
              <p className="text-[12px] text-muted-foreground">{t('team.leaveOwner')}</p>
            </CardContent>
          </Card>

          <section className="space-y-3">
            <h2 className="text-[15px] font-semibold">{t('team.challengesTitle')}</h2>
            {team.challenges.length === 0 ? (
              <Card>
                <CardContent className="py-6 text-center text-[13px] text-muted-foreground">
                  {t('team.emptyChallenges')}
                </CardContent>
              </Card>
            ) : (
              team.challenges.map((challenge) => {
                const nameText = i18n.exists(challenge.nameKey) ? t(challenge.nameKey) : challenge.code;
                const descText = i18n.exists(challenge.descriptionKey)
                  ? t(challenge.descriptionKey)
                  : '';
                const pct =
                  challenge.target > 0
                    ? Math.max(0, Math.min(100, Math.round((challenge.progress / challenge.target) * 100)))
                    : 0;
                return (
                  <Card key={challenge.code} data-testid={`team-challenge-${challenge.code}`}>
                    <CardContent className="space-y-3 pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-[14px] font-semibold break-words">{nameText}</h3>
                          {descText ? (
                            <p className="mt-0.5 text-[12px] text-muted-foreground">{descText}</p>
                          ) : null}
                        </div>
                        <Badge variant={challenge.completed ? 'success' : 'outline'}>
                          {challenge.completed ? (
                            <CheckCircle2 className="size-3" aria-hidden="true" />
                          ) : (
                            <Clock className="size-3" aria-hidden="true" />
                          )}
                          {t(challenge.completed ? 'team.challengeCompleted' : 'team.challengePending')}
                        </Badge>
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[12px]">
                          <span>{t('team.challengeProgress', { progress: challenge.progress, target: challenge.target })}</span>
                          <span className="tabular-nums">{pct}%</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-secondary">
                          <div
                            className="h-full bg-primary"
                            style={{ width: `${pct}%` }}
                            role="progressbar"
                            aria-label={nameText}
                            aria-valuemin={0}
                            aria-valuemax={challenge.target}
                            aria-valuenow={Math.min(challenge.progress, challenge.target)}
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[13px] font-medium">
                          {t('team.challengeReward', { hp: challenge.rewardHp, xp: challenge.rewardXp })}
                        </span>
                        {challenge.claimed ? (
                          <span className="text-[12px] text-muted-foreground">
                            {t('team.claimed')}
                            {challenge.claimedAt
                              ? ` · ${t('team.claimedAt', { time: formatDateTime(challenge.claimedAt, i18n.language) })}`
                              : ''}
                          </span>
                        ) : challenge.completed ? (
                          <Button
                            type="button"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              setDialog({
                                kind: 'claim',
                                teamId: team.id,
                                code: challenge.code,
                                name: nameText,
                                hp: challenge.rewardHp,
                                xp: challenge.rewardXp,
                              })
                            }
                          >
                            {t(busy ? 'team.claiming' : 'team.claim')}
                          </Button>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </section>

          <p className="text-[12px] leading-relaxed text-muted-foreground">{t('team.tip')}</p>
        </div>
      )}

      {team === undefined && !loading && !loadErrorCode && (
        <p className="text-[13px] text-muted-foreground">{t('team.loading')}</p>
      )}

      <Dialog open={dialog !== null} onOpenChange={(open) => (open ? undefined : closeDialog())}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialogTitle}</DialogTitle>
            <DialogDescription>{dialogBody}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={closeDialog}>
              {t('team.cancel')}
            </Button>
            <Button type="button" disabled={busy} onClick={() => void confirmDialog()}>
              {t('team.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
