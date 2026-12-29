import { API_PATHS, type CampaignStatus, type FeedbackStatus } from '@hash-play/shared-types';

export const MAX_ANALYTICS_RANGE_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const PHNOM_PENH_OFFSET_MS = 7 * 60 * 60 * 1000;
const CODE_RE = /^[a-z0-9_]{1,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidV05Code(value: string): boolean {
  return CODE_RE.test(value);
}

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function adminTagPath(code: string): string {
  return API_PATHS.adminTag.replace(':code', encodeURIComponent(code));
}

export function adminCampaignPath(code: string): string {
  return API_PATHS.adminCampaign.replace(':code', encodeURIComponent(code));
}

export function adminFeedbackTicketPath(id: string): string {
  return API_PATHS.adminFeedbackTicket.replace(':id', encodeURIComponent(id));
}

/** 按自然日计算区间天数（含首尾）；格式非法返回 NaN */
export function rangeDays(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00.000Z`);
  const b = Date.parse(`${to}T00:00:00.000Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.NaN;
  return Math.round((b - a) / DAY_MS) + 1;
}

/** 前端预校验（与后端同口径）：返回中文错误，没问题返回 null */
export function validateAnalyticsRange(from: string, to: string): string | null {
  if (!from && !to) return null;
  if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && !/^\d{4}-\d{2}-\d{2}$/.test(to))) {
    return '日期格式应为 YYYY-MM-DD';
  }
  if (from && to) {
    const days = rangeDays(from, to);
    if (!Number.isFinite(days)) return '日期格式应为 YYYY-MM-DD';
    if (days < 1) return '开始日期不能晚于结束日期';
    if (days > MAX_ANALYTICS_RANGE_DAYS) return `时间跨度不能超过 ${MAX_ANALYTICS_RANGE_DAYS} 天`;
  }
  return null;
}

/** 把 ISO 时间转成 Asia/Phnom_Penh（UTC+7，固定无夏令时）的 datetime-local 输入值 */
export function phnomPenhInputFromIso(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const shifted = new Date(d.getTime() + PHNOM_PENH_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(
    shifted.getUTCHours(),
  )}:${pad(shifted.getUTCMinutes())}`;
}

/** 把 datetime-local 输入值按 Asia/Phnom_Penh（UTC+7）解释并转成 ISO（UTC 存储） */
export function isoFromPhnomPenhInput(value: string): string | null {
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) return null;
  const withSeconds = trimmed.length === 16 ? `${trimmed}:00` : trimmed;
  const d = new Date(`${withSeconds}+07:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  upcoming: '未开始',
  active: '进行中',
  ended: '已结束',
};

export const CAMPAIGN_STATUS_BADGE: Record<CampaignStatus, 'success' | 'warning' | 'secondary'> = {
  upcoming: 'warning',
  active: 'success',
  ended: 'secondary',
};

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  open: '待处理',
  replied: '已回复',
  closed: '已关闭',
};

export const FEEDBACK_STATUS_BADGE: Record<FeedbackStatus, 'warning' | 'success' | 'secondary'> = {
  open: 'warning',
  replied: 'success',
  closed: 'secondary',
};

export const ANALYTICS_CHANNEL_LABELS: Record<string, string> = {
  telegram: 'Telegram 直接打开',
  share_link: '分享链接',
  direct: '直接输入邀请码',
  unknown: '未知来源',
  unattributed: '未归因',
};

export function analyticsChannelLabel(channel: string): string {
  return ANALYTICS_CHANNEL_LABELS[channel] ?? channel;
}

export function formatRetention(metric: {
  cohortUsers: number;
  retainedUsers: number;
  rate: number;
}): string {
  return `${metric.rate}%（${metric.retainedUsers}/${metric.cohortUsers}）`;
}
