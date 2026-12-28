import { extractRefFromSearch, normalizeInviteCodeInput } from './utils';

/**
 * 邀请 ref 只保存在内存里（不写 localStorage / URL 持久化）：
 * 打开小程序时从 URL ?ref=XXXX 捕获，登录时随 POST /api/auth/telegram 的 ref 字段提交一次。
 */
let pendingRef: string | null = null;

export function captureRefFromSearch(search: string): string | null {
  const ref = extractRefFromSearch(search);
  if (ref) pendingRef = ref;
  return pendingRef;
}

export function getPendingRef(): string | null {
  return pendingRef;
}

export function setPendingRef(raw: string | null | undefined): string | null {
  pendingRef = normalizeInviteCodeInput(raw);
  return pendingRef;
}

export function clearPendingRef(): void {
  pendingRef = null;
}
