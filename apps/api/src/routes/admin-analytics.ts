import { API_PATHS, type AdminAnalyticsChannelsResponse, type AdminAnalyticsOverviewResponse } from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { parseOrThrow } from '../errors';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { analyticsOverviewQuerySchema, analyticsQuerySchema } from '../schemas';
import {
  ANALYTICS_FLAG,
  getAnalyticsOverview,
  getChannelAnalytics,
  resolveFunnelRange,
} from '../services/analytics';

/**
 * V0.5 M4-B10 渠道分析与运营统计看板（只读；viewer 可读）。
 * 受 v05.analytics 门禁；时间范围按 Asia/Phnom_Penh 自然日（UTC+7），跨度强制 ≤ 90 天。
 */
export function registerAdminAnalyticsRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireAnalytics = makeFeatureFlagGuard(db)(ANALYTICS_FLAG);

  app.get(
    API_PATHS.adminAnalyticsChannels,
    { preHandler: [requireAdmin, requireAnalytics] },
    async (request) => {
      const query = parseOrThrow(analyticsQuerySchema, request.query);
      const range = resolveFunnelRange(query.from, query.to);
      const response: AdminAnalyticsChannelsResponse = await getChannelAnalytics(db, range, query.granularity);
      return response;
    },
  );

  app.get(
    API_PATHS.adminAnalyticsOverview,
    { preHandler: [requireAdmin, requireAnalytics] },
    async (request) => {
      const query = parseOrThrow(analyticsOverviewQuerySchema, request.query);
      const range = resolveFunnelRange(query.from, query.to);
      const response: AdminAnalyticsOverviewResponse = await getAnalyticsOverview(db, range);
      return response;
    },
  );
}
