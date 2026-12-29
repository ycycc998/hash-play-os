import type { AdminRole, UserStatus } from '@hash-play/shared-types';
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
      second: '2-digit',
    }).format(d);
  } catch {
    return d.toISOString();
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

/** viewer 只读；super_admin / operator 可写（与后端 requireAdminRole('super_admin','operator') 一致） */
export function canWrite(role: AdminRole | null | undefined): boolean {
  return role === 'super_admin' || role === 'operator';
}

/** M4-F01 功能开关：只有 super_admin 能改写或记录批准（operator/viewer 只读）。 */
export function canManageFeatures(role: AdminRole | null | undefined): boolean {
  return role === 'super_admin';
}

export function isUserStatus(value: unknown): value is UserStatus {
  return value === 'active' || value === 'banned';
}

export function truncateMiddle(value: string, head = 8, tail = 4): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

/** 审计日志 meta 序列化（只读展示，空值显示 —） */
export function formatAuditMeta(meta: Record<string, unknown> | null | undefined): string {
  if (!meta || Object.keys(meta).length === 0) return '—';
  try {
    return JSON.stringify(meta, null, 2);
  } catch {
    return String(meta);
  }
}

export function pageCount(total: number, pageSize: number): number {
  if (pageSize <= 0) return 1;
  return Math.max(1, Math.ceil(total / pageSize));
}

export function clampPage(page: number, total: number, pageSize: number): number {
  const pages = pageCount(total, pageSize);
  if (!Number.isFinite(page) || page < 1) return 1;
  return Math.min(Math.floor(page), pages);
}
