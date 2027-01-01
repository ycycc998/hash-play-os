import {
  API_PATHS,
  type SeasonEffectiveStatus,
  type SeasonMetric,
  type SeasonStatus,
} from '@hash-play/shared-types';

/** 后台展示统一使用 UTC+7（与后端 POINT_PERIOD_TIMEZONE 一致） */
export const ADMIN_V11_TIMEZONE = 'Asia/Phnom_Penh';
export const ADMIN_V11_OFFSET = '+07:00';

export const SEASON_STATUS_LABELS: Record<SeasonStatus, string> = {
  draft: '草稿',
  active: '进行中',
  ended: '已结束',
};

export const SEASON_STATUS_BADGE: Record<SeasonStatus, 'secondary' | 'success' | 'outline'> = {
  draft: 'secondary',
  active: 'success',
  ended: 'outline',
};

export const SEASON_EFFECTIVE_STATUS_LABELS: Record<SeasonEffectiveStatus, string> = {
  upcoming: '未开始',
  active: '进行中',
  ended: '已结束',
};

export const SEASON_METRIC_LABELS: Record<SeasonMetric, string> = {
  game_rounds: '免费挑战局数',
  daily_signin: '每日签到天数',
  puzzle_solved: '每日解谜成功数',
  duel_revealed: '好友对战揭示数',
  explore_activity: '团队/闯关/宝箱参与数',
};

export function adminSeasonPath(id: string): string {
  return API_PATHS.adminSeason.replace(':id', encodeURIComponent(id));
}

export function adminSeasonPublishPath(id: string): string {
  return API_PATHS.adminSeasonPublish.replace(':id', encodeURIComponent(id));
}

export function adminSeasonEndPath(id: string): string {
  return API_PATHS.adminSeasonEnd.replace(':id', encodeURIComponent(id));
}

/** 以 UTC+7 展示日期时间（YYYY-MM-DD HH:mm） */
export function formatUtc7DateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: ADMIN_V11_TIMEZONE,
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

/** ISO → `<input type="datetime-local">` 值（按 UTC+7 展示，YYYY-MM-DDTHH:mm） */
export function toUtc7InputValue(iso: string | null | undefined): string {
  const formatted = formatUtc7DateTime(iso);
  if (formatted === '—') return '';
  return formatted.replace(' ', 'T');
}

const LOCAL_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** `<input type="datetime-local">` 值（按 UTC+7 解释）→ 带时区的 ISO 8601 UTC 字符串；非法返回 null */
export function fromUtc7InputValue(value: string): string | null {
  const trimmed = value.trim();
  if (!LOCAL_DATETIME_RE.test(trimmed)) return null;
  const date = new Date(`${trimmed}:00${ADMIN_V11_OFFSET}`);
  if (Number.isNaN(date.getTime())) return null;
  // 拒绝 2026-13-40 之类被自动进位的伪日期
  const check = toUtc7InputValue(date.toISOString());
  if (check !== trimmed) return null;
  return date.toISOString();
}

export function seasonDurationDays(startsAtIso: string, endsAtIso: string): number | null {
  const start = Date.parse(startsAtIso);
  const end = Date.parse(endsAtIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return (end - start) / (24 * 60 * 60 * 1000);
}
