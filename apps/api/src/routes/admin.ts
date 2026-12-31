import {
  API_PATHS,
  type AdminAuditLogItem,
  type AdminDashboardResponse,
  type AdminInviteChannelsResponse,
  type AdminLoginResponse,
  type AdminUserDetailResponse,
  type AdminUserListItem,
  type AdminUserResponse,
  type GrowthFunnelResponse,
  type Paginated,
} from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { routeRateLimit } from '../lib/route-rate-limits';
import { AppError, parseOrThrow } from '../errors';
import { requireAdminRole } from '../lib/guards';
import { CRM_FLAG } from '../services/crm';
import { isFlagOn } from '../services/features';
import { getGrowthFunnel, resolveFunnelRange } from '../services/growth-funnel';
import {
  adminAuditLogsQuerySchema,
  funnelQuerySchema,
  adminLoginSchema,
  adminUsersQuerySchema,
  idParamsSchema,
  paginationSchema,
  updateUserStatusSchema,
} from '../schemas';
import {
  adminLogin,
  adminLogout,
  getAdminDashboard,
  getAdminInviteChannels,
  getAdminUserDetail,
  listAdminAuditLogs,
  listAdminUsers,
  updateUserStatusByAdmin,
} from '../services/admin';
import { getAuthAdmin, requestMeta } from '../types';

export function registerAdminRoutes(app: FastifyInstance, ctx: AppContext, requireAdmin: preHandlerHookHandler): void {
  const { db, config } = ctx;
  const requireWriter = requireAdminRole('super_admin', 'operator');

  app.post(API_PATHS.adminLogin, { config: { rateLimit: routeRateLimit('adminLogin') } }, async (request) => {
    const body = parseOrThrow(adminLoginSchema, request.body);
    const meta = requestMeta(request);
    const response: AdminLoginResponse = await adminLogin(db, body, {
      ...meta,
      ttlMs: config.adminSessionTtlHours * 60 * 60 * 1000,
    });
    return response;
  });

  app.post(API_PATHS.adminLogout, { preHandler: requireAdmin }, async (request, reply) => {
    const { admin, sessionId } = getAuthAdmin(request);
    await adminLogout(db, admin, sessionId, requestMeta(request));
    return reply.code(204).send();
  });

  app.get(API_PATHS.adminDashboard, { preHandler: requireAdmin }, async () => {
    const response: AdminDashboardResponse = await getAdminDashboard(db);
    return response;
  });

  app.get(API_PATHS.adminUsers, { preHandler: requireAdmin }, async (request) => {
    const query = parseOrThrow(adminUsersQuerySchema, request.query);
    const usesCrmFilters =
      query.tag !== undefined ||
      query.level !== undefined ||
      query.minLevel !== undefined ||
      query.maxLevel !== undefined;
    if (usesCrmFilters && !(await isFlagOn(db, CRM_FLAG))) {
      throw new AppError(403, 'FEATURE_DISABLED', 'Feature is disabled');
    }
    const response: Paginated<AdminUserListItem> = await listAdminUsers(db, query);
    return response;
  });

  app.get(`${API_PATHS.adminUsers}/:id`, { preHandler: requireAdmin }, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const response: AdminUserDetailResponse = { user: await getAdminUserDetail(db, params.id) };
    return response;
  });

  app.patch(
    `${API_PATHS.adminUsers}/:id/status`,
    { preHandler: [requireAdmin, requireWriter] },
    async (request) => {
      const params = parseOrThrow(idParamsSchema, request.params);
      const body = parseOrThrow(updateUserStatusSchema, request.body);
      const { admin } = getAuthAdmin(request);
      const updated = await updateUserStatusByAdmin(db, {
        admin,
        userId: params.id,
        status: body.status,
        reason: body.reason,
        ip: requestMeta(request).ip,
      });
      const response: AdminUserResponse = { user: updated };
      return response;
    },
  );

  app.get(API_PATHS.adminInviteChannels, { preHandler: requireAdmin }, async () => {
    const response: AdminInviteChannelsResponse = await getAdminInviteChannels(db);
    return response;
  });

  // V0.5 增长漏斗（只读；viewer 也可读，无写入口）。时间范围按 Asia/Phnom_Penh 自然日，最长 90 天。
  app.get(API_PATHS.adminAnalyticsFunnel, { preHandler: requireAdmin }, async (request) => {
    const query = parseOrThrow(funnelQuerySchema, request.query);
    const range = resolveFunnelRange(query.from, query.to);
    const response: GrowthFunnelResponse = await getGrowthFunnel(db, range);
    return response;
  });

  app.get(API_PATHS.adminAuditLogs, { preHandler: requireAdmin }, async (request) => {
    const query = parseOrThrow(adminAuditLogsQuerySchema, request.query);
    void paginationSchema;
    const response: Paginated<AdminAuditLogItem> = await listAdminAuditLogs(db, query);
    return response;
  });
}
