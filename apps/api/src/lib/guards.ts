import { eq } from 'drizzle-orm';
import { admins, users, type Db } from '@hash-play/database';
import { ERROR_CODES, type AdminRole } from '@hash-play/shared-types';
import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { AppError } from '../errors';
import { normalizeAdminRole } from '../services/admin';
import { extractBearerToken, findActiveSession } from './session';

/** 用户会话鉴权：不透明 token → 有效会话 → active 用户 */
export function makeRequireUser(db: Db): preHandlerHookHandler {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    const token = extractBearerToken(request);
    if (!token) throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required');

    const session = await findActiveSession(db, 'user', token);
    if (!session) throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Session is invalid or expired');

    const [user] = await db.select().from(users).where(eq(users.id, session.subjectId)).limit(1);
    if (!user) throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Session is invalid or expired');
    if (user.status !== 'active') throw new AppError(403, ERROR_CODES.USER_BANNED, 'User is banned');

    await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, user.id));
    request.auth = { kind: 'user', actor: user, sessionId: session.id };
  };
}

/** 管理员会话鉴权：独立于用户会话，subject_type = admin */
export function makeRequireAdmin(db: Db): preHandlerHookHandler {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    const token = extractBearerToken(request);
    if (!token) throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Admin authentication required');

    const session = await findActiveSession(db, 'admin', token);
    if (!session) throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Admin session is invalid or expired');

    const [admin] = await db.select().from(admins).where(eq(admins.id, session.subjectId)).limit(1);
    if (!admin || admin.status !== 'active') {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Admin session is invalid or expired');
    }
    request.auth = { kind: 'admin', actor: admin, sessionId: session.id };
  };
}

/** RBAC 预留：当前 super_admin / operator 可写，viewer 只读 */
export function requireAdminRole(...allowed: AdminRole[]): preHandlerHookHandler {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    if (request.auth?.kind !== 'admin') {
      throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Admin authentication required');
    }
    const role = normalizeAdminRole(request.auth.actor.role);
    if (!allowed.includes(role)) {
      throw new AppError(403, ERROR_CODES.ADMIN_FORBIDDEN, 'Insufficient admin role');
    }
  };
}
