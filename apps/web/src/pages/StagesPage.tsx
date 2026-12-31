import * as React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  type StageClaimResponse,
  type StageItem,
  type StagePlayItem,
  type StagePlayRequest,
  type StagePlayResponse,
  type StagesResponse,
  type StageVerificationResponse,
} from '@hash-play/shared-types';
import { CheckCircle2, ChevronRight, Clock, Lock, RefreshCw } from 'lucide-react';
import { CopyButton } from '@web/components/CopyButton';
import { PageHeader } from '@web/components/PageHeader';
import { InlineError } from '@web/components/StatusScreens';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@web/components/ui/card';
import { Skeleton } from '@web/components/ui/skeleton';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { isApiError } from '@web/lib/api';
import { errorMessageKey } from '@web/lib/errors';
import { notifyPointsChanged } from '@web/lib/points';
import { buildTelegramShareUrl } from '@web/lib/share';
import { openTelegramShare } from '@web/lib/telegram';
import { formatDateTime } from '@web/lib/utils';

const STAGES_FLAG = 'v10.hash_stages';

function errorCodeOf(error: unknown): string {
  return isApiError(error) ? error.code : 'UNKNOWN';
}

function optionLabel(t: (key: string) => string, i18n: { exists: (key: string) => boolean }, value: string): string {
  const key = `games.options.${value}`;
  return i18n.exists(key) ? t(key) : value;
}

/**
 * V1.0 M4-F08：哈希闯关列表（受 v10.hash_stages 门禁）。
 * 关卡按顺序解锁；未解锁显示锁定态；flag 关闭时不发任何业务请求。
 */
export function StagesPage() {
  const { t, i18n } = useTranslation();
  const { request } = useAuth();
  const flags = useFeatureFlags();
  const { toast } = useToast();
  const enabled = flags.enabled(STAGES_FLAG);

  const [items, setItems] = React.useState<StageItem[] | undefined>(undefined);
  const [loading, setLoading] = React.useState(false);
  const [loadErrorKey, setLoadErrorKey] = React.useState<string | null>(null);
  const [actionErrorKey, setActionErrorKey] = React.useState<string | null>(null);
  const [claimingNo, setClaimingNo] = React.useState<number | null>(null);
  const lockRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const load = React.useCallback(
    async (silent = false): Promise<void> => {
      if (!enabled) return;
      const seq = ++seqRef.current;
      if (!silent) {
        setLoading(true);
        setLoadErrorKey(null);
      }
      try {
        const res = await request<StagesResponse>(API_PATHS.stages);
        if (seq !== seqRef.current) return;
        setItems([...res.items].sort((a, b) => a.stageNo - b.stageNo));
        setLoadErrorKey(null);
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (!silent) {
          setItems(undefined);
          setLoadErrorKey(errorCodeOf(error));
        }
      } finally {
        if (seq === seqRef.current && !silent) setLoading(false);
      }
    },
    [enabled, request],
  );

  React.useEffect(() => {
    if (!enabled) {
      setItems(undefined);
      setLoading(false);
      setLoadErrorKey(null);
      setActionErrorKey(null);
      return;
    }
    void load(false);
  }, [enabled, load]);

  const claim = async (stage: StageItem) => {
    if (!enabled || lockRef.current) return;
    lockRef.current = true;
    setClaimingNo(stage.stageNo);
    setActionErrorKey(null);
    try {
      const res = await request<StageClaimResponse>(
        API_PATHS.stageClaim.replace(':no', String(stage.stageNo)),
        { method: 'POST' },
      );
      setItems((prev) =>
        prev ? prev.map((item) => (item.stageNo === res.stage.stageNo ? res.stage : item)) : prev,
      );
      notifyPointsChanged();
      toast(t('stages.claimSuccess', { hp: res.granted.hp, xp: res.granted.xp }), 'success');
    } catch (error) {
      setActionErrorKey(errorMessageKey(error));
      void load(true);
    } finally {
      lockRef.current = false;
      setClaimingNo(null);
    }
  };

  if (!enabled) {
    return (
      <div className="page-enter min-w-0">
        <PageHeader title={t('stages.title')} />
        <Card>
          <CardContent className="py-8 text-center text-[13px] text-muted-foreground">
            {t('stages.unavailable')}
          </CardContent>
        </Card>
      </div>
    );
  }

  const list = items ?? [];
  const clearedCount = list.filter((item) => item.cleared).length;

  return (
    <div className="page-enter min-w-0">
      <PageHeader
        title={t('stages.title')}
        subtitle={t('stages.subtitle')}
        action={
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={t('common.refresh')}
            disabled={loading}
            onClick={() => void load(false)}
          >
            <RefreshCw aria-hidden="true" />
          </Button>
        }
      />

      {actionErrorKey && (
        <p
          role="alert"
          data-testid="stages-error"
          className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
        >
          {t(actionErrorKey)}
        </p>
      )}

      {loading && items === undefined && (
        <div className="space-y-2.5" aria-busy="true" aria-label={t('stages.loading')}>
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} className="h-32 rounded-2xl" />
          ))}
        </div>
      )}

      {!loading && loadErrorKey && items === undefined && (
        <InlineError code={loadErrorKey} onRetry={() => void load(false)} />
      )}

      {items !== undefined && (
        <>
          <p className="mb-3 inline-flex items-center rounded-full bg-accent px-3 py-1.5 text-[12.5px] font-semibold text-accent-foreground tabular-nums" data-testid="stages-summary">
            {t('stages.summary', { cleared: clearedCount, total: list.length })}
          </p>
          {list.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-[13px] text-muted-foreground">
                {t('stages.empty')}
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {list.map((stage) => {
                const nameText = i18n.exists(stage.nameKey) ? t(stage.nameKey) : stage.code;
                const descText = i18n.exists(stage.descriptionKey) ? t(stage.descriptionKey) : '';
                const ruleText = i18n.exists(stage.rule.summaryKey) ? t(stage.rule.summaryKey) : '';
                const locked = !stage.unlocked;
                const exhausted = stage.playsRemainingToday <= 0;
                return (
                  <Card
                    key={stage.stageNo}
                    data-testid={`stage-card-${stage.stageNo}`}
                    className={locked ? 'opacity-75' : undefined}
                  >
                    <CardContent className="space-y-3 pt-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-3">
                          <span
                            className={
                              locked
                                ? 'inline-flex size-10 shrink-0 items-center justify-center rounded-[13px] bg-secondary text-[13px] font-bold text-muted-foreground tabular-nums'
                                : stage.cleared
                                  ? 'bg-grad-success inline-flex size-10 shrink-0 items-center justify-center rounded-[13px] text-[13px] font-bold text-white tabular-nums ring-1 ring-white/25 ring-inset'
                                  : 'bg-grad-brand inline-flex size-10 shrink-0 items-center justify-center rounded-[13px] text-[13px] font-bold text-white tabular-nums ring-1 ring-white/25 ring-inset'
                            }
                          >
                            {stage.stageNo}
                          </span>
                          <div className="min-w-0">
                            <h2 className="text-[15px] font-semibold break-words">{nameText}</h2>
                            {descText ? (
                              <p className="mt-0.5 text-[12.5px] text-muted-foreground">{descText}</p>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {locked ? (
                            <Badge variant="outline">
                              <Lock className="size-3" aria-hidden="true" />
                              {t('stages.locked')}
                            </Badge>
                          ) : stage.cleared ? (
                            <Badge variant="success">
                              <CheckCircle2 className="size-3" aria-hidden="true" />
                              {t('stages.cleared')}
                            </Badge>
                          ) : (
                            <Badge variant="secondary">{t('stages.unlocked')}</Badge>
                          )}
                          {stage.claimed ? <Badge variant="outline">{t('stages.claimed')}</Badge> : null}
                        </div>
                      </div>

                      {ruleText ? <p className="text-[12.5px] leading-relaxed">{ruleText}</p> : null}

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
                        <span>{t('stages.version', { version: stage.rulesVersion })}</span>
                        <span>{t('stages.reward', { hp: stage.rewardHp, xp: stage.rewardXp })}</span>
                        <span>
                          {t('stages.dailyLimit', {
                            max: stage.dailyPlayLimit,
                            used: stage.playsToday,
                            remaining: stage.playsRemainingToday,
                          })}
                        </span>
                        {stage.bestRoll !== null ? (
                          <span>{t('stages.bestRoll', { roll: stage.bestRoll })}</span>
                        ) : null}
                      </div>

                      {locked ? (
                        <p className="text-[12.5px] text-muted-foreground" data-testid={`stage-locked-${stage.stageNo}`}>
                          <Lock className="mr-1 inline size-3.5" aria-hidden="true" />
                          {t('stages.lockedHint')}
                        </p>
                      ) : exhausted ? (
                        <p className="text-[12.5px] text-warning" data-testid={`stage-exhausted-${stage.stageNo}`}>
                          <Clock className="mr-1 inline size-3.5" aria-hidden="true" />
                          {t('stages.dailyLimitReached')}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-2">
                        {locked ? (
                          <Button type="button" disabled>
                            <Lock aria-hidden="true" />
                            {t('stages.locked')}
                          </Button>
                        ) : (
                          <Button asChild>
                            <Link to={`/stages/${stage.stageNo}`} data-testid={`stage-enter-${stage.stageNo}`}>
                              {t('stages.enter')}
                              <ChevronRight aria-hidden="true" />
                            </Link>
                          </Button>
                        )}
                        {stage.cleared && !stage.claimed ? (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={claimingNo !== null}
                            onClick={() => void claim(stage)}
                          >
                            {t(claimingNo === stage.stageNo ? 'stages.claiming' : 'stages.claim')}
                          </Button>
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * V1.0 M4-F08：哈希闯关挑战页（/stages/:no）。
 * 流程：读取关卡规则（规则版本/选项来自 API）→ POST play → 结果 → /verify 复算 → 分享 / 领取固定 HP·XP。
 */
export function StageChallengePage() {
  const { no = '' } = useParams();
  const stageNo = Number(no);
  const validNo = Number.isInteger(stageNo) && stageNo >= 1;
  const { t, i18n } = useTranslation();
  const { request, invite } = useAuth();
  const flags = useFeatureFlags();
  const { toast } = useToast();
  const enabled = flags.enabled(STAGES_FLAG);

  const [stages, setStages] = React.useState<StageItem[] | undefined>(undefined);
  const [stage, setStage] = React.useState<StageItem | undefined>(undefined);
  const [loading, setLoading] = React.useState(false);
  const [loadErrorKey, setLoadErrorKey] = React.useState<string | null>(null);
  const [notFound, setNotFound] = React.useState(false);
  const [play, setPlay] = React.useState<StagePlayItem | undefined>(undefined);
  const [verification, setVerification] = React.useState<StageVerificationResponse | undefined>(undefined);
  const [verifyLoading, setVerifyLoading] = React.useState(false);
  const [verifyError, setVerifyError] = React.useState(false);
  const [errorKey, setErrorKey] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [claiming, setClaiming] = React.useState(false);
  const [pendingRetry, setPendingRetry] = React.useState(false);
  const lockRef = React.useRef(false);
  const pendingRef = React.useRef<StagePlayRequest | null>(null);
  const seqRef = React.useRef(0);
  const verifySeqRef = React.useRef(0);

  const loadStage = React.useCallback(
    async (silent = false): Promise<void> => {
      if (!enabled || !validNo) return;
      const seq = ++seqRef.current;
      if (!silent) {
        setLoading(true);
        setLoadErrorKey(null);
        setNotFound(false);
      }
      try {
        const res = await request<StagesResponse>(API_PATHS.stages);
        if (seq !== seqRef.current) return;
        const sorted = [...res.items].sort((a, b) => a.stageNo - b.stageNo);
        const found = sorted.find((item) => item.stageNo === stageNo);
        setStages(sorted);
        setStage(found);
        setNotFound(!found);
        setLoadErrorKey(null);
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (!silent) {
          setStage(undefined);
          setLoadErrorKey(errorCodeOf(error));
        }
      } finally {
        if (seq === seqRef.current && !silent) setLoading(false);
      }
    },
    [enabled, request, stageNo, validNo],
  );

  React.useEffect(() => {
    if (!enabled || !validNo) {
      setStages(undefined);
      setStage(undefined);
      setLoading(false);
      setLoadErrorKey(null);
      setNotFound(false);
      setErrorKey(null);
      setPlay(undefined);
      setVerification(undefined);
      setPendingRetry(false);
      pendingRef.current = null;
      return;
    }
    setPlay(undefined);
    setVerification(undefined);
    setVerifyError(false);
    setErrorKey(null);
    setPendingRetry(false);
    pendingRef.current = null;
    void loadStage(false);
  }, [enabled, validNo, loadStage]);

  const verifyPlay = React.useCallback(
    async (playId: string): Promise<void> => {
      const seq = ++verifySeqRef.current;
      setVerifyLoading(true);
      setVerifyError(false);
      setVerification(undefined);
      try {
        const res = await request<StageVerificationResponse>(
          API_PATHS.stagePlayVerify.replace(':id', encodeURIComponent(playId)),
        );
        if (seq !== verifySeqRef.current) return;
        setVerification(res);
      } catch {
        if (seq !== verifySeqRef.current) return;
        setVerifyError(true);
      } finally {
        if (seq === verifySeqRef.current) setVerifyLoading(false);
      }
    },
    [request],
  );

  const playStage = async () => {
    if (!enabled || !stage || lockRef.current) return;
    lockRef.current = true;
    setBusy(true);
    setErrorKey(null);
    // 网络/5xx 等不确定响应：保留同一 idempotencyKey 与请求体原样重试，避免重复挑战/占次数。
    pendingRef.current ??= { idempotencyKey: crypto.randomUUID() };
    try {
      const res = await request<StagePlayResponse>(
        API_PATHS.stagePlay.replace(':no', String(stage.stageNo)),
        { method: 'POST', body: pendingRef.current },
      );
      pendingRef.current = null;
      setPendingRetry(false);
      setPlay(res.play);
      setStage(res.stage);
      setStages((prev) =>
        prev ? prev.map((item) => (item.stageNo === res.stage.stageNo ? res.stage : item)) : prev,
      );
      void verifyPlay(res.play.id);
    } catch (error) {
      setErrorKey(errorMessageKey(error));
      if (isApiError(error) && error.status >= 400 && error.status < 500) {
        pendingRef.current = null;
        setPendingRetry(false);
        // 锁定/限次/关卡变化等：回读真实关卡状态（顺序解锁与每日次数以服务端为准）。
        void loadStage(true);
      } else {
        setPendingRetry(true);
      }
    } finally {
      lockRef.current = false;
      setBusy(false);
    }
  };

  const claimStage = async () => {
    if (!enabled || !stage || lockRef.current) return;
    lockRef.current = true;
    setClaiming(true);
    setErrorKey(null);
    try {
      const res = await request<StageClaimResponse>(
        API_PATHS.stageClaim.replace(':no', String(stage.stageNo)),
        { method: 'POST' },
      );
      setStage(res.stage);
      setStages((prev) =>
        prev ? prev.map((item) => (item.stageNo === res.stage.stageNo ? res.stage : item)) : prev,
      );
      notifyPointsChanged();
      toast(t('stages.claimSuccess', { hp: res.granted.hp, xp: res.granted.xp }), 'success');
    } catch (error) {
      setErrorKey(errorMessageKey(error));
      void loadStage(true);
    } finally {
      lockRef.current = false;
      setClaiming(false);
    }
  };

  if (!enabled) {
    return (
      <div className="page-enter min-w-0">
        <PageHeader title={t('stages.title')} />
        <Card>
          <CardContent className="py-8 text-center text-[13px] text-muted-foreground">
            {t('stages.unavailable')}
          </CardContent>
        </Card>
      </div>
    );
  }

  const backLink = (
    <Link to="/stages" className="text-[13px] text-primary">
      {t('stages.back')}
    </Link>
  );

  if (!validNo || notFound) {
    return (
      <div className="page-enter min-w-0">
        <PageHeader title={t('stages.title')} />
        <Card>
          <CardContent className="space-y-3 py-8 text-center text-[13px] text-muted-foreground">
            <p>{t('stages.notFound')}</p>
            {backLink}
          </CardContent>
        </Card>
      </div>
    );
  }

  if (loading && !stage) {
    return (
      <div className="page-enter min-w-0">
        <PageHeader title={t('stages.title')} />
        <Skeleton className="h-48 rounded-2xl" />
      </div>
    );
  }

  if (loadErrorKey && !stage) {
    return (
      <div className="page-enter min-w-0">
        <PageHeader title={t('stages.title')} />
        <InlineError code={loadErrorKey} onRetry={() => void loadStage(false)} />
      </div>
    );
  }

  if (!stage) {
    return (
      <div className="page-enter min-w-0">
        <PageHeader title={t('stages.title')} />
        <Card>
          <CardContent className="space-y-3 py-8 text-center text-[13px] text-muted-foreground">
            <p>{t('stages.loading')}</p>
            {backLink}
          </CardContent>
        </Card>
      </div>
    );
  }

  const nameText = i18n.exists(stage.nameKey) ? t(stage.nameKey) : stage.code;
  const descText = i18n.exists(stage.descriptionKey) ? t(stage.descriptionKey) : '';
  const ruleText = i18n.exists(stage.rule.summaryKey) ? t(stage.rule.summaryKey) : '';
  const locked = !stage.unlocked;
  const exhausted = stage.playsRemainingToday <= 0;
  const targetText = optionLabel(t, i18n, stage.rule.target);
  const shareLink = invite?.link ?? `${window.location.origin}/stages`;
  const handleShare = () => {
    if (!play) return;
    openTelegramShare(
      buildTelegramShareUrl(
        shareLink,
        t('stages.shareText', {
          stage: nameText,
          roll: play.roll,
          result: t(play.hit ? 'stages.hit' : 'stages.miss'),
          version: play.rulesVersion,
        }),
      ),
    );
  };
  const nextStage = stages?.find((item) => item.stageNo === stage.stageNo + 1);

  return (
    <div className="page-enter min-w-0">
      <PageHeader title={t('stages.challengeTitle', { no: stage.stageNo })} subtitle={nameText} />
      <div className="mb-4">{backLink}</div>

      {errorKey && (
        <p
          role="alert"
          data-testid="stage-error"
          className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
        >
          {t(errorKey)}
        </p>
      )}

      <div className="space-y-4">
        <Card data-testid="stage-rule-card">
          <CardHeader className="pb-2">
            <CardTitle>{t('stages.ruleTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {descText ? <p className="text-[13px] leading-relaxed">{descText}</p> : null}
            {ruleText ? <p className="text-[13px] leading-relaxed">{ruleText}</p> : null}
            <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-[12.5px] sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-muted-foreground">{t('stages.targetLabel')}</dt>
                <dd className="font-medium" data-testid="stage-target">
                  {targetText}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-muted-foreground">{t('stages.version', { version: stage.rulesVersion })}</dt>
                <dd className="font-medium">
                  {t('stages.reward', { hp: stage.rewardHp, xp: stage.rewardXp })}
                </dd>
              </div>
              <div className="min-w-0 sm:col-span-2">
                <dt className="text-muted-foreground">{t('stages.derivation')}</dt>
                <dd className="font-mono text-[11.5px] break-all">{stage.rule.derivation}</dd>
              </div>
            </dl>
            <div>
              <div className="mb-1 text-[12px] text-muted-foreground">{t('stages.options')}</div>
              <div className="flex flex-wrap gap-1.5" data-testid="stage-options">
                {stage.rule.options.map((option) => {
                  const label = optionLabel(t, i18n, option);
                  const isTarget = option === stage.rule.target;
                  return (
                    <Badge
                      key={option}
                      variant={isTarget ? 'success' : 'outline'}
                      data-testid={`stage-option-${option}`}
                      data-target={isTarget ? 'true' : 'false'}
                    >
                      {label}
                    </Badge>
                  );
                })}
              </div>
            </div>
            <p className="text-[12px] text-muted-foreground">
              {t('stages.dailyLimit', {
                max: stage.dailyPlayLimit,
                used: stage.playsToday,
                remaining: stage.playsRemainingToday,
              })}
            </p>
            <p className="text-[12px] text-muted-foreground">
              {t('stages.dailyHint', { max: stage.dailyPlayLimit })}
            </p>
            {stage.cleared && stage.clearedAt ? (
              <p className="text-[12px] text-success">
                {t('stages.clearedAt', { time: formatDateTime(stage.clearedAt, i18n.language) })}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card data-testid="stage-commitment">
          <CardHeader className="pb-2">
            <CardTitle>{t('stages.commitmentTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {play ? (
              <>
                <p className="font-mono text-[12px] break-all">{play.serverSeedHash}</p>
                <CopyButton value={play.serverSeedHash} size="sm" variant="outline">
                  {t('games.copy')}
                </CopyButton>
              </>
            ) : (
              <p className="text-[12.5px] text-muted-foreground">{t('stages.commitmentPending')}</p>
            )}
            <p className="text-[12px] text-muted-foreground">{t('stages.commitmentHelp')}</p>
          </CardContent>
        </Card>

        {pendingRetry ? (
          <p className="rounded-xl bg-warning/12 px-3.5 py-2.5 text-[12.5px] text-warning" role="status">
            {t('stages.pending')}
          </p>
        ) : null}

        {locked ? (
          <p
            role="status"
            data-testid="stage-locked"
            className="rounded-xl bg-secondary/60 px-3.5 py-3 text-[13px] text-muted-foreground"
          >
            <Lock className="mr-1 inline size-4" aria-hidden="true" />
            {t('stages.lockedHint')}
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="flex-1"
              disabled={busy || exhausted || locked}
              data-testid="stage-play-button"
              onClick={() => void playStage()}
            >
              {t(busy ? 'stages.starting' : pendingRetry ? 'common.retry' : play ? 'stages.again' : 'stages.start')}
            </Button>
          </div>
        )}
        {!locked && exhausted ? (
          <p className="text-[12.5px] text-warning" data-testid="stage-exhausted">
            {t('stages.dailyLimitReached')}
          </p>
        ) : null}

        {stage.cleared && !stage.claimed ? (
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={claiming}
            data-testid="stage-claim"
            onClick={() => void claimStage()}
          >
            {t(claiming ? 'stages.claiming' : 'stages.claim')} ·{' '}
            {t('stages.reward', { hp: stage.rewardHp, xp: stage.rewardXp })}
          </Button>
        ) : null}
        {stage.claimed ? (
          <p className="text-[12.5px] text-muted-foreground" data-testid="stage-claimed">
            {t('stages.claimed')}
            {stage.claimedAt
              ? ` · ${t('stages.claimedAt', { time: formatDateTime(stage.claimedAt, i18n.language) })}`
              : ''}
          </p>
        ) : null}

        {play ? (
          <Card data-testid="stage-result">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>{t('stages.resultTitle')}</CardTitle>
                <Badge variant={play.hit ? 'success' : 'outline'}>
                  {t(play.hit ? 'stages.hit' : 'stages.miss')}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="text-4xl font-bold tabular-nums" data-testid="stage-roll">
                {t('stages.roll')} {play.roll}
              </div>
              <dl className="space-y-2 text-[12.5px]">
                <div>
                  <dt className="text-muted-foreground">{t('stages.outcome')}</dt>
                  <dd className="font-medium">
                    {optionLabel(t, i18n, play.outcome)} · {t('stages.targetLabel')} {targetText}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t('stages.serverSeedHash')}</dt>
                  <dd className="font-mono break-all">{play.serverSeedHash}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t('stages.serverSeed')}</dt>
                  <dd className="font-mono break-all">{play.serverSeed}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t('stages.clientSeed')}</dt>
                  <dd className="font-mono break-all">{play.clientSeed}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t('stages.nonce')}</dt>
                  <dd className="font-mono tabular-nums">{play.nonce}</dd>
                </div>
              </dl>
              <Button type="button" variant="outline" size="sm" onClick={handleShare}>
                {t('stages.share')}
              </Button>
            </CardContent>
          </Card>
        ) : null}

        {play ? (
          <Card data-testid="stage-verify">
            <CardHeader className="pb-2">
              <CardTitle>{t('stages.verifyTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-[13px]">
              {verifyLoading ? (
                <p className="text-muted-foreground">{t('stages.verifyPending')}</p>
              ) : verifyError ? (
                <p role="alert" className="text-destructive">
                  {t('stages.verifyError')}
                </p>
              ) : verification ? (
                <>
                  <p className={verification.valid ? 'font-semibold text-success' : 'font-semibold text-destructive'}>
                    {t(verification.valid ? 'stages.verifyValid' : 'stages.verifyInvalid')}
                  </p>
                  <ul className="space-y-1">
                    <li>
                      {t('stages.hashCheck')} {verification.hashMatches ? '✓' : '✗'}
                    </li>
                    <li>
                      {t('stages.rollCheck')} {verification.rollMatches ? '✓' : '✗'}
                    </li>
                    <li>
                      {t('stages.outcomeCheck')} {verification.outcomeMatches ? '✓' : '✗'}
                    </li>
                    <li>
                      {t('stages.hitCheck')} {verification.hitMatches ? '✓' : '✗'}
                    </li>
                  </ul>
                </>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {play?.hit && nextStage?.unlocked ? (
          <Button asChild variant="outline" className="w-full">
            <Link to={`/stages/${nextStage.stageNo}`}>{t('stages.nextStage')}</Link>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
