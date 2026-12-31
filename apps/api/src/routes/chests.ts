import {
  API_PATHS,
  type AdminChestPoolResponse,
  type AdminChestsResponse,
  type ChestCommitmentResponse,
  type ChestOpenResponse,
  type ChestsResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { routeRateLimit } from '../lib/route-rate-limits';
import { parseOrThrow } from '../errors';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { chestCodeParamsSchema, chestOpenSchema, updateAdminChestPoolSchema } from '../schemas';
import {
  CHEST_FLAG,
  getChestCommitment,
  listAdminChests,
  listChests,
  openChest,
  updateAdminChestPool,
} from '../services/chests';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';

const paramCode = (req: FastifyRequest): string | null => {
  const params = req.params as Record<string, unknown> | undefined;
  const value = params?.code;
  return typeof value === 'string' ? value : null;
};

/**
 * V1.0 M4-B15：探索宝箱（受 v10.explore_chest 门禁，默认关闭）。
 * 仅免费开箱（无任何付费入口/字段）；公开概率表合计严格 100%；
 * 冷却与日限在用户行锁内强校验；抽中记录只追加并可离线复算。
 */
export function registerChestRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireFlag = makeFeatureFlagGuard(db)(CHEST_FLAG);
  const writeDenied = makeAdminWriteGuard(db, {
    deniedAction: 'admin.chest.write_denied',
    targetType: 'chest_pool',
    targetId: paramCode,
  });

  app.get(API_PATHS.chests, { preHandler: [requireUser, requireFlag] }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const response: ChestsResponse = await listChests(db, getAuthUser(req).user.id);
    return response;
  });

  app.get(API_PATHS.chestCommitment, { preHandler: [requireUser, requireFlag] }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const response: ChestCommitmentResponse = await getChestCommitment(db, getAuthUser(req).user.id);
    return response;
  });

  app.post(API_PATHS.chestOpen, { preHandler: [requireUser, requireFlag], config: { rateLimit: routeRateLimit('chestOpen', { byUser: true }) } }, async (req) => {
    const { code } = parseOrThrow(chestCodeParamsSchema, req.params);
    const body = parseOrThrow(chestOpenSchema, req.body ?? {});
    const response: ChestOpenResponse = await openChest(db, getAuthUser(req).user.id, code, body);
    return response;
  });

  app.get(API_PATHS.adminChests, { preHandler: [requireAdmin, requireFlag] }, async () => {
    const response: AdminChestsResponse = await listAdminChests(db);
    return response;
  });

  app.patch(API_PATHS.adminChest, { preHandler: [requireAdmin, requireFlag, writeDenied] }, async (req) => {
    const { code } = parseOrThrow(chestCodeParamsSchema, req.params);
    const body = parseOrThrow(updateAdminChestPoolSchema, req.body ?? {});
    const { admin } = getAuthAdmin(req);
    const response: AdminChestPoolResponse = await updateAdminChestPool(db, {
      admin,
      code,
      body,
      ip: requestMeta(req).ip,
    });
    return response;
  });
}
