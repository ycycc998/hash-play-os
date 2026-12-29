import {
  API_PATHS,
  type AdminTagResponse,
  type AdminTagsResponse,
  type AdminUserNoteResponse,
  type AdminUserNotesResponse,
  type AdminUserTagsResponse,
  type DeleteAdminTagResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { parseOrThrow } from '../errors';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import {
  createTagSchema,
  createUserNoteSchema,
  idParamsSchema,
  setUserTagsSchema,
  tagCodeParamsSchema,
} from '../schemas';
import {
  CRM_FLAG,
  addUserNoteByAdmin,
  createAdminTag,
  deleteAdminTag,
  listAdminTags,
  listUserNotes,
  setUserTagsByAdmin,
} from '../services/crm';
import { getAuthAdmin, requestMeta } from '../types';

const param = (key: 'code' | 'id') => (req: FastifyRequest): string | null => {
  const params = req.params as Record<string, unknown> | undefined;
  const value = params?.[key];
  return typeof value === 'string' ? value : null;
};

/** V0.5 M4-B09 轻量 CRM（受 v05.crm 门禁；全部管理员可读，写仅 super_admin/operator，viewer 拒绝并审计）。 */
export function registerAdminCrmRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireCrm = makeFeatureFlagGuard(db)(CRM_FLAG);
  const writeDenied = (targetType: string, targetId?: (req: FastifyRequest) => string | null) =>
    makeAdminWriteGuard(db, {
      deniedAction: 'admin.crm.write_denied',
      targetType,
      ...(targetId ? { targetId } : {}),
    });

  app.get(API_PATHS.adminTags, { preHandler: [requireAdmin, requireCrm] }, async () => {
    const response: AdminTagsResponse = { items: await listAdminTags(db) };
    return response;
  });

  app.post(
    API_PATHS.adminTags,
    { preHandler: [requireAdmin, requireCrm, writeDenied('user_tag')] },
    async (request, reply) => {
      const body = parseOrThrow(createTagSchema, request.body);
      const { admin } = getAuthAdmin(request);
      const tag = await createAdminTag(db, { admin, name: body.name, ip: requestMeta(request).ip });
      const response: AdminTagResponse = { tag };
      return reply.code(201).send(response);
    },
  );

  app.delete(
    API_PATHS.adminTag,
    { preHandler: [requireAdmin, requireCrm, writeDenied('user_tag', param('code'))] },
    async (request) => {
      const params = parseOrThrow(tagCodeParamsSchema, request.params);
      const { admin } = getAuthAdmin(request);
      const response: DeleteAdminTagResponse = await deleteAdminTag(db, {
        admin,
        code: params.code,
        ip: requestMeta(request).ip,
      });
      return response;
    },
  );

  app.put(
    `${API_PATHS.adminUsers}/:id/tags`,
    { preHandler: [requireAdmin, requireCrm, writeDenied('user', param('id'))] },
    async (request) => {
      const params = parseOrThrow(idParamsSchema, request.params);
      const body = parseOrThrow(setUserTagsSchema, request.body);
      const { admin } = getAuthAdmin(request);
      const response: AdminUserTagsResponse = await setUserTagsByAdmin(db, {
        admin,
        userId: params.id,
        tags: body.tags,
        ip: requestMeta(request).ip,
      });
      return response;
    },
  );

  app.get(
    `${API_PATHS.adminUsers}/:id/notes`,
    { preHandler: [requireAdmin, requireCrm] },
    async (request) => {
      const params = parseOrThrow(idParamsSchema, request.params);
      const response: AdminUserNotesResponse = { items: await listUserNotes(db, params.id) };
      return response;
    },
  );

  app.post(
    `${API_PATHS.adminUsers}/:id/notes`,
    { preHandler: [requireAdmin, requireCrm, writeDenied('user', param('id'))] },
    async (request, reply) => {
      const params = parseOrThrow(idParamsSchema, request.params);
      const body = parseOrThrow(createUserNoteSchema, request.body);
      const { admin } = getAuthAdmin(request);
      const note = await addUserNoteByAdmin(db, {
        admin,
        userId: params.id,
        body: body.body,
        ip: requestMeta(request).ip,
      });
      const response: AdminUserNoteResponse = { note };
      return reply.code(201).send(response);
    },
  );
}
