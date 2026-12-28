import { INVITE_CODE_REGEX } from '@hash-play/shared-types';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function intlLocale(lang: string): string {
  return lang.startsWith('zh') ? 'zh-CN' : 'en-US';
}

function toValidDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDateTime(iso: string | null | undefined, lang: string): string {
  const d = toValidDate(iso);
  if (!d) return '—';
  try {
    return new Intl.DateTimeFormat(intlLocale(lang), {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

export function formatDate(iso: string | null | undefined, lang: string): string {
  const d = toValidDate(iso);
  if (!d) return '—';
  try {
    return new Intl.DateTimeFormat(intlLocale(lang), {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function formatNumber(value: number, lang: string, maxFractionDigits = 2): string {
  if (!Number.isFinite(value)) return '0';
  try {
    return new Intl.NumberFormat(intlLocale(lang), { maximumFractionDigits: maxFractionDigits }).format(value);
  } catch {
    return String(value);
  }
}

export function formatPercent(value: number, lang: string): string {
  return `${formatNumber(value, lang, 2)}%`;
}

/** 好友列表/通知里只展示掩码用户名（例如 alice → a***e），不暴露完整用户名 */
export function maskUsername(username: string | null | undefined): string | null {
  if (typeof username !== 'string') return null;
  const s = username.trim();
  if (!s) return null;
  if (s.length <= 1) return '*';
  if (s.length === 2) return `${s[0]}***`;
  return `${s[0]}***${s[s.length - 1]}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return Array.from(parts[0]).slice(0, 2).join('').toUpperCase();
  return (Array.from(parts[0])[0] + Array.from(parts[1])[0]).toUpperCase();
}

export function truncateMiddle(value: string, head = 8, tail = 4): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

/** 规范化邀请码输入：去空格、去掉 ref_ 前缀、转大写，必须为 8 位 [A-Z0-9] */
export function normalizeInviteCodeInput(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  let v = raw.trim();
  if (/^ref_/i.test(v)) v = v.slice(4);
  v = v.toUpperCase();
  return INVITE_CODE_REGEX.test(v) ? v : null;
}

/** 从 URL ?ref=XXXX 提取邀请码（支持 ref_XXXX 形式；无效返回 null） */
export function extractRefFromSearch(search: string): string | null {
  try {
    return normalizeInviteCodeInput(new URLSearchParams(search).get('ref'));
  } catch {
    return null;
  }
}

/** 从后端返回的邀请链接（https://t.me/<bot>?startapp=CODE）里取机器人用户名 */
export function botUsernameFromLink(link: string, fallback = 'hashtoy_bot'): string {
  const match = /t\.me\/([A-Za-z0-9_]{3,64})/i.exec(link);
  return match?.[1] ?? fallback;
}

export function isValidNickname(value: string): boolean {
  const v = value.trim();
  if (v.length < 1 || v.length > 32) return false;
  return !/[\u0000-\u001f\u007f]/.test(v);
}
