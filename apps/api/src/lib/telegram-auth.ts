import { ERROR_CODES, type ErrorCode } from '@hash-play/shared-types';
import { hmacSha256, hmacSha256Hex, timingSafeEqualHex } from './crypto';

export interface TelegramUserProfile {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  language_code?: string;
}

export class InitDataError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'InitDataError';
    this.code = code;
  }
}

/**
 * Telegram Mini Apps initData 服务端校验
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 *
 * secret_key = HMAC_SHA256(key="WebAppData", msg=bot_token)
 * hash       = HMAC_SHA256(key=secret_key, msg=data_check_string)
 */
export function validateInitData(
  initData: string,
  botToken: string,
  opts: { maxAgeSeconds?: number; now?: number } = {},
): { user: TelegramUserProfile; authDate: number; startParam?: string; chatType?: string } {
  const maxAge = opts.maxAgeSeconds ?? 3600;
  const nowSec = Math.floor((opts.now ?? Date.now()) / 1000);

  if (!initData || typeof initData !== 'string' || !botToken) {
    throw new InitDataError(ERROR_CODES.INVALID_INIT_DATA, 'Missing initData or bot token');
  }
  if (initData.length > 8192) {
    throw new InitDataError(ERROR_CODES.INVALID_INIT_DATA, 'initData too large');
  }

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(initData);
  } catch {
    throw new InitDataError(ERROR_CODES.INVALID_INIT_DATA, 'Malformed initData');
  }

  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) {
    throw new InitDataError(ERROR_CODES.INVALID_INIT_DATA, 'Missing or malformed hash');
  }

  const pairs: string[] = [];
  const keys = Array.from(new Set(params.keys())).sort();
  for (const key of keys) {
    if (key === 'hash') continue;
    pairs.push(`${key}=${params.get(key) ?? ''}`);
  }
  const dataCheckString = pairs.join('\n');

  const secretKey = hmacSha256('WebAppData', botToken);
  const expected = hmacSha256Hex(secretKey, dataCheckString);
  if (!timingSafeEqualHex(expected, hash.toLowerCase())) {
    throw new InitDataError(ERROR_CODES.INVALID_INIT_DATA, 'Invalid initData signature');
  }

  const authDateRaw = params.get('auth_date');
  const authDate = Number(authDateRaw);
  if (!authDateRaw || !Number.isFinite(authDate) || authDate <= 0) {
    throw new InitDataError(ERROR_CODES.INVALID_INIT_DATA, 'Missing auth_date');
  }
  if (nowSec - authDate > maxAge) {
    throw new InitDataError(ERROR_CODES.INIT_DATA_EXPIRED, 'initData expired');
  }
  if (authDate - nowSec > 300) {
    throw new InitDataError(ERROR_CODES.INVALID_INIT_DATA, 'auth_date is in the future');
  }

  const rawUser = params.get('user');
  if (!rawUser) throw new InitDataError(ERROR_CODES.INVALID_INIT_DATA, 'Missing user');
  let parsed: TelegramUserProfile;
  try {
    parsed = JSON.parse(rawUser) as TelegramUserProfile;
  } catch {
    throw new InitDataError(ERROR_CODES.INVALID_INIT_DATA, 'Malformed user payload');
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof parsed.id !== 'number' ||
    !Number.isSafeInteger(parsed.id) ||
    parsed.id <= 0
  ) {
    throw new InitDataError(ERROR_CODES.INVALID_INIT_DATA, 'Malformed user id');
  }

  return {
    user: parsed,
    authDate,
    startParam: params.get('start_param') ?? undefined,
    // 直链打开 Mini App 时会话类型：sender / private / group / supergroup / channel（Telegram 文档：仅 direct link 返回）
    chatType: params.get('chat_type') ?? undefined,
  };
}

/** 测试/本地工具：按 Telegram 算法为一组字段签名生成 initData（生产请求路径不调用） */
export function signInitData(
  botToken: string,
  fields: Record<string, string>,
  opts: { now?: number } = {},
): string {
  const params = new URLSearchParams();
  const withDate: Record<string, string> = {
    auth_date: String(Math.floor((opts.now ?? Date.now()) / 1000)),
    query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
    ...fields,
  };
  for (const key of Object.keys(withDate).sort()) {
    params.set(key, withDate[key]);
  }
  const dataCheckString = Object.keys(withDate)
    .sort()
    .map((k) => `${k}=${withDate[k]}`)
    .join('\n');
  const secretKey = hmacSha256('WebAppData', botToken);
  params.set('hash', hmacSha256Hex(secretKey, dataCheckString));
  return params.toString();
}

// ---------- 开发模式 dev 登录（仅 HASH_PLAY_DEV_AUTH=1 且非 production 时注册路由） ----------
const DEV_AUTH_TTL_MS = 5 * 60 * 1000;

export function computeDevSignature(secret: string, telegramId: number, timestamp: number): string {
  return hmacSha256Hex(secret, `hash-play-dev-auth:${telegramId}:${timestamp}`);
}

export function signDevAuth(
  secret: string,
  telegramId: number,
  timestamp = Date.now(),
): { timestamp: number; signature: string } {
  return { timestamp, signature: computeDevSignature(secret, telegramId, timestamp) };
}

export function verifyDevAuth(
  secret: string,
  payload: { telegramId: number; timestamp: number; signature: string },
  now = Date.now(),
): boolean {
  if (!secret) return false;
  if (!Number.isSafeInteger(payload.telegramId) || payload.telegramId <= 0) return false;
  if (!Number.isFinite(payload.timestamp) || Math.abs(now - payload.timestamp) > DEV_AUTH_TTL_MS) return false;
  if (typeof payload.signature !== 'string' || !/^[0-9a-f]{64}$/i.test(payload.signature)) return false;
  const expected = computeDevSignature(secret, payload.telegramId, payload.timestamp);
  return timingSafeEqualHex(expected, payload.signature.toLowerCase());
}
