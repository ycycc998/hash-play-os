import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { API_PATHS, POINT_CURRENCIES } from '@hash-play/shared-types';
import type { AppContext } from '../context';
import { parseOrThrow } from '../errors';
import { writeAudit } from '../lib/audit';
import { requireAdminRole } from '../lib/guards';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';
import {
  adjustPointsByAdmin,
  claimTask,
  getAdminPointsOverview,
  getPointsMe,
  listAdminPointLedger,
  listAdminTasks,
  listPointHistory,
  listUserTasks,
  updateAdminTaskEnabled,
} from '../services/points';

const historyQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

const adminLedgerQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    userId: z.string().uuid().optional(),
    currency: z.enum(POINT_CURRENCIES).optional(),
  })
  .strict();

const taskCodeParamsSchema = z
  .object({
    code: z.string().trim().min(1).max(64).regex(/^[a-z0-9_]+$/),
  })
  .strict();

const adjustBodySchema = z
  .object({
    userId: z.string().uuid(),
    currency: z.enum(POINT_CURRENCIES),
    delta: z.number().int().refine((v) => v !== 0, 'Delta must be non-zero'),
    reason: z.string().trim().min(1).max(200),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

const updateTaskBodySchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict();

export function registerPointRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const checkWriter = requireAdminRole('super_admin', 'operator');
  const auditWriter: preHandlerHookHandler = async (req, reply) => {
    const admin = getAuthAdmin(req).admin;
    if (admin.role === 'viewer') {
      await writeAudit(db, {
        actorType: 'admin',
        actorId: admin.id,
        actorLabel: admin.username,
        action: 'admin.points.write_denied',
        targetType: 'points',
        meta: { method: req.method, path: req.url.split('?')[0], role: admin.role },
        ip: requestMeta(req).ip,
      });
    }
    await checkWriter.call(app, req, reply, () => {});
  };
  const writable = [requireAdmin, auditWriter];

  // ---------- 用户端 ----------
  app.get(API_PATHS.pointsMe, { preHandler: requireUser }, async (req) => {
    return getPointsMe(db, getAuthUser(req).user.id);
  });

  app.get(API_PATHS.pointsHistory, { preHandler: requireUser }, async (req) => {
    const { page, pageSize } = parseOrThrow(historyQuerySchema, req.query);
    return listPointHistory(db, getAuthUser(req).user.id, page, pageSize);
  });

  app.get(API_PATHS.tasks, { preHandler: requireUser }, async (req) => {
    return listUserTasks(db, getAuthUser(req).user.id);
  });

  app.post(API_PATHS.taskClaim, { preHandler: requireUser }, async (req) => {
    const { code } = parseOrThrow(taskCodeParamsSchema, req.params);
    return claimTask(db, getAuthUser(req).user.id, code);
  });

  // ---------- 管理后台 ----------
  app.get(API_PATHS.adminPointsOverview, { preHandler: requireAdmin }, async () => {
    return getAdminPointsOverview(db);
  });

  app.get(API_PATHS.adminPointsLedger, { preHandler: requireAdmin }, async (req) => {
    const query = parseOrThrow(adminLedgerQuerySchema, req.query);
    return listAdminPointLedger(db, query);
  });

  app.post(API_PATHS.adminPointsAdjust, { preHandler: writable }, async (req) => {
    const body = parseOrThrow(adjustBodySchema, req.body);
    const { admin } = getAuthAdmin(req);
    return adjustPointsByAdmin(db, {
      ...body,
      admin,
      ip: requestMeta(req).ip,
    });
  });

  app.get(API_PATHS.adminTasks, { preHandler: requireAdmin }, async () => {
    return { items: await listAdminTasks(db) };
  });

  app.patch(API_PATHS.adminTask, { preHandler: writable }, async (req) => {
    const { code } = parseOrThrow(taskCodeParamsSchema, req.params);
    const body = parseOrThrow(updateTaskBodySchema, req.body);
    const { admin } = getAuthAdmin(req);
    const task = await updateAdminTaskEnabled(db, {
      admin,
      code,
      enabled: body.enabled,
      ip: requestMeta(req).ip,
    });
    return { task };
  });
}
