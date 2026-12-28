import {
  API_PATHS,
  type AuthDevRequest,
  type AuthTelegramResponse,
} from '@hash-play/shared-types';
import { apiRequest } from './api';

/** 仅 Vite dev server 提供的本地代签端点（见 apps/web/dev/devSignPlugin.ts）；构建产物中不存在 */
export const DEV_SIGN_PATH = '/__dev/sign';

/**
 * 探测 dev 登录是否可用：
 * 未开启时 /api/auth/dev 路由不存在 → 404；开启时空 body 会因 zod 校验返回 400 VALIDATION_ERROR。
 * 只返回布尔值，不向用户暴露任何开关细节。
 */
export async function probeDevAuth(): Promise<boolean> {
  try {
    const res = await fetch(API_PATHS.authDev, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: '{}',
      credentials: 'same-origin',
    });
    return res.status === 400;
  } catch {
    return false;
  }
}

export interface DevSignature {
  timestamp: number;
  signature: string;
}

export async function requestDevSignature(telegramId: number): Promise<DevSignature | null> {
  try {
    const res = await fetch(`${DEV_SIGN_PATH}?telegramId=${encodeURIComponent(String(telegramId))}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<DevSignature>;
    if (typeof data.timestamp !== 'number' || typeof data.signature !== 'string') return null;
    return { timestamp: data.timestamp, signature: data.signature };
  } catch {
    return null;
  }
}

export interface DevLoginInput {
  telegramId: number;
  username?: string;
  firstName?: string;
  ref?: string;
  timestamp: number;
  signature: string;
}

export function submitDevLogin(input: DevLoginInput): Promise<AuthTelegramResponse> {
  const payload: AuthDevRequest = {
    telegramId: input.telegramId,
    timestamp: input.timestamp,
    signature: input.signature,
  };
  if (input.username?.trim()) payload.username = input.username.trim();
  if (input.firstName?.trim()) payload.firstName = input.firstName.trim();
  if (input.ref) payload.ref = input.ref;
  return apiRequest<AuthTelegramResponse>(API_PATHS.authDev, { method: 'POST', body: payload });
}
