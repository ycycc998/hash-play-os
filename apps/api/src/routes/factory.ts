import {
  API_PATHS,
  type AdminGameFactoryDraftResponse,
  type AdminGameFactoryDraftsResponse,
  type AdminGameFactoryPublishResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { AppError, parseOrThrow } from '../errors';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { idParamsSchema } from '../schemas';
import { normalizeAdminRole } from '../services/admin';
import {
  FACTORY_FLAG,
  createFactoryDraft,
  listFactoryDrafts,
  publishFactoryDraft,
  validateFactoryDraft,
} from '../services/factory';
import { getAuthAdmin, requestMeta } from '../types';
import { writeAudit } from '../lib/audit';

/**
 * V1.0 M4-B16：游戏工厂配置器（受 v10.factory 门禁）。
 * 全部管理员可读草稿；创建/校验仅 super_admin/operator；发布仅 super_admin（拒绝先审计再 403）。
 */
export function registerFactoryRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireFactory = makeFeatureFlagGuard(db)(FACTORY_FLAG);
  const draftWriteDenied = makeAdminWriteGuard(db, {
    deniedAction: 'admin.factory.write_denied',
    targetType: 'game_factory_draft',
    targetId: (req) => {
      const params = req.params as { id?: string } | undefined;
      return typeof params?.id === 'string' ? params.id : null;
    },
  });
  const publishGuard: preHandlerHookHandler = async (req) => {
    const { admin } = getAuthAdmin(req);
    const role = normalizeAdminRole(admin.role);
    if (role !== 'super_admin') {
      const params = req.params as { id?: string } | undefined;
      await writeAudit(db, {
        actorType: 'admin',
        actorId: admin.id,
        actorLabel: admin.username,
        action: 'admin.factory.write_denied',
        targetType: 'game_factory_draft',
        targetId: typeof params?.id === 'string' ? params.id : null,
        meta: { role, method: req.method, path: req.url.split('?')[0], action: 'publish' },
        ip: requestMeta(req).ip,
      });
      throw new AppError(403, 'ADMIN_FORBIDDEN', 'Only super_admin can publish factory drafts');
    }
  };

  app.get(
    API_PATHS.adminFactoryDrafts,
    { preHandler: [requireAdmin, requireFactory] },
    async () => {
      const response: AdminGameFactoryDraftsResponse = await listFactoryDrafts(db);
      return response;
    },
  );

  app.post(
    API_PATHS.adminFactoryDrafts,
    { preHandler: [requireAdmin, requireFactory, draftWriteDenied] },
    async (req, reply) => {
      const { admin } = getAuthAdmin(req);
      const draft = await createFactoryDraft(db, {
        admin,
        body: req.body,
        ip: requestMeta(req).ip,
      });
      const response: AdminGameFactoryDraftResponse = { draft };
      return reply.code(201).send(response);
    },
  );

  app.post(
    API_PATHS.adminFactoryDraftValidate,
    { preHandler: [requireAdmin, requireFactory, draftWriteDenied] },
    async (req) => {
      const { id } = parseOrThrow(idParamsSchema, req.params);
      const { admin } = getAuthAdmin(req);
      const draft = await validateFactoryDraft(db, { admin, draftId: id, ip: requestMeta(req).ip });
      const response: AdminGameFactoryDraftResponse = { draft };
      return response;
    },
  );

  app.post(
    API_PATHS.adminFactoryDraftPublish,
    { preHandler: [requireAdmin, requireFactory, publishGuard] },
    async (req) => {
      const { id } = parseOrThrow(idParamsSchema, req.params);
      const { admin } = getAuthAdmin(req);
      const response: AdminGameFactoryPublishResponse = await publishFactoryDraft(db, {
        admin,
        draftId: id,
        ip: requestMeta(req).ip,
      });
      return response;
    },
  );
}
