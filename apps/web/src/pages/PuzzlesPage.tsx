import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  PUZZLE_ANSWER_MAX_LENGTH,
  PUZZLE_MAX_ATTEMPTS,
  type PointsMeResponse,
  type PuzzleItem,
  type PuzzleTodayResponse,
  type SubmitPuzzleResponse,
} from '@hash-play/shared-types';
import { Loader2 } from 'lucide-react';
import { PageHeader } from '@web/components/PageHeader';
import { InlineError } from '@web/components/StatusScreens';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card, CardContent } from '@web/components/ui/card';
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
import { PointsBalance } from '@web/pages/PointsPage';

const PUZZLE_FLAG = 'v10.games.puzzle';

function errorCodeOf(error: unknown): string {
  return isApiError(error) ? error.code : 'UNKNOWN';
}

/**
 * V1.0 M4-F07：每日哈希解谜（受 v10.games.puzzle 门禁）。
 * flag 关闭时不发任何业务请求；响应不含答案/答案哈希，仅展示公开参数与尝试次数。
 */
export function PuzzlesPage() {
  const { t, i18n } = useTranslation();
  const { request } = useAuth();
  const flags = useFeatureFlags();
  const { toast } = useToast();
  const enabled = flags.enabled(PUZZLE_FLAG);

  const [puzzle, setPuzzle] = React.useState<PuzzleItem | null>(null);
  const [points, setPoints] = React.useState<PointsMeResponse>();
  const [loading, setLoading] = React.useState(false);
  const [loadErrorCode, setLoadErrorCode] = React.useState<string | null>(null);
  const [answer, setAnswer] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [actionErrorKey, setActionErrorKey] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<'correct' | 'wrong' | null>(null);
  const busyRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const loadPuzzle = React.useCallback(
    async (silent = false): Promise<void> => {
      if (!enabled) return;
      const seq = ++seqRef.current;
      if (!silent) {
        setLoading(true);
        setLoadErrorCode(null);
      }
      try {
        const res = await request<PuzzleTodayResponse>(API_PATHS.puzzlesToday);
        if (seq !== seqRef.current) return;
        setPuzzle(res.puzzle);
        setLoadErrorCode(null);
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (!silent) {
          setPuzzle(null);
          setLoadErrorCode(errorCodeOf(error));
        }
      } finally {
        if (seq === seqRef.current && !silent) setLoading(false);
      }
    },
    [enabled, request],
  );

  const loadPoints = React.useCallback(async (): Promise<void> => {
    if (!enabled) return;
    try {
      const res = await request<PointsMeResponse>(API_PATHS.pointsMe);
      setPoints(res);
    } catch {
      /* 顶部积分读取失败不阻塞解谜页面；提交成功响应仍会回填积分 */
    }
  }, [enabled, request]);

  React.useEffect(() => {
    if (!enabled) {
      setPuzzle(null);
      setPoints(undefined);
      setLoading(false);
      setLoadErrorCode(null);
      setActionErrorKey(null);
      setFeedback(null);
      return;
    }
    void loadPuzzle(false);
    void loadPoints();
  }, [enabled, loadPuzzle, loadPoints]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!enabled || !puzzle || busyRef.current) return;
    const trimmed = answer.trim();
    if (!/^\d{1,4}$/.test(trimmed)) {
      setActionErrorKey('puzzles.invalidAnswer');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setActionErrorKey(null);
    setFeedback(null);
    try {
      const res = await request<SubmitPuzzleResponse>(
        API_PATHS.puzzleSubmit.replace(':id', encodeURIComponent(puzzle.id)),
        { method: 'POST', body: { answer: trimmed } },
      );
      setPuzzle(res.puzzle);
      if (res.points) setPoints(res.points);
      if (res.correct) {
        setFeedback('correct');
        setAnswer('');
        notifyPointsChanged();
        toast(
          t('puzzles.successToast', {
            hp: res.granted?.hp ?? puzzle.rewardHp,
            xp: res.granted?.xp ?? puzzle.rewardXp,
          }),
          'success',
        );
      } else {
        setFeedback('wrong');
      }
    } catch (error) {
      const code = errorCodeOf(error);
      setActionErrorKey(errorMessageKey(error));
      if (code === 'PUZZLE_ALREADY_SOLVED' || code === 'PUZZLE_ATTEMPTS_EXHAUSTED') {
        // 状态已被服务端判定，重新读取真实进度展示已解开/已用尽，不做乐观假设
        void loadPuzzle(true);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  if (!enabled) {
    return (
      <div className="animate-fade-in">
        <PageHeader title={t('puzzles.title')} />
        <Card>
          <CardContent className="py-8 text-center text-[13px] text-muted-foreground">
            {t('puzzles.unavailable')}
          </CardContent>
        </Card>
      </div>
    );
  }

  const promptText =
    puzzle && i18n.exists(puzzle.promptKey) ? t(puzzle.promptKey) : t('puzzles.promptFallback');
  const difficultyText = puzzle
    ? i18n.exists(`puzzles.difficulty.${puzzle.difficulty}`)
      ? t(`puzzles.difficulty.${puzzle.difficulty}`)
      : puzzle.difficulty
    : '';

  return (
    <div className="animate-fade-in min-w-0">
      <PageHeader title={t('puzzles.title')} subtitle={t('puzzles.subtitle')} />

      <div className="mb-4">{points && <PointsBalance data={points} />}</div>

      {actionErrorKey && (
        <p
          role="alert"
          className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
        >
          {t(actionErrorKey)}
        </p>
      )}

      {feedback === 'correct' && puzzle && (
        <p
          role="status"
          data-testid="puzzle-correct"
          className="mb-4 rounded-xl bg-success/10 px-3.5 py-2.5 text-[13px] text-success"
        >
          {t('puzzles.correctFeedback', { hp: puzzle.rewardHp, xp: puzzle.rewardXp })}
        </p>
      )}
      {feedback === 'wrong' && puzzle && !puzzle.solved && !puzzle.attemptsExhausted && (
        <p
          role="status"
          data-testid="puzzle-wrong"
          className="mb-4 rounded-xl bg-warning/12 px-3.5 py-2.5 text-[13px] text-warning"
        >
          {t('puzzles.wrongFeedback', { remaining: puzzle.attemptsRemaining })}
        </p>
      )}

      {loading && !puzzle && (
        <div className="space-y-2.5" aria-busy="true" aria-label={t('puzzles.loading')}>
          {[0, 1].map((key) => (
            <Skeleton key={key} className="h-[150px] rounded-2xl" />
          ))}
        </div>
      )}

      {!loading && loadErrorCode && (
        <InlineError code={loadErrorCode} onRetry={() => void loadPuzzle(false)} />
      )}

      {!loading && !loadErrorCode && puzzle && (
        <Card data-testid="puzzle-card" className="min-w-0">
          <CardContent className="space-y-4 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">{puzzle.periodKey}</Badge>
              <Badge variant="secondary">{t('puzzles.difficulty.label')}: {difficultyText}</Badge>
              {puzzle.solved ? (
                <Badge variant="success">{t('puzzles.statusSolved')}</Badge>
              ) : puzzle.attemptsExhausted ? (
                <Badge variant="destructive">{t('puzzles.statusExhausted')}</Badge>
              ) : null}
            </div>

            <p className="text-[15px] leading-relaxed font-medium break-words">{promptText}</p>

            <div className="rounded-xl bg-secondary/50 p-3">
              <p className="text-[12.5px] leading-relaxed break-words">
                {t('puzzles.targetHint', {
                  salt: puzzle.params.salt,
                  prefix: puzzle.params.prefix,
                })}
              </p>
              <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1.5 text-[12.5px] sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="text-muted-foreground">{t('puzzles.prefix')}</dt>
                  <dd className="font-mono break-all">{puzzle.params.prefix}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted-foreground">{t('puzzles.salt')}</dt>
                  <dd className="font-mono break-all">{puzzle.params.salt}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted-foreground">{t('puzzles.algorithm')}</dt>
                  <dd className="font-mono break-all">{puzzle.params.algorithm}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted-foreground">{t('puzzles.range')}</dt>
                  <dd className="tabular-nums">
                    {t('puzzles.rangeValue', {
                      min: puzzle.params.rangeMin,
                      max: puzzle.params.rangeMax,
                    })}
                  </dd>
                </div>
              </dl>
            </div>

            <p className="text-[13px] font-medium">
              {t('puzzles.reward', { hp: puzzle.rewardHp, xp: puzzle.rewardXp })}
            </p>
            <p className="text-[12.5px] text-muted-foreground">
              {t('puzzles.attemptsRemaining', {
                remaining: puzzle.attemptsRemaining,
                max: PUZZLE_MAX_ATTEMPTS,
              })}
            </p>

            {puzzle.solved ? (
              <div
                role="status"
                data-testid="puzzle-solved"
                className="rounded-xl bg-success/10 px-3.5 py-3 text-[13px] text-success"
              >
                <p className="font-semibold">{t('puzzles.solvedTitle')}</p>
                <p className="mt-1">
                  {puzzle.solvedAt
                    ? t('puzzles.solvedAt', { time: formatDateTime(puzzle.solvedAt, i18n.language) })
                    : t('puzzles.solvedHint')}
                </p>
              </div>
            ) : puzzle.attemptsExhausted ? (
              <div
                role="status"
                data-testid="puzzle-exhausted"
                className="rounded-xl bg-destructive/10 px-3.5 py-3 text-[13px] text-destructive"
              >
                <p className="font-semibold">{t('puzzles.exhaustedTitle')}</p>
                <p className="mt-1">{t('puzzles.exhaustedHint')}</p>
              </div>
            ) : (
              <form
                className="space-y-2"
                onSubmit={(event) => void handleSubmit(event)}
                noValidate
                data-testid="puzzle-form"
              >
                <Label htmlFor="puzzle-answer">{t('puzzles.answerLabel')}</Label>
                <div className="flex gap-2">
                  <Input
                    id="puzzle-answer"
                    name="answer"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={PUZZLE_ANSWER_MAX_LENGTH}
                    placeholder={t('puzzles.answerPlaceholder')}
                    value={answer}
                    disabled={busy}
                    onChange={(event) => setAnswer(event.target.value)}
                  />
                  <Button type="submit" disabled={busy || !answer.trim()} className="shrink-0">
                    {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                    {t(busy ? 'puzzles.submitting' : 'puzzles.submit')}
                  </Button>
                </div>
                <p className="text-[12px] text-muted-foreground">
                  {t('puzzles.answerHint', { max: PUZZLE_MAX_ATTEMPTS })}
                </p>
              </form>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
