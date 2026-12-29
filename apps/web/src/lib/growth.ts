import { API_PATHS, buildStartParam, normalizeInviteCode, parseStartParam, type ShareChannel } from '@hash-play/shared-types';
import { botUsernameFromLink } from './utils';

/** 前端可上报的埋点事件（与服务端白名单一致；开关关闭时后端返回 403，这里静默忽略） */
export type ClientEventName = 'landing_view' | 'share_open' | 'share_click';

export type ClientEventPayload = {
  shareType?: 'invite' | 'result' | 'daily' | 'assist';
  channel?: ShareChannel;
  hasRef?: boolean;
  gameId?: string;
};

type RequestFn = (path: string, options: { method: 'POST'; body: unknown }) => Promise<unknown>;

/** 从后端返回的邀请链接里取 startapp 邀请码（`invite.code` 缺失时兜底） */
function codeFromInviteLink(link: string): string | null {
  const match = /[?&]startapp=([^&#]+)/.exec(link);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
}

/**
 * 细分渠道分享链接：`https://t.me/<bot>?startapp=<邀请码>--<渠道>`。
 * 渠道为空时返回后端原链接（向后兼容）；邀请码异常时也退回原链接，不抛错。
 */
export function buildChannelInviteLink(
  invite: { code?: string | null; link: string },
  channel: ShareChannel | null | undefined,
): string {
  if (!channel) return invite.link;
  try {
    const candidate = invite.code ?? codeFromInviteLink(invite.link);
    const code = candidate && normalizeInviteCode(candidate) ? candidate : codeFromInviteLink(invite.link);
    if (!code) return invite.link;
    const bot = botUsernameFromLink(invite.link);
    return `https://t.me/${bot}?startapp=${encodeURIComponent(buildStartParam(code, channel))}`;
  } catch {
    return invite.link;
  }
}

/** 落地页曝光归因：从 Telegram start_param 里取渠道；没有邀请码时返回 null */
export function shareChannelFromStartParam(raw: string): ShareChannel | null {
  const parsed = parseStartParam(raw);
  return parsed.code ? (parsed.shareChannel ?? null) : null;
}

/** 发完即忘的上报：不阻塞交互，任何失败（含 403 开关关闭、网络错误）都吞掉，不影响主流程。 */
export function trackClientEvent(request: RequestFn, name: ClientEventName, payload?: ClientEventPayload): void {
  void Promise.resolve()
    .then(() => request(API_PATHS.events, { method: 'POST', body: { name, ...(payload ? { payload } : {}) } }))
    .catch(() => undefined);
}
