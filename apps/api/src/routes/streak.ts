import { API_PATHS, type StreakStatusResponse } from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { STREAK_FLAG, getStreakStatus } from '../services/streak';
import { getAuthUser } from '../types';

/**
 * V1.1 M5-B04：7 日连签状态（受 v11.streak 门禁，默认关闭）。
 * 不新增独立领取入口：签到仍由 POST /api/tasks/daily_signin/claim 触发并同事务推进连签。
 */
export function registerStreakRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireStreak = makeFeatureFlagGuard(db)(STREAK_FLAG);

  app.get(API_PATHS.streak, { preHandler: [requireUser, requireStreak] }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const response: StreakStatusResponse = await getStreakStatus(db, getAuthUser(req).user.id);
    return response;
  });
}
