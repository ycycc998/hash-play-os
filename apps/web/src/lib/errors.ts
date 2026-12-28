import { ERROR_CODES } from '@hash-play/shared-types';

/** 前端补充的非后端错误码（网络不可用 / 未识别错误） */
export const CLIENT_ERROR_CODES = ['NETWORK_ERROR', 'UNKNOWN'] as const;

const KNOWN_CODES = new Set<string>([...Object.values(ERROR_CODES), ...CLIENT_ERROR_CODES]);

export function isKnownErrorCode(code: string | null | undefined): code is string {
  return typeof code === 'string' && KNOWN_CODES.has(code);
}

/**
 * 错误码 → i18next key（errors.<CODE>）。
 * 后端 message 是英文调试文案，界面永远不直接展示，只按 code 查文案。
 */
export function errorCodeToI18nKey(code: string | null | undefined): string {
  if (typeof code === 'string' && KNOWN_CODES.has(code)) return `errors.${code}`;
  return 'errors.UNKNOWN';
}

export function errorMessageKey(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return errorCodeToI18nKey((error as { code?: unknown }).code as string | undefined);
  }
  return 'errors.UNKNOWN';
}
