import type { Db } from '@hash-play/database';
import type { FastifyRequest, preHandlerHookHandler } from 'fastify';
import { AppError } from '../errors';
import { writeAudit } from './audit';
import { normalizeAdminRole } from '../services/admin';
import { requestMeta } from '../types';

/**
 * 仅 super_admin / operator 可写；其他角色（viewer）写先持久化拒绝审计再返回 403 ADMIN_FORBIDDEN。
 * 需放在 requireAdmin 之后。
 */
export function makeAdminWriteGuard(
  db: Db,
  opts: {
    deniedAction: string;
    targetType: string;
    targetId?: (req: FastifyRequest) => string | null;
    meta?: (req: FastifyRequest) => Record<string, unknown>;
  },
): preHandlerHookHandler {
  return async (req) => {
    if (req.auth?.kind !== 'admin') {
      throw new AppError(401, 'UNAUTHORIZED', 'Admin authentication required');
    }
    const admin = req.auth.actor;
    const role = normalizeAdminRole(admin.role);
    if (role !== 'super_admin' && role !== 'operator') {
      await writeAudit(db, {
        actorType: 'admin',
        actorId: admin.id,
        actorLabel: admin.username,
        action: opts.deniedAction,
        targetType: opts.targetType,
        targetId: opts.targetId?.(req) ?? null,
        meta: {
          role,
          method: req.method,
          path: req.url.split('?')[0],
          ...(opts.meta?.(req) ?? {}),
        },
        ip: requestMeta(req).ip,
      });
      throw new AppError(403, 'ADMIN_FORBIDDEN', 'Insufficient admin role');
    }
  };
}
