import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { API_PATHS, COSMETIC_TYPES, ERROR_CODES, type UpdateCosmeticsRequest } from '@hash-play/shared-types';
import type { AppContext } from '../context';
import { AppError, parseOrThrow } from '../errors';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import {
  COSMETICS_FLAG,
  createAdminCosmetic,
  grantCosmeticToUser,
  listAdminCosmetics,
  listUserCosmetics,
  updateAdminCosmeticEnabled,
  updateUserCosmetics,
} from '../services/cosmetics';
import { normalizeAdminRole } from '../services/admin';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';

const codeString = z.string().trim().min(1).max(64).regex(/^[a-z0-9_]+$/);
const codeParamsSchema = z.object({ code: codeString }).strict();
const idParamsSchema = z.object({ id: z.string().uuid() }).strict();

const updateMineBodySchema = z
  .object({
    avatar: codeString.nullable().optional(),
    frame: codeString.nullable().optional(),
    badge: codeString.nullable().optional(),
    // 兼容旧草案字段名 avatarCode / frameCode / badgeCode
    avatarCode: codeString.nullable().optional(),
    frameCode: codeString.nullable().optional(),
    badgeCode: codeString.nullable().optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.avatar !== undefined ||
      v.frame !== undefined ||
      v.badge !== undefined ||
      v.avatarCode !== undefined ||
      v.frameCode !== undefined ||
      v.badgeCode !== undefined,
    'At least one cosmetic slot is required',
  )
  .refine(
    (v) =>
      !(v.avatar !== undefined && v.avatarCode !== undefined) &&
      !(v.frame !== undefined && v.frameCode !== undefined) &&
      !(v.badge !== undefined && v.badgeCode !== undefined),
    'Duplicate cosmetic slot',
  );

const createBodySchema = z
  .object({
    code: codeString,
    type: z.enum(COSMETIC_TYPES),
    name: z.string().trim().min(1).max(64),
    nameKey: z.string().trim().min(1).max(128),
    assetKey: codeString,
    enabled: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(1000000).optional(),
    memberOnly: z.boolean().optional(),
  })
  .strict();

const updateBodySchema = z
  .object({ enabled: z.boolean().optional(), memberOnly: z.boolean().optional() })
  .strict()
  .refine((v) => v.enabled !== undefined || v.memberOnly !== undefined, 'At least one field is required');
const grantBodySchema = z.object({ cosmeticCode: codeString }).strict();

/** 会员专属标记与会员配置同级：仅 super_admin 可改。 */
function requireSuperAdminForMemberOnly(role: string, memberOnly: boolean | undefined): boolean | undefined {
  if (memberOnly !== undefined && normalizeAdminRole(role) !== 'super_admin') {
    throw new AppError(403, ERROR_CODES.ADMIN_FORBIDDEN, 'Only super_admin can change member-only cosmetics');
  }
  return memberOnly;
}

export function registerCosmeticRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const featureGuard = makeFeatureFlagGuard(db)(COSMETICS_FLAG);
  const adminWriteGuard = makeAdminWriteGuard(db, {
    deniedAction: 'admin.cosmetic.write_denied',
    targetType: 'cosmetic',
    targetId: (req) => {
      const params = req.params as { code?: unknown } | undefined;
      return typeof params?.code === 'string' ? params.code : null;
    },
  });

  // ---------- 用户端（受 v04.cosmetics 控制）----------
  app.get(API_PATHS.cosmetics, { preHandler: [requireUser, featureGuard] }, async (req) => {
    return listUserCosmetics(db, getAuthUser(req).user.id);
  });
  // 兼容 M4_TASKS / M4_SPEC 中的旧路径别名
  app.get(API_PATHS.profileCosmetics, { preHandler: [requireUser, featureGuard] }, async (req) => {
    return listUserCosmetics(db, getAuthUser(req).user.id);
  });

  app.patch(API_PATHS.meCosmetics, { preHandler: [requireUser, featureGuard] }, async (req) => {
    const body = parseOrThrow(updateMineBodySchema, req.body);
    const input: UpdateCosmeticsRequest = {};
    const avatar = body.avatar !== undefined ? body.avatar : body.avatarCode;
    const frame = body.frame !== undefined ? body.frame : body.frameCode;
    const badge = body.badge !== undefined ? body.badge : body.badgeCode;
    if (avatar !== undefined) input.avatar = avatar;
    if (frame !== undefined) input.frame = frame;
    if (badge !== undefined) input.badge = badge;
    return updateUserCosmetics(db, getAuthUser(req).user.id, input);
  });

  // ---------- 管理后台 ----------
  app.get(API_PATHS.adminCosmetics, { preHandler: requireAdmin }, async () => {
    return { items: await listAdminCosmetics(db) };
  });

  app.post(API_PATHS.adminCosmetics, { preHandler: [requireAdmin, adminWriteGuard] }, async (req, reply) => {
    const body = parseOrThrow(createBodySchema, req.body);
    const { admin } = getAuthAdmin(req);
    const result = await createAdminCosmetic(db, {
      admin,
      code: body.code,
      type: body.type,
      name: body.name,
      nameKey: body.nameKey,
      assetKey: body.assetKey,
      enabled: body.enabled ?? true,
      memberOnly: requireSuperAdminForMemberOnly(admin.role, body.memberOnly),
      sortOrder: body.sortOrder ?? 0,
      ip: requestMeta(req).ip,
    });
    return reply.code(201).send(result);
  });

  app.patch(API_PATHS.adminCosmetic, { preHandler: [requireAdmin, adminWriteGuard] }, async (req) => {
    const { code } = parseOrThrow(codeParamsSchema, req.params);
    const body = parseOrThrow(updateBodySchema, req.body);
    const { admin } = getAuthAdmin(req);
    return updateAdminCosmeticEnabled(db, {
      admin,
      code,
      enabled: body.enabled,
      memberOnly: requireSuperAdminForMemberOnly(admin.role, body.memberOnly),
      ip: requestMeta(req).ip,
    });
  });

  app.post(API_PATHS.adminUserCosmetics, { preHandler: [requireAdmin, adminWriteGuard] }, async (req) => {
    const { id } = parseOrThrow(idParamsSchema, req.params);
    const body = parseOrThrow(grantBodySchema, req.body);
    const { admin } = getAuthAdmin(req);
    return grantCosmeticToUser(db, {
      admin,
      userId: id,
      cosmeticCode: body.cosmeticCode,
      ip: requestMeta(req).ip,
    });
  });
}
