import { API_PATHS, type CollectionResponse } from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { COLLECTION_FLAG, getCollection } from '../services/collection';
import { getAuthUser } from '../types';

/**
 * V1.1 M5.3：收藏聚合（M5-B08，受 v11.collection 门禁，默认关闭）。
 * 只读聚合，无写入口、无交易/赠送/奖励；未登录 401，flag 关 403 FEATURE_DISABLED。
 */
export function registerCollectionRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireCollection = makeFeatureFlagGuard(db)(COLLECTION_FLAG);

  app.get(API_PATHS.collection, { preHandler: [requireUser, requireCollection] }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const response: CollectionResponse = await getCollection(db, getAuthUser(req).user.id);
    return response;
  });
}
