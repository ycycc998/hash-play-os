import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import {
  AD_EVENT_TYPES,
  AD_FLAG,
  AD_LANGUAGES,
  AD_LIMITS,
  AD_PROVIDERS,
  API_PATHS,
  ERROR_CODES,
  isPlainTextAdDisclaimer,
} from '@hash-play/shared-types';
import type { AppContext } from '../context';
import { AppError, parseOrThrow } from '../errors';
import { writeAudit } from '../lib/audit';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { routeRateLimit } from '../lib/route-rate-limits';
import { normalizeAdminRole } from '../services/admin';
import {
  adStats,
  assertAdsEnabled,
  disableAllPlacements,
  getPlacement,
  listPlacements,
  publicPlacements,
  recordAdEvent,
  updatePlacement,
} from '../services/ads';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';

const code = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/);
const codeParams = z.object({ code }).strict();
// 纯文本声明：拒绝标签与链接，避免借配置注入脚本或外链素材
const disclaimer = z.string().trim().min(1).max(AD_LIMITS.maxDisclaimerLength)
  .refine(isPlainTextAdDisclaimer, { message: 'Plain text without links only' });
const config = z.object({ languages: z.array(z.enum(AD_LANGUAGES)).max(AD_LANGUAGES.length).optional(), disclaimer: disclaimer.optional(), disclaimerEn: disclaimer.optional() }).strict();
const updateBody = z
  .object({
    enabled: z.boolean().optional(),
    dailyCap: z.number().int().min(0).max(AD_LIMITS.maxDailyCap).optional(),
    provider: z.enum(AD_PROVIDERS).optional(),
    config: config.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });
const killSwitchBody = z.object({}).strict();
const eventBody = z.object({ placementCode: code, eventType: z.enum(AD_EVENT_TYPES) }).strict();
const statsQuery = z.object({ days: z.coerce.number().int().min(1).max(AD_LIMITS.maxStatsDays).default(7) }).strict();

/** M4-B20 广告管理骨架（默认关闭且需审批；写操作仅 super_admin；无第三方 SDK）。 */
export function registerAdRoutes(
  app: FastifyInstance,
  { db }: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const adsOn = makeFeatureFlagGuard(db)(AD_FLAG);
  const userAdsOn: preHandlerHookHandler = async () => assertAdsEnabled(db);
  const superAdmin: preHandlerHookHandler = async (req) => {
    const { admin } = getAuthAdmin(req);
    const role = normalizeAdminRole(admin.role);
    if (role !== 'super_admin') {
      await writeAudit(db, { actorType: 'admin', actorId: admin.id, actorLabel: admin.username, action: 'admin.ads.write_denied', targetType: 'ad_placement', targetId: null, meta: { role, method: req.method, path: req.url.split('?')[0] }, ip: requestMeta(req).ip });
      throw new AppError(403, ERROR_CODES.ADMIN_FORBIDDEN, 'Only super_admin can manage ads');
    }
  };
  const read = { preHandler: [requireAdmin, adsOn] };

  app.get(API_PATHS.adsPlacements, { preHandler: [requireUser, userAdsOn] }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    return publicPlacements(db, getAuthUser(req).user.id);
  });
  app.post(
    API_PATHS.adsEvents,
    { preHandler: [requireUser, userAdsOn], config: { rateLimit: routeRateLimit('adEvent', { byUser: true }) } },
    async (req) => {
      const body = parseOrThrow(eventBody, req.body);
      return recordAdEvent(db, getAuthUser(req).user.id, body.placementCode, body.eventType);
    },
  );

  app.get(API_PATHS.adminAdPlacements, read, async () => listPlacements(db));
  app.get(API_PATHS.adminAdPlacement, read, async (req) => getPlacement(db, parseOrThrow(codeParams, req.params).code));
  app.patch(API_PATHS.adminAdPlacement, { preHandler: [requireAdmin, adsOn, superAdmin] }, async (req) => {
    const params = parseOrThrow(codeParams, req.params);
    return updatePlacement(db, getAuthAdmin(req).admin, params.code, parseOrThrow(updateBody, req.body));
  });
  app.post(API_PATHS.adminAdKillSwitch, { preHandler: [requireAdmin, adsOn, superAdmin] }, async (req) => {
    parseOrThrow(killSwitchBody, req.body ?? {});
    return disableAllPlacements(db, getAuthAdmin(req).admin);
  });
  app.get(API_PATHS.adminAdStats, read, async (req) => adStats(db, parseOrThrow(statsQuery, req.query).days));
}
