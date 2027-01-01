import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  STREAK_BONUS,
  type ClaimTaskResponse,
  type StreakStatusResponse,
  type TasksResponse,
} from '@hash-play/shared-types';
import { Check, ChevronRight, Clock, Flame, Gift } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@web/components/ui/dialog';
import { Button } from '@web/components/ui/button';
import { Skeleton } from '@web/components/ui/skeleton';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { errorMessageKey } from '@web/lib/errors';
import { notifyPointsChanged } from '@web/lib/points';
import { cn } from '@web/lib/utils';
import { computeStreakCalendar, type StreakDayState } from '@web/lib/v11';

const STREAK_FLAG = 'v11.streak';
const DAILY_SIGNIN_CODE = 'daily_signin';

/**
 * V1.1 M5-F02：首页连签胶囊 + 7 日连签日历 Sheet（受 v11.streak 门禁）。
 * flag 关闭时返回 null，不渲染任何入口、不发任何业务请求；既有每日签到 UI 保持不变。
 */
export function StreakCapsule() {
  const flags = useFeatureFlags();
  if (!flags.enabled(STREAK_FLAG)) return null;
  return <StreakCapsuleInner />;
}

function StreakCapsuleInner() {
  const { t } = useTranslation();
  const { request } = useAuth();
  const { toast } = useToast();

  const [status, setStatus] = React.useState<StreakStatusResponse | undefined>(undefined);
  const [reward, setReward] = React.useState<{ hp: number; xp: number } | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [actionErrorKey, setActionErrorKey] = React.useState<string | null>(null);

  const lockRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async (): Promise<void> => {
    const seq = ++seqRef.current;
    try {
      const [streakRes, tasksRes] = await Promise.all([
        request<StreakStatusResponse>(API_PATHS.streak),
        request<TasksResponse>(API_PATHS.tasks).catch(() => null),
      ]);
      if (seq !== seqRef.current) return;
      setStatus(streakRes);
      setFailed(false);
      const signin = tasksRes?.items?.find((item) => item.code === DAILY_SIGNIN_CODE);
      setReward(signin ? { hp: signin.rewardHp, xp: signin.rewardXp } : null);
    } catch {
      if (seq !== seqRef.current) return;
      setFailed(true);
    }
  }, [request]);

  React.useEffect(() => {
    void load();
    return () => {
      seqRef.current += 1;
    };
  }, [load]);

  const refreshStatus = async (): Promise<StreakStatusResponse | null> => {
    try {
      const fresh = await request<StreakStatusResponse>(API_PATHS.streak);
      setStatus(fresh);
      return fresh;
    } catch {
      return null;
    }
  };

  const claim = async () => {
    if (lockRef.current || !status || status.claimedToday) return;
    lockRef.current = true;
    setBusy(true);
    setActionErrorKey(null);
    const prevStatus = status;
    try {
      const res = await request<ClaimTaskResponse>(
        API_PATHS.taskClaim.replace(':code', encodeURIComponent(DAILY_SIGNIN_CODE)),
        { method: 'POST' },
      );
      notifyPointsChanged();
      toast(t('points.reward', { hp: res.granted.hp, xp: res.granted.xp }), 'success');
      const info = res.streak;
      if (info) {
        if (info.bonusGranted) {
          toast(t('streak.extraToast', { hp: info.bonusHp, xp: info.bonusXp }), 'success');
        }
        if (
          info.currentStreak === 1 &&
          prevStatus.currentStreak === 0 &&
          prevStatus.lastClaimDate !== null
        ) {
          toast(t('streak.reset'), 'info');
        }
      }
      const fresh = await refreshStatus();
      if (!fresh && info) {
        // 回读失败时用领取响应增量更新，保证界面与真实入账一致
        setStatus({
          ...prevStatus,
          currentStreak: info.currentStreak,
          longestStreak: Math.max(prevStatus.longestStreak, info.currentStreak),
          cycleDay: info.cycleDay,
          claimedToday: true,
        });
      }
    } catch (error) {
      setActionErrorKey(errorMessageKey(error));
      await refreshStatus();
    } finally {
      lockRef.current = false;
      setBusy(false);
    }
  };

  if (failed && !status) return null;
  if (!status) {
    return (
      <div data-testid="streak-capsule-loading" aria-busy="true" aria-label={t('streak.title')}>
        <Skeleton className="h-[68px] rounded-[22px]" />
      </div>
    );
  }

  const calendar = computeStreakCalendar(status);

  return (
    <>
      <button
        type="button"
        data-testid="streak-capsule"
        aria-haspopup="dialog"
        onClick={() => {
          setActionErrorKey(null);
          setOpen(true);
        }}
        className="apple-press apple-grouped flex w-full items-center gap-3 p-3.5 text-left hover:border-primary/20 hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="bg-grad-gold inline-flex size-11 shrink-0 items-center justify-center rounded-[14px] text-white shadow-[0_8px_18px_-8px_rgba(217,119,6,0.75)] ring-1 ring-white/25 ring-inset">
          <Flame className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] leading-snug font-semibold tabular-nums">
            {t('streak.days', { count: status.currentStreak })}
          </span>
          <span className="mt-0.5 block text-[12.5px] text-muted-foreground">
            {status.claimedToday
              ? t('streak.claimedToday')
              : `${t('streak.todayHint')} · ${t('streak.cycleDay', { day: status.cycleDay })}`}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogContent aria-describedby="streak-sheet-desc">
          <div data-testid="streak-sheet">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="bg-grad-gold inline-flex size-9 shrink-0 items-center justify-center rounded-[12px] text-white ring-1 ring-white/25 ring-inset">
                <Flame className="size-4" aria-hidden="true" />
              </span>
              {t('streak.sheetTitle')}
            </DialogTitle>
            <DialogDescription id="streak-sheet-desc">{t('streak.subtitle')}</DialogDescription>
          </DialogHeader>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-border/60 bg-[var(--surface-2)] px-3.5 py-2.5">
            <span
              data-testid="streak-sheet-days"
              className="text-[14px] font-semibold tabular-nums"
            >
              {t('streak.days', { count: status.currentStreak })}
            </span>
            <span className="text-[12px] text-muted-foreground tabular-nums">
              {t('streak.longest', { count: status.longestStreak })} ·{' '}
              {t('streak.cycleDay', { day: status.cycleDay })}
            </span>
          </div>

          <ol
            data-testid="streak-calendar"
            className="mt-4 grid grid-cols-7 gap-1.5"
            aria-label={t('streak.sheetTitle')}
          >
            {calendar.days.map((day) => (
              <li
                key={day.day}
                data-testid={`streak-day-${day.day}`}
                data-state={day.state}
                className={cn(
                  'flex min-w-0 flex-col items-center gap-1 rounded-[14px] border px-1 py-2 text-center',
                  day.state === 'today' &&
                    'bg-grad-primary border-transparent text-white shadow-[0_8px_18px_-10px_rgba(79,70,229,0.8)]',
                  day.state === 'claimed' && 'border-success/25 bg-success/10 text-foreground',
                  day.state === 'future' && 'border-border bg-secondary/50 text-muted-foreground',
                  day.extra && day.state !== 'today' && 'ring-1 ring-warning/30 ring-inset',
                )}
              >
                <span className="text-[10px] leading-none font-semibold">
                  {t('streak.day', { day: day.day })}
                </span>
                <span
                  className={cn(
                    'inline-flex size-6 items-center justify-center rounded-full',
                    day.state === 'today' && 'bg-white/20',
                    day.state === 'claimed' && 'bg-success/15 text-success',
                    day.state === 'future' && 'bg-secondary text-muted-foreground',
                  )}
                  aria-hidden="true"
                >
                  <DayStateIcon state={day.state} />
                </span>
                <span className="text-[10px] leading-tight font-medium">
                  {t(
                    day.state === 'claimed'
                      ? 'streak.stateClaimed'
                      : day.state === 'today'
                        ? 'streak.stateToday'
                        : 'streak.stateFuture',
                  )}
                </span>
                {reward && (
                  <span className="flex flex-col text-[10px] leading-tight tabular-nums">
                    <span>+{reward.hp} HP</span>
                    <span>+{reward.xp} XP</span>
                  </span>
                )}
                {day.extra && (
                  <span
                    data-testid="streak-day-extra"
                    className={cn(
                      'flex flex-col text-[10px] leading-tight font-semibold tabular-nums',
                      day.state === 'today' ? 'text-white' : 'text-warning',
                    )}
                  >
                    <span>
                      {t('streak.extraTag')} +{STREAK_BONUS.hp} HP
                    </span>
                    <span>+{STREAK_BONUS.xp} XP</span>
                  </span>
                )}
              </li>
            ))}
          </ol>

          <p
            data-testid="streak-bonus-note"
            className="bg-grad-soft mt-3 flex items-center gap-2 rounded-[14px] px-3 py-2 text-[12.5px] font-semibold text-accent-foreground tabular-nums"
          >
            <Gift className="size-4 shrink-0" aria-hidden="true" />
            {t('streak.bonus', { hp: STREAK_BONUS.hp, xp: STREAK_BONUS.xp })}
          </p>

          {calendar.broken && (
            <p
              data-testid="streak-reset-hint"
              className="mt-3 rounded-[14px] bg-warning/10 px-3 py-2 text-[12.5px] leading-relaxed text-warning"
            >
              {t('streak.resetHint')}
            </p>
          )}
          {calendar.newCycle && (
            <p
              data-testid="streak-new-cycle-hint"
              className="mt-3 rounded-[14px] bg-accent px-3 py-2 text-[12.5px] leading-relaxed text-accent-foreground"
            >
              {t('streak.newCycleHint')}
            </p>
          )}

          <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">{t('streak.rule')}</p>

          {actionErrorKey && (
            <p
              role="alert"
              data-testid="streak-error"
              className="mt-3 rounded-[14px] bg-destructive/10 px-3 py-2 text-[13px] font-medium text-destructive"
            >
              {t(actionErrorKey)}
            </p>
          )}

          <div className="mt-4" data-testid="streak-actions">
            {status.claimedToday ? (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled
                data-testid="streak-claim-button"
              >
                <Check aria-hidden="true" />
                {t('streak.claimedToday')}
              </Button>
            ) : (
              <Button
                type="button"
                className="w-full"
                disabled={busy}
                data-testid="streak-claim-button"
                onClick={() => void claim()}
              >
                <Flame aria-hidden="true" />
                {busy ? t('streak.claiming') : t('streak.today')}
              </Button>
            )}
          </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function DayStateIcon({ state }: { state: StreakDayState }) {
  if (state === 'claimed') return <Check className="size-3.5" />;
  if (state === 'today') return <Flame className="size-3.5" />;
  return <Clock className="size-3.5" />;
}
