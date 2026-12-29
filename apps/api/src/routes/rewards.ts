import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { API_PATHS, REWARD_GRANT_TYPES } from '@hash-play/shared-types';
import type { AppContext } from '../context';
import { parseOrThrow } from '../errors';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import {
  REWARDS_FLAG,
  createAdminReward,
  listAdminRewardRedemptions,
  listAdminRewards,
  listRewardHistory,
  listRewards,
  redeemReward,
  updateAdminRewardEnabled,
} from '../services/rewards';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';

const codeString = z.string().trim().min(1).max(64).regex(/^[a-z0-9_]+$/);
const codeParamsSchema = z.object({ code: codeString }).strict();

const historyQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

const redeemBodySchema = z
  .object({ idempotencyKey: z.string().trim().min(1).max(128) })
  .strict();

const adminRedemptionsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    rewardCode: codeString.optional(),
    userId: z.string().uuid().optional(),
  })
  .strict();

const createBodySchema = z
  .object({
    code: codeString,
    name: z.string().trim().min(1).max(64),
    nameKey: z.string().trim().min(1).max(128),
    descriptionKey: z.string().trim().min(1).max(128),
    costHp: z.number().int().min(1).max(1000000),
    grantType: z.enum(REWARD_GRANT_TYPES),
    grantRef: z.string().trim().min(1).max(64).regex(/^[a-z0-9_.:-]+$/),
    stock: z.number().int().min(0).max(1000000).nullable().optional(),
    perUserLimit: z.number().int().min(1).max(1000000).nullable().optional(),
    enabled: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(1000000).optional(),
  })
  .strict();

const updateBodySchema = z.object({ enabled: z.boolean() }).strict();

export function registerRewardRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const featureGuard = makeFeatureFlagGuard(db)(REWARDS_FLAG);
  const adminWriteGuard = makeAdminWriteGuard(db, {
    deniedAction: 'admin.reward.write_denied',
    targetType: 'reward',
    targetId: (req) => {
      const params = req.params as { code?: unknown } | undefined;
      return typeof params?.code === 'string' ? params.code : null;
    },
  });

  // ---------- 用户端（受 v04.rewards 控制，且需已批准）----------
  app.get(API_PATHS.rewards, { preHandler: [requireUser, featureGuard] }, async (req) => {
    return listRewards(db, getAuthUser(req).user.id);
  });

  app.get(API_PATHS.rewardsHistory, { preHandler: [requireUser, featureGuard] }, async (req) => {
    const { page, pageSize } = parseOrThrow(historyQuerySchema, req.query);
    return listRewardHistory(db, getAuthUser(req).user.id, page, pageSize);
  });

  app.post(API_PATHS.rewardRedeem, { preHandler: [requireUser, featureGuard] }, async (req) => {
    const { code } = parseOrThrow(codeParamsSchema, req.params);
    const body = parseOrThrow(redeemBodySchema, req.body);
    return redeemReward(db, getAuthUser(req).user.id, code, body.idempotencyKey);
  });

  // ---------- 管理后台 ----------
  app.get(API_PATHS.adminRewards, { preHandler: requireAdmin }, async () => {
    return { items: await listAdminRewards(db) };
  });

  app.post(API_PATHS.adminRewards, { preHandler: [requireAdmin, adminWriteGuard] }, async (req, reply) => {
    const body = parseOrThrow(createBodySchema, req.body);
    const { admin } = getAuthAdmin(req);
    const result = await createAdminReward(db, {
      ...body,
      admin,
      ip: requestMeta(req).ip,
    });
    return reply.code(201).send(result);
  });

  app.patch(API_PATHS.adminReward, { preHandler: [requireAdmin, adminWriteGuard] }, async (req) => {
    const { code } = parseOrThrow(codeParamsSchema, req.params);
    const body = parseOrThrow(updateBodySchema, req.body);
    const { admin } = getAuthAdmin(req);
    return updateAdminRewardEnabled(db, {
      admin,
      code,
      enabled: body.enabled,
      ip: requestMeta(req).ip,
    });
  });

  app.get(API_PATHS.adminRewardRedemptions, { preHandler: requireAdmin }, async (req) => {
    const query = parseOrThrow(adminRedemptionsQuerySchema, req.query);
    return listAdminRewardRedemptions(db, query);
  });
}
