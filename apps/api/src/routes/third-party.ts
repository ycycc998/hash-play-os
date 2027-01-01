import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import {
  API_PATHS,
  ERROR_CODES,
  THIRD_PARTY_CALLBACK_HEADERS,
  THIRD_PARTY_FLAG,
  THIRD_PARTY_ALLOWED_SCOPES,
  THIRD_PARTY_MAX_DAILY_HP_CAP,
  type AdminThirdPartyAppsResponse,
  type ApproveThirdPartyAppResponse,
  type ThirdPartyAppSecretResponse,
  type ThirdPartyCallbackResponse,
  type ThirdPartyLaunchResponse,
  type ThirdPartyTicketResponse,
  type UpdateThirdPartyAppResponse,
} from '@hash-play/shared-types';
import type { AppContext } from '../context';
import { AppError, parseOrThrow } from '../errors';
import { writeAudit } from '../lib/audit';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { routeRateLimit } from '../lib/route-rate-limits';
import { normalizeAdminRole } from '../services/admin';
import {
  approveThirdPartyApp,
  createThirdPartyApp,
  createThirdPartyTicket,
  handleThirdPartyCallback,
  listThirdPartyApps,
  rotateThirdPartyAppSecret,
  thirdPartyLaunch,
  updateThirdPartyApp,
} from '../services/third-party';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';

const codeParams = z.object({ code: z.string().min(1).max(64) }).strict();
const appCodeSchema = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/, 'Invalid app code');
const iconKeySchema = z.string().regex(/^[a-z0-9_-]{1,32}$/, 'Invalid iconKey');
const nameKeySchema = z.string().regex(/^[A-Za-z0-9_.-]{1,96}$/, 'Invalid nameKey');
const scopeSchema = z.enum(THIRD_PARTY_ALLOWED_SCOPES);

const createAppBody = z
  .object({
    code: appCodeSchema,
    name: z.string().trim().min(1).max(64),
    nameKey: nameKeySchema.optional(),
    originUrl: z.string().trim().min(8).max(200),
    iconKey: iconKeySchema.optional(),
    sortOrder: z.number().int().min(0).max(9999).optional(),
    dailyHpCap: z.number().int().min(0).max(THIRD_PARTY_MAX_DAILY_HP_CAP).optional(),
    allowedScopes: z.array(scopeSchema).max(1).optional(),
  })
  .strict();

const updateAppBody = z
  .object({
    name: z.string().trim().min(1).max(64).optional(),
    originUrl: z.string().trim().min(8).max(200).optional(),
    iconKey: iconKeySchema.optional(),
    sortOrder: z.number().int().min(0).max(9999).optional(),
    enabled: z.boolean().optional(),
    dailyHpCap: z.number().int().min(0).max(THIRD_PARTY_MAX_DAILY_HP_CAP).optional(),
    allowedScopes: z.array(scopeSchema).max(1).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

const emptyBody = z.object({}).strict();

function headerValue(raw: string | string[] | undefined): string | undefined {
  if (Array.isArray(raw)) return raw[0];
  return raw;
}

/**
 * V1.0 M4-B21：第三方游戏接入骨架（受 v10.third_party 门禁；默认关闭且需审批）。
 * - 用户端：POST /ticket、GET /launch（仅签发 opaque 票据 + 白名单 origin；不透传任何会话/身份信息）
 * - 回调：POST /callback（HMAC 签名；仅 session_completed → 固定限额 HP/XP；严禁资金/扣分）
 * - 管理端：GET 全部角色可读；POST/PATCH/approve/rotate-secret 仅 super_admin（其余角色先审计再 403）
 */
export function registerThirdPartyRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db, config } = ctx;
  const allowlist = config.thirdPartyOriginAllowlist;
  const featureFlagGuard = makeFeatureFlagGuard(db);
  const requireThirdPartyFlag = featureFlagGuard(THIRD_PARTY_FLAG);

  const superAdminWrite: preHandlerHookHandler = async (req) => {
    const { admin } = getAuthAdmin(req);
    const role = normalizeAdminRole(admin.role);
    if (role !== 'super_admin') {
      const params = req.params as { code?: string } | undefined;
      await writeAudit(db, {
        actorType: 'admin',
        actorId: admin.id,
        actorLabel: admin.username,
        action: 'admin.third_party.write_denied',
        targetType: 'third_party_app',
        targetId: typeof params?.code === 'string' ? params.code : null,
        meta: { role, method: req.method, path: req.url.split('?')[0] },
        ip: requestMeta(req).ip,
      });
      throw new AppError(403, ERROR_CODES.ADMIN_FORBIDDEN, 'Only super_admin can manage third-party apps');
    }
  };

  // ---------- 用户端 ----------
  // 限流须在 requireUser 之后执行（默认 onRequest 阶段拿不到用户身份，会退化为按 IP）
  const ticketRateLimit = { ...routeRateLimit('thirdPartyTicket', { byUser: true }), hook: 'preHandler' as const };

  app.post(
    API_PATHS.thirdPartyTicket,
    { preHandler: [requireUser, requireThirdPartyFlag], config: { rateLimit: ticketRateLimit } },
    async (req, reply): Promise<ThirdPartyTicketResponse> => {
      reply.header('cache-control', 'no-store');
      const { code } = parseOrThrow(codeParams, req.params);
      return createThirdPartyTicket(db, allowlist, code, getAuthUser(req).user.id);
    },
  );

  app.get(
    API_PATHS.thirdPartyLaunch,
    { preHandler: [requireUser, requireThirdPartyFlag], config: { rateLimit: ticketRateLimit } },
    async (req, reply): Promise<ThirdPartyLaunchResponse> => {
      reply.header('cache-control', 'no-store');
      const { code } = parseOrThrow(codeParams, req.params);
      return thirdPartyLaunch(db, allowlist, code, getAuthUser(req).user.id);
    },
  );

  // ---------- 第三方回调（应用服务端 → 平台；HMAC 签名；无用户会话） ----------
  app.post(
    API_PATHS.thirdPartyCallback,
    { config: { rateLimit: routeRateLimit('thirdPartyCallback') } },
    async (req): Promise<ThirdPartyCallbackResponse> => {
      const { code } = parseOrThrow(codeParams, req.params);
      return handleThirdPartyCallback(db, allowlist, code, {
        secret: headerValue(req.headers[THIRD_PARTY_CALLBACK_HEADERS.secret]),
        timestamp: headerValue(req.headers[THIRD_PARTY_CALLBACK_HEADERS.timestamp]),
        nonce: headerValue(req.headers[THIRD_PARTY_CALLBACK_HEADERS.nonce]),
        signature: headerValue(req.headers[THIRD_PARTY_CALLBACK_HEADERS.signature]),
      }, req.body);
    },
  );

  // ---------- 管理端 ----------
  app.get(
    API_PATHS.adminThirdPartyApps,
    { preHandler: [requireAdmin, requireThirdPartyFlag] },
    async (): Promise<AdminThirdPartyAppsResponse> => listThirdPartyApps(db),
  );

  app.post(
    API_PATHS.adminThirdPartyApps,
    { preHandler: [requireAdmin, requireThirdPartyFlag, superAdminWrite] },
    async (req, reply): Promise<ThirdPartyAppSecretResponse> => {
      const body = parseOrThrow(createAppBody, req.body);
      const result = await createThirdPartyApp(db, getAuthAdmin(req).admin, allowlist, body);
      return reply.code(201).send(result);
    },
  );

  app.patch(
    API_PATHS.adminThirdPartyApp,
    { preHandler: [requireAdmin, requireThirdPartyFlag, superAdminWrite] },
    async (req, reply): Promise<UpdateThirdPartyAppResponse> => {
      reply.header('cache-control', 'no-store'); // 改域名时响应带新密钥
      const { code } = parseOrThrow(codeParams, req.params);
      const body = parseOrThrow(updateAppBody, req.body);
      return updateThirdPartyApp(db, getAuthAdmin(req).admin, allowlist, code, body);
    },
  );

  app.post(
    API_PATHS.adminThirdPartyAppApprove,
    { preHandler: [requireAdmin, requireThirdPartyFlag, superAdminWrite] },
    async (req): Promise<ApproveThirdPartyAppResponse> => {
      const { code } = parseOrThrow(codeParams, req.params);
      parseOrThrow(emptyBody, req.body ?? {});
      return approveThirdPartyApp(db, getAuthAdmin(req).admin, code);
    },
  );

  app.post(
    API_PATHS.adminThirdPartyAppRotateSecret,
    { preHandler: [requireAdmin, requireThirdPartyFlag, superAdminWrite] },
    async (req): Promise<ThirdPartyAppSecretResponse> => {
      const { code } = parseOrThrow(codeParams, req.params);
      parseOrThrow(emptyBody, req.body ?? {});
      return rotateThirdPartyAppSecret(db, getAuthAdmin(req).admin, code);
    },
  );
}
