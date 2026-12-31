import {
  API_PATHS,
  type AdminStageResponse,
  type AdminStagesResponse,
  type StageClaimResponse,
  type StagePlayResponse,
  type StagesResponse,
  type StageVerificationResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { routeRateLimit } from '../lib/route-rate-limits';
import { parseOrThrow } from '../errors';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { idParamsSchema, stageNoParamsSchema, stagePlaySchema, updateAdminStageSchema } from '../schemas';
import {
  STAGES_FLAG,
  claimStage,
  listAdminStages,
  listStages,
  playStage,
  updateAdminStage,
  verifyStagePlay,
} from '../services/stages';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';

const paramNo = (req: FastifyRequest): string | null => {
  const params = req.params as Record<string, unknown> | undefined;
  const value = params?.no;
  return typeof value === 'string' ? value : null;
};

/**
 * V1.0 M4-B15：哈希闯关（受 v10.hash_stages 门禁，默认关闭）。
 * 关卡顺序解锁（未通关前关 403 STAGE_LOCKED）；每关挑战承诺-揭示派生 roll 并可独立复算；
 * 通关奖励固定 HP/XP，每关每日挑战次数限制，每关一次性领取。
 */
export function registerStageRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireFlag = makeFeatureFlagGuard(db)(STAGES_FLAG);
  const writeDenied = makeAdminWriteGuard(db, {
    deniedAction: 'admin.stage.write_denied',
    targetType: 'stage',
    targetId: paramNo,
  });

  app.get(API_PATHS.stages, { preHandler: [requireUser, requireFlag] }, async (req) => {
    const response: StagesResponse = await listStages(db, getAuthUser(req).user.id);
    return response;
  });

  app.post(API_PATHS.stagePlay, { preHandler: [requireUser, requireFlag], config: { rateLimit: routeRateLimit('stagePlay', { byUser: true }) } }, async (req) => {
    const { no } = parseOrThrow(stageNoParamsSchema, req.params);
    const body = parseOrThrow(stagePlaySchema, req.body ?? {});
    const response: StagePlayResponse = await playStage(db, getAuthUser(req).user.id, no, body);
    return response;
  });

  app.post(API_PATHS.stageClaim, { preHandler: [requireUser, requireFlag] }, async (req) => {
    const { no } = parseOrThrow(stageNoParamsSchema, req.params);
    const response: StageClaimResponse = await claimStage(db, getAuthUser(req).user.id, no);
    return response;
  });

  app.get(API_PATHS.stagePlayVerify, { preHandler: [requireUser, requireFlag] }, async (req) => {
    const { id } = parseOrThrow(idParamsSchema, req.params);
    const response: StageVerificationResponse = await verifyStagePlay(db, getAuthUser(req).user.id, id);
    return response;
  });

  app.get(API_PATHS.adminStages, { preHandler: [requireAdmin, requireFlag] }, async () => {
    const response: AdminStagesResponse = await listAdminStages(db);
    return response;
  });

  app.patch(API_PATHS.adminStage, { preHandler: [requireAdmin, requireFlag, writeDenied] }, async (req) => {
    const { no } = parseOrThrow(stageNoParamsSchema, req.params);
    const body = parseOrThrow(updateAdminStageSchema, req.body ?? {});
    const { admin } = getAuthAdmin(req);
    const response: AdminStageResponse = await updateAdminStage(db, {
      admin,
      stageNo: no,
      enabled: body.enabled,
      ip: requestMeta(req).ip,
    });
    return response;
  });
}
