import {
  STREAK_BONUS,
  STREAK_CYCLE_DAYS,
  type SeasonEffectiveStatus,
  type StreakStatusResponse,
} from '@hash-play/shared-types';

/** V1.1 统一时间口径（与后端 POINT_PERIOD_TIMEZONE 一致） */
export const V11_TIMEZONE = 'Asia/Phnom_Penh';

/** 以 UTC+7 展示日期时间（YYYY-MM-DD HH:mm，不含时区名，标签里注明 UTC+7） */
export function formatUtc7DateTime(iso: string | null | undefined, _lang?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: V11_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
    return `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}`;
  } catch {
    return iso;
  }
}

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  /** HH:MM:SS（不足两位补零） */
  clock: string;
}

/** 将剩余毫秒拆为天 + HH:MM:SS（负值按 0 处理） */
export function formatCountdown(remainingMs: number): CountdownParts {
  const clamped = Number.isFinite(remainingMs) ? Math.max(0, Math.ceil(remainingMs / 1000)) : 0;
  const days = Math.floor(clamped / 86400);
  const hours = Math.floor((clamped % 86400) / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return { days, hours, minutes, seconds, clock: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` };
}

/**
 * 服务端时钟偏移：倒计时一律以 `endsAt - serverTime` 为基准，再叠加本地流逝时间，
 * 不信任客户端系统时间（避免本地时钟偏差导致倒计时错误）。
 */
export function serverNowFrom(
  serverTimeIso: string,
  receivedAtMs: number,
  nowMs: number,
): number {
  const serverMs = Date.parse(serverTimeIso);
  if (!Number.isFinite(serverMs)) return nowMs;
  return serverMs + Math.max(0, nowMs - receivedAtMs);
}

export function effectiveSeasonStatusLabelKey(status: SeasonEffectiveStatus): string {
  if (status === 'active') return 'seasons.active';
  if (status === 'ended') return 'seasons.ended';
  return 'seasons.upcoming';
}

export type StreakDayState = 'claimed' | 'today' | 'future';

export interface StreakCalendarDay {
  day: number;
  state: StreakDayState;
  /** 第 7 日固定额外奖励标注 */
  extra: boolean;
}

export interface StreakCalendar {
  days: StreakCalendarDay[];
  /** 上一轮 7 日已完成、今日开始新一轮（cycleDay===7 且今日未领） */
  newCycle: boolean;
  /** 曾经签到但上次签到已中断（currentStreak===0 且 lastClaimDate 非空） */
  broken: boolean;
}

/**
 * 7 日连签日历三态（严格对齐 API_SPEC / Agent 02 交接）：
 * - claimedToday：第 1..cycleDay 日为已领取，其余为未来；
 * - 未领取且 currentStreak>0：第 1..cycleDay 日为已领取，下一天为「今日可领」；
 *   cycleDay===7 时下一天是新循环第 1 日（第 1 日标为今日可领，第 2..7 日仍为上一轮已领）；
 * - currentStreak===0：7 日全空，第 1 日为今日可领。
 */
export function computeStreakCalendar(
  status: Pick<StreakStatusResponse, 'currentStreak' | 'cycleDay' | 'claimedToday' | 'lastClaimDate'>,
): StreakCalendar {
  const cycleDay = Math.min(STREAK_CYCLE_DAYS, Math.max(1, Math.floor(status.cycleDay) || 1));
  const broken = status.currentStreak === 0 && status.lastClaimDate !== null;
  const newCycle = !status.claimedToday && status.currentStreak > 0 && cycleDay === STREAK_CYCLE_DAYS;
  const days: StreakCalendarDay[] = [];
  for (let day = 1; day <= STREAK_CYCLE_DAYS; day += 1) {
    let state: StreakDayState;
    if (status.claimedToday) {
      state = day <= cycleDay ? 'claimed' : 'future';
    } else if (status.currentStreak > 0) {
      if (cycleDay === STREAK_CYCLE_DAYS) {
        // 上一轮已完整领取；今天开启新循环第 1 日
        state = day === 1 ? 'today' : day <= cycleDay ? 'claimed' : 'future';
      } else if (day <= cycleDay) {
        state = 'claimed';
      } else if (day === cycleDay + 1) {
        state = 'today';
      } else {
        state = 'future';
      }
    } else {
      state = day === 1 ? 'today' : 'future';
    }
    days.push({ day, state, extra: day === STREAK_BONUS.day });
  }
  return { days, newCycle, broken };
}

export interface SeasonProgressSummary {
  completed: number;
  total: number;
  claimed: number;
}

export function countSeasonProgress(
  tasks: Array<{ completed: boolean; claimed: boolean }>,
): SeasonProgressSummary {
  let completed = 0;
  let claimed = 0;
  for (const task of tasks) {
    if (task.completed) completed += 1;
    if (task.claimed) claimed += 1;
  }
  return { completed, total: tasks.length, claimed };
}
