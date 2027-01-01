import {
  API_PATHS,
  ERROR_CODES,
  LEADERBOARD_SCOPES,
  type LeaderboardResponse,
  type PrivacySettingsResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context';
import { AppError } from '../errors';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { routeRateLimit } from '../lib/route-rate-limits';
import { LEADERBOARD_FLAG, getLeaderboard, getPrivacySettings, updatePrivacySettings } from '../services/leaderboard';
import { getAuthUser, requestMeta } from '../types';

const scopeQuerySchema = z.object({ scope: z.enum(LEADERBOARD_SCOPES) }).strict();
const privacyUpdateSchema = z.object({ leaderboardOptIn: z.boolean() }).strict();

/**
 * V1.1 M5.2：真实榜单 + 隐私设置（受 v11.leaderboard 门禁，默认关闭）。
 * GET /api/leaderboard?scope=friends|team；GET/PATCH /api/me/privacy。
 * 鉴权先于 flag 守卫：未登录 401；flag 关闭 403 FEATURE_DISABLED。
 */
export function registerLeaderboardRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireLeaderboard = makeFeatureFlagGuard(db)(LEADERBOARD_FLAG);
  const leaderboardLimit = { rateLimit: routeRateLimit('leaderboard', { byUser: true }) };
  const privacyLimit = { rateLimit: routeRateLimit('mePrivacy', { byUser: true }) };

  app.get(
    API_PATHS.leaderboard,
    { preHandler: [requireUser, requireLeaderboard], config: leaderboardLimit },
    async (req, reply) => {
      const parsed = scopeQuerySchema.safeParse(req.query ?? {});
      if (!parsed.success) {
        throw new AppError(400, ERROR_CODES.LEADERBOARD_SCOPE_INVALID, 'Invalid leaderboard scope');
      }
      reply.header('cache-control', 'no-store');
      const response: LeaderboardResponse = await getLeaderboard(db, getAuthUser(req).user.id, parsed.data.scope);
      return response;
    },
  );

  app.get(
    API_PATHS.mePrivacy,
    { preHandler: [requireUser, requireLeaderboard], config: privacyLimit },
    async (req, reply) => {
      reply.header('cache-control', 'no-store');
      const response: PrivacySettingsResponse = await getPrivacySettings(db, getAuthUser(req).user.id);
      return response;
    },
  );

  app.patch(
    API_PATHS.mePrivacy,
    { preHandler: [requireUser, requireLeaderboard], config: privacyLimit },
    async (req, reply) => {
      const parsed = privacyUpdateSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(400, ERROR_CODES.PRIVACY_UPDATE_INVALID, 'Invalid privacy settings');
      }
      reply.header('cache-control', 'no-store');
      const response: PrivacySettingsResponse = await updatePrivacySettings(
        db,
        getAuthUser(req).user.id,
        parsed.data,
        { ip: requestMeta(req).ip },
      );
      return response;
    },
  );
}
