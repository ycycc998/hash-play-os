import { events, type Db } from '@hash-play/database';
import { AppError } from '../errors';
import { isFlagOn } from './features';

/** 增长归因开关：埋点只在开关打开时写入，关闭 = 与验收版行为一致。 */
export const GROWTH_EVENTS_FLAG = 'v05.growth_attribution';

/** 客户端可上报的事件（只允许这三个，纯前端动作）。 */
export const CLIENT_EVENT_NAMES = ['landing_view', 'share_open', 'share_click'] as const;
export type ClientEventName = (typeof CLIENT_EVENT_NAMES)[number];

/** 服务端事件（由后端在真实动作发生后写入）。 */
export const SERVER_EVENT_NAMES = [
  'auth_success',
  'invite_bound',
  'activation_first',
  'reward_granted',
  'reward_denied',
] as const;

/** 埋点 payload 只接受白名单字段，且值必须是原始类型；任何疑似身份字段一律丢弃。 */
const ALLOWED_KEYS = new Set(['shareType', 'channel', 'shareChannel', 'hasRef', 'isNew', 'gameId', 'reason', 'amount']);
const PII_PATTERN = /telegram|username|initdata|token|password|secret|firstname|lastname|nickname|ip$/i;
const MAX_KEYS = 8;
const MAX_VALUE_LENGTH = 64;

export type EventPayload = Record<string, string | number | boolean | null>;

/** 清洗 payload：白名单键 + 原始值 + 长度上限；不做任何字符串拼接。 */
export function sanitizeEventPayload(input: unknown): EventPayload {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const out: EventPayload = {};
  let keys = 0;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (keys >= MAX_KEYS) break;
    if (!ALLOWED_KEYS.has(key) || PII_PATTERN.test(key)) continue;
    if (value === null || typeof value === 'boolean' || typeof value === 'number') {
      out[key] = value;
    } else if (typeof value === 'string') {
      out[key] = value.slice(0, MAX_VALUE_LENGTH);
    } else continue;
    keys += 1;
  }
  return out;
}

/**
 * 写一条埋点。开关关闭时静默跳过（返回 false）。
 * 调用方可以在事务里调用；任何写入失败都不应影响主流程，因此这里只吞掉埋点自身的错误。
 */
export async function trackEvent(
  db: Db,
  name: ClientEventName | (typeof SERVER_EVENT_NAMES)[number],
  userId: string | null,
  payload?: unknown,
): Promise<boolean> {
  if (!(await isFlagOn(db, GROWTH_EVENTS_FLAG))) return false;
  try {
    await db.insert(events).values({ userId, name, payload: sanitizeEventPayload(payload) });
    return true;
  } catch {
    return false;
  }
}

/** 纯内存滑窗限流：每用户每分钟最多 60 条前端上报（不影响服务端埋点）。 */
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 60;
const buckets = new Map<string, { start: number; count: number }>();

export function assertEventRateLimit(userId: string, now = Date.now()): void {
  const bucket = buckets.get(userId);
  if (!bucket || now - bucket.start >= WINDOW_MS) {
    buckets.set(userId, { start: now, count: 1 });
    return;
  }
  bucket.count += 1;
  if (bucket.count > MAX_PER_WINDOW) {
    throw new AppError(429, 'RATE_LIMITED', 'Too many events');
  }
}

/** 仅供测试重置内存桶 */
export function resetEventRateLimits(): void {
  buckets.clear();
}
