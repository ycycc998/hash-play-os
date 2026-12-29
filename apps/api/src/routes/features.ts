import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { API_PATHS } from '@hash-play/shared-types';
import type { AppContext } from '../context';
import { AppError, parseOrThrow } from '../errors';
import { writeAudit } from '../lib/audit';
import { getAuthAdmin } from '../types';
import { changeFeature, featureView, isFeatureEnabled, listFeatures } from '../services/features';

const keyParams = z.object({ key: z.string().min(1).max(128) }).strict();
export function registerFeatureRoutes(app: FastifyInstance, { db }: AppContext, requireUser: preHandlerHookHandler, requireAdmin: preHandlerHookHandler) {
  const writer: preHandlerHookHandler = async req => {
    const { admin } = getAuthAdmin(req);
    if (admin.role !== 'super_admin') {
      await writeAudit(db, { actorType: 'admin', actorId: admin.id, action: 'admin.feature.write_denied', targetType: 'feature_flag',
        targetId: (req.params as { key: string }).key, meta: { role: admin.role, method: req.method } });
      throw new AppError(403, 'ADMIN_FORBIDDEN', 'Insufficient admin role');
    }
  };
  app.get(API_PATHS.features, { preHandler: requireUser }, async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    return { items: (await listFeatures(db)).map(f => ({ key: f.key, enabled: isFeatureEnabled(f) })) };
  });
  app.get(API_PATHS.adminFeatures, { preHandler: requireAdmin }, async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    return { items: (await listFeatures(db)).map(featureView) };
  });
  app.patch(API_PATHS.adminFeature, { preHandler: [requireAdmin, writer] }, async req => {
    const { key } = parseOrThrow(keyParams, req.params);
    const { enabled } = parseOrThrow(z.object({ enabled: z.boolean() }).strict(), req.body);
    return { feature: await changeFeature(db, key, getAuthAdmin(req).admin.id, 'update', enabled) };
  });
  app.post(API_PATHS.adminFeatureApprove, { preHandler: [requireAdmin, writer] }, async req => {
    const { key } = parseOrThrow(keyParams, req.params);
    parseOrThrow(z.object({}).strict(), req.body ?? {});
    return { feature: await changeFeature(db, key, getAuthAdmin(req).admin.id, 'approve') };
  });
}
