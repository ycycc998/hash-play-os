import {
  API_PATHS,
  type NotificationPrefsResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context';
import { parseOrThrow } from '../errors';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { routeRateLimit } from '../lib/route-rate-limits';
import {
  NOTIFY_PREFS_FLAG,
  getNotificationPrefs,
  updateNotificationPrefs,
} from '../services/notification-prefs';
import { getAuthUser, requestMeta } from '../types';

// 严格白名单：只允许 task/social/season 三个可关分类；systemEnabled 不在 DTO 内，携带即 400
const updateNotificationPrefsSchema = z
  .object({
    taskEnabled: z.boolean().optional(),
    socialEnabled: z.boolean().optional(),
    seasonEnabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.taskEnabled !== undefined || value.socialEnabled !== undefined || value.seasonEnabled !== undefined,
    'At least one field is required',
  );

/**
 * V1.1 M5.3：通知分类偏好（M5-B09，受 v11.notify_prefs 门禁，默认关闭）。
 * GET/PATCH /api/me/notification-prefs；system 固定开启不可关闭（携带 systemEnabled 返回 400 VALIDATION_ERROR）。
 */
export function registerNotificationPrefsRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requirePrefs = makeFeatureFlagGuard(db)(NOTIFY_PREFS_FLAG);
  const config = { rateLimit: routeRateLimit('meNotificationPrefs', { byUser: true }) };

  app.get(API_PATHS.meNotificationPrefs, { preHandler: [requireUser, requirePrefs], config }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const response: NotificationPrefsResponse = await getNotificationPrefs(db, getAuthUser(req).user.id);
    return response;
  });

  app.patch(API_PATHS.meNotificationPrefs, { preHandler: [requireUser, requirePrefs], config }, async (req, reply) => {
    const body = parseOrThrow(updateNotificationPrefsSchema, req.body ?? {});
    reply.header('cache-control', 'no-store');
    const response: NotificationPrefsResponse = await updateNotificationPrefs(
      db,
      getAuthUser(req).user.id,
      body,
      { ip: requestMeta(req).ip },
    );
    return response;
  });
}
