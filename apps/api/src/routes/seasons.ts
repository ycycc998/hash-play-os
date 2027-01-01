import {
  API_PATHS,
  SEASON_CODE_REGEX,
  SEASON_METRICS,
  SEASON_STATUSES,
  SEASON_TASK_CODE_REGEX,
  type AdminSeasonsResponse,
  type ClaimSeasonResponse,
  type SeasonCurrentResponse,
  type SeasonsMeResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context';
import { parseOrThrow } from '../errors';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { routeRateLimit } from '../lib/route-rate-limits';
import { idParamsSchema } from '../schemas';
import {
  SEASONS_FLAG,
  claimSeasonTask,
  createAdminSeason,
  endAdminSeason,
  getCurrentSeason,
  getSeasonsMe,
  listAdminSeasons,
  publishAdminSeason,
  updateAdminSeason,
} from '../services/seasons';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';

const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

const seasonCodeParamsSchema = z.object({ code: z.string().regex(SEASON_CODE_REGEX) }).strict();
const claimBodySchema = z.object({ taskCode: z.string().regex(SEASON_TASK_CODE_REGEX) }).strict();

const adminSeasonTaskSchema = z
  .object({
    code: z.string().regex(SEASON_TASK_CODE_REGEX),
    metric: z.enum(SEASON_METRICS),
    target: z.number().int().min(1).max(100),
    rewardHp: z.number().int().min(1).max(20),
    rewardXp: z.number().int().min(1).max(40),
    sortOrder: z.number().int().min(0).max(9999).optional(),
  })
  .strict();

const isoDateTimeSchema = z.string().trim().regex(ISO_DATETIME_RE, 'Expected ISO 8601 datetime with timezone');

const adminListQuerySchema = z
  .object({
    status: z.enum(SEASON_STATUSES).optional(),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

const createSeasonSchema = z
  .object({
    code: z.string().regex(SEASON_CODE_REGEX).optional(),
    name: z.string().trim().min(1).max(64),
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema,
    tasks: z.array(adminSeasonTaskSchema).min(1).max(10),
  })
  .strict();

const updateSeasonSchema = z
  .object({
    name: z.string().trim().min(1).max(64).optional(),
    startsAt: isoDateTimeSchema.optional(),
    endsAt: isoDateTimeSchema.optional(),
    tasks: z.array(adminSeasonTaskSchema).min(1).max(10).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined || value.startsAt !== undefined || value.endsAt !== undefined || value.tasks !== undefined,
    'At least one field is required',
  );

const paramId = (req: FastifyRequest): string | null => {
  const params = req.params as Record<string, unknown> | undefined;
  const value = params?.id;
  return typeof value === 'string' ? value : null;
};

/**
 * V1.1 M5-B03：免费赛季（受 v11.seasons 门禁，默认关闭）。
 * 用户端：GET /api/seasons/current、GET /api/seasons/me、POST /api/seasons/:code/claim（幂等领取）。
 * 管理端：GET/POST /api/admin/seasons、PATCH /api/admin/seasons/:id、POST .../:id/publish、POST .../:id/end。
 * RBAC：全部管理员可读；写仅 super_admin/operator，viewer 先持久化拒绝审计再 403 ADMIN_FORBIDDEN。
 */
export function registerSeasonRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireSeasons = makeFeatureFlagGuard(db)(SEASONS_FLAG);
  const seasonWriteDenied = makeAdminWriteGuard(db, {
    deniedAction: 'admin.season.write_denied',
    targetType: 'season',
    targetId: paramId,
  });

  app.get(API_PATHS.seasonsCurrent, { preHandler: [requireUser, requireSeasons] }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const response: SeasonCurrentResponse = await getCurrentSeason(db, getAuthUser(req).user.id);
    return response;
  });

  app.get(API_PATHS.seasonsMe, { preHandler: [requireUser, requireSeasons] }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const response: SeasonsMeResponse = await getSeasonsMe(db, getAuthUser(req).user.id);
    return response;
  });

  app.post(
    API_PATHS.seasonClaim,
    {
      preHandler: [requireUser, requireSeasons],
      config: { rateLimit: routeRateLimit('seasonClaim', { byUser: true }) },
    },
    async (req) => {
      const { code } = parseOrThrow(seasonCodeParamsSchema, req.params);
      const body = parseOrThrow(claimBodySchema, req.body ?? {});
      const response: ClaimSeasonResponse = await claimSeasonTask(db, getAuthUser(req).user.id, code, body.taskCode);
      return response;
    },
  );

  app.get(API_PATHS.adminSeasons, { preHandler: [requireAdmin, requireSeasons] }, async (req) => {
    const query = parseOrThrow(adminListQuerySchema, req.query ?? {});
    const response: AdminSeasonsResponse = await listAdminSeasons(db, query);
    return response;
  });

  app.post(
    API_PATHS.adminSeasons,
    { preHandler: [requireAdmin, requireSeasons, seasonWriteDenied] },
    async (req, reply) => {
      const body = parseOrThrow(createSeasonSchema, req.body ?? {});
      const { admin } = getAuthAdmin(req);
      const season = await createAdminSeason(db, { admin, body, ip: requestMeta(req).ip });
      return reply.code(201).send({ season });
    },
  );

  app.patch(
    API_PATHS.adminSeason,
    { preHandler: [requireAdmin, requireSeasons, seasonWriteDenied] },
    async (req) => {
      const { id } = parseOrThrow(idParamsSchema, req.params);
      const body = parseOrThrow(updateSeasonSchema, req.body ?? {});
      const { admin } = getAuthAdmin(req);
      const season = await updateAdminSeason(db, { admin, id, body, ip: requestMeta(req).ip });
      return { season };
    },
  );

  app.post(
    API_PATHS.adminSeasonPublish,
    { preHandler: [requireAdmin, requireSeasons, seasonWriteDenied] },
    async (req) => {
      const { id } = parseOrThrow(idParamsSchema, req.params);
      const { admin } = getAuthAdmin(req);
      const season = await publishAdminSeason(db, { admin, id, ip: requestMeta(req).ip });
      return { season };
    },
  );

  app.post(
    API_PATHS.adminSeasonEnd,
    { preHandler: [requireAdmin, requireSeasons, seasonWriteDenied] },
    async (req) => {
      const { id } = parseOrThrow(idParamsSchema, req.params);
      const { admin } = getAuthAdmin(req);
      const season = await endAdminSeason(db, { admin, id, ip: requestMeta(req).ip });
      return { season };
    },
  );
}
