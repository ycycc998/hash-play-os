/**
 * 增长归因纯函数（G01）：Telegram Mini App `startapp` payload 的解析与拼装。
 * 格式：`<邀请码>`（旧链接）或 `<邀请码>--<细分渠道>`。
 * 零依赖、无 IO，前后端共用；渠道白名单之外的写法一律落 `other`，绝不因为渠道异常丢掉邀请码。
 */
import { normalizeInviteCode } from './index';

/** 细分分享渠道（服务端从 startapp payload 解析，替代/补充前端传来的 channel） */
export const SHARE_CHANNELS = ['dm', 'group', 'channel', 'story', 'qr', 'inl', 'other'] as const;
export type ShareChannel = (typeof SHARE_CHANNELS)[number];

/** Telegram startapp 参数的安全上限（含邀请码与渠道后缀） */
export const START_PARAM_MAX_LENGTH = 64;
/** 邀请码与渠道之间的分隔符 */
export const START_PARAM_SEPARATOR = '--';

export interface ParsedStartParam {
  /** 归一后的 8 位邀请码；非法时为 null（应静默忽略，不拒绝绑定） */
  code: string | null;
  /** 白名单内的细分渠道；没写后缀时为 null；写了但不合法时为 'other' */
  shareChannel: ShareChannel | null;
}

export function isShareChannel(input: unknown): input is ShareChannel {
  return typeof input === 'string' && (SHARE_CHANNELS as readonly string[]).includes(input);
}

const EMPTY: ParsedStartParam = { code: null, shareChannel: null };

export function parseStartParam(raw: unknown): ParsedStartParam {
  if (typeof raw !== 'string') return EMPTY;
  const value = raw.trim();
  if (!value || value.length > START_PARAM_MAX_LENGTH) return EMPTY;

  const sep = value.indexOf(START_PARAM_SEPARATOR);
  const rawCode = sep === -1 ? value : value.slice(0, sep);
  const rawChannel = sep === -1 ? null : value.slice(sep + START_PARAM_SEPARATOR.length).trim();

  const code = normalizeInviteCode(rawCode);

  let shareChannel: ShareChannel | null = null;
  if (rawChannel) {
    const lowered = rawChannel.toLowerCase();
    shareChannel = isShareChannel(lowered) ? lowered : 'other';
  }

  if (!code && !shareChannel) return EMPTY;
  return { code, shareChannel };
}

/**
 * 拼 `startapp` 值。邀请码非法时抛错（调用方拿到的一定是真实邀请码）；
 * 渠道为空或不在白名单时省略后缀，产出与旧链接完全一致。
 */
export function buildStartParam(code: string, shareChannel?: ShareChannel | string | null): string {
  const normalized = normalizeInviteCode(code);
  if (!normalized) throw new RangeError('Invalid invite code');
  if (shareChannel === undefined || shareChannel === null) return normalized;
  const lowered = String(shareChannel).trim().toLowerCase();
  if (!isShareChannel(lowered)) return normalized;
  return `${normalized}${START_PARAM_SEPARATOR}${lowered}`;
}
