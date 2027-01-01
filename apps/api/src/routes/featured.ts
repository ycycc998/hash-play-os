import { API_PATHS, type FeaturedTodayResponse } from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { FEATURED_FLAG, getFeaturedToday } from '../services/featured';
import { getAuthUser } from '../types';

/**
 * V1.1 M5.2：今日精选（M5-B07，受 v11.featured 门禁，默认关闭）。
 * 无可用玩法时返回 200 { gameCode: null, completedToday: false }（不做假入口）。
 */
export function registerFeaturedRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireFeatured = makeFeatureFlagGuard(db)(FEATURED_FLAG);

  app.get(API_PATHS.featuredToday, { preHandler: [requireUser, requireFeatured] }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const response: FeaturedTodayResponse = await getFeaturedToday(db, getAuthUser(req).user.id);
    return response;
  });
}
