import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { API_PATHS } from '@hash-play/shared-types';
import type { AppContext } from '../context';
import { parseOrThrow } from '../errors';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import {
  ACHIEVEMENTS_FLAG,
  claimAchievement,
  listAchievements,
  listAdminAchievements,
  updateAdminAchievementEnabled,
} from '../services/achievements';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';

const codeParamsSchema = z
  .object({ code: z.string().trim().min(1).max(64).regex(/^[a-z0-9_]+$/) })
  .strict();

const updateBodySchema = z.object({ enabled: z.boolean() }).strict();

export function registerAchievementRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const featureGuard = makeFeatureFlagGuard(db)(ACHIEVEMENTS_FLAG);
  const adminWriteGuard = makeAdminWriteGuard(db, {
    deniedAction: 'admin.achievement.write_denied',
    targetType: 'achievement',
    targetId: (req) => {
      const params = req.params as { code?: unknown } | undefined;
      return typeof params?.code === 'string' ? params.code : null;
    },
  });

  // ---------- 用户端（受 v04.achievements 控制）----------
  app.get(API_PATHS.achievements, { preHandler: [requireUser, featureGuard] }, async (req) => {
    return listAchievements(db, getAuthUser(req).user.id);
  });

  app.post(API_PATHS.achievementClaim, { preHandler: [requireUser, featureGuard] }, async (req) => {
    const { code } = parseOrThrow(codeParamsSchema, req.params);
    return claimAchievement(db, getAuthUser(req).user.id, code);
  });

  // ---------- 管理后台 ----------
  app.get(API_PATHS.adminAchievements, { preHandler: requireAdmin }, async () => {
    return { items: await listAdminAchievements(db) };
  });

  app.patch(API_PATHS.adminAchievement, { preHandler: [requireAdmin, adminWriteGuard] }, async (req) => {
    const { code } = parseOrThrow(codeParamsSchema, req.params);
    const body = parseOrThrow(updateBodySchema, req.body);
    const { admin } = getAuthAdmin(req);
    return updateAdminAchievementEnabled(db, {
      admin,
      code,
      enabled: body.enabled,
      ip: requestMeta(req).ip,
    });
  });
}
