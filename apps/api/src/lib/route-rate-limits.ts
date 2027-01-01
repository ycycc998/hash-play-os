import type { FastifyRequest } from 'fastify';

/**
 * V1.0 M4-B22：路由分级限流（覆盖全局默认 300/min）。
 * 仅当 RATE_LIMIT_ENABLED=true 注册 @fastify/rate-limit 后生效；未开启时不限流（测试/开发）。
 */
export const ROUTE_RATE_LIMITS = {
  authTelegram: { max: 30, timeWindow: 60_000 },
  /** M4-B20：广告事件上报 60/min（按已认证用户） */
  adEvent: { max: 60, timeWindow: 60_000 },
  authDev: { max: 30, timeWindow: 60_000 },
  adminLogin: { max: 10, timeWindow: 60_000 },
  gamesPlay: { max: 120, timeWindow: 60_000 },
  puzzleSubmit: { max: 30, timeWindow: 60_000 },
  stagePlay: { max: 120, timeWindow: 60_000 },
  chestOpen: { max: 120, timeWindow: 60_000 },
  duelCreate: { max: 60, timeWindow: 60_000 },
  teamCreate: { max: 30, timeWindow: 60_000 },
  /** V1.1 M5：赛季领取 60/min（按已认证用户） */
  seasonClaim: { max: 60, timeWindow: 60_000 },
  /** V1.1 M5.2：真实榜单 60/min、隐私设置 30/min（按已认证用户） */
  leaderboard: { max: 60, timeWindow: 60_000 },
  mePrivacy: { max: 30, timeWindow: 60_000 },
  /** V1.1 M5.3：通知分类偏好 30/min（按已认证用户） */
  meNotificationPrefs: { max: 30, timeWindow: 60_000 },
  /** V1.0 M4-B21：第三方票据签发 30/min（按用户）、回调 120/min（按 IP） */
  thirdPartyTicket: { max: 30, timeWindow: 60_000 },
  thirdPartyCallback: { max: 120, timeWindow: 60_000 },
  /** M4-B20：订阅回调 120/min（按 IP） */
  subscriptionWebhook: { max: 120, timeWindow: 60_000 },
} as const;

export type RouteRateLimitTier = keyof typeof ROUTE_RATE_LIMITS;

function userOrIpKey(req: FastifyRequest): string {
  if (req.auth?.kind === 'user') return `user:${req.auth.actor.id}`;
  if (req.auth?.kind === 'admin') return `admin:${req.auth.actor.id}`;
  return `ip:${req.ip}`;
}

/**
 * 生成 Fastify 路由 config.rateLimit；byUser=true 时按已认证用户（否则按 IP）计数。
 * byUser 限流挂在 preHandler（排在路由自带的鉴权之后，onRequest 阶段还没有用户身份）；
 * 这类路由在 onRequest 另计全局 IP 限流（见 app.ts），未通过鉴权的请求也受限。
 */
export function routeRateLimit(tier: RouteRateLimitTier, opts: { byUser?: boolean } = {}) {
  const cfg = ROUTE_RATE_LIMITS[tier];
  return {
    max: cfg.max,
    timeWindow: cfg.timeWindow,
    ...(opts.byUser ? { keyGenerator: userOrIpKey, hook: 'preHandler' as const } : {}),
  };
}
