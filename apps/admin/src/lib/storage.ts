import type { AdminSessionInfo } from '@hash-play/shared-types';

/**
 * 管理员会话独立存储：与用户 token（hp_user_token）使用完全不同的 key，互不混用。
 * 只存 sessionStorage，关闭标签页即失效。
 */
export const ADMIN_TOKEN_KEY = 'hp_admin_token';
export const ADMIN_INFO_KEY = 'hp_admin_info';

export interface StoredAdminSession {
  token: string;
  admin: AdminSessionInfo;
  expiresAt: string | null;
}

function safeParseAdmin(raw: string | null): AdminSessionInfo | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AdminSessionInfo>;
    if (
      parsed &&
      typeof parsed.id === 'string' &&
      typeof parsed.username === 'string' &&
      (parsed.role === 'super_admin' || parsed.role === 'operator' || parsed.role === 'viewer')
    ) {
      return { id: parsed.id, username: parsed.username, role: parsed.role };
    }
    return null;
  } catch {
    return null;
  }
}

export function getStoredAdminSession(): StoredAdminSession | null {
  try {
    const token = window.sessionStorage.getItem(ADMIN_TOKEN_KEY);
    const admin = safeParseAdmin(window.sessionStorage.getItem(ADMIN_INFO_KEY));
    if (!token || !admin) return null;
    return { token, admin, expiresAt: null };
  } catch {
    return null;
  }
}

export function setStoredAdminSession(session: StoredAdminSession): void {
  try {
    window.sessionStorage.setItem(ADMIN_TOKEN_KEY, session.token);
    window.sessionStorage.setItem(ADMIN_INFO_KEY, JSON.stringify(session.admin));
  } catch {
    /* sessionStorage 不可用时仅保留内存态 */
  }
}

export function clearStoredAdminSession(): void {
  try {
    window.sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    window.sessionStorage.removeItem(ADMIN_INFO_KEY);
  } catch {
    /* ignore */
  }
}
