import type { AdminRow, UserRow } from '@hash-play/database';
import { ERROR_CODES } from '@hash-play/shared-types';
import type { FastifyRequest } from 'fastify';
import { AppError } from './errors';

export type AuthContext =
  | { kind: 'user'; actor: UserRow; sessionId: string }
  | { kind: 'admin'; actor: AdminRow; sessionId: string };

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export function getAuthUser(request: FastifyRequest): { user: UserRow; sessionId: string } {
  if (request.auth?.kind !== 'user') {
    throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Authentication required');
  }
  return { user: request.auth.actor, sessionId: request.auth.sessionId };
}

export function getAuthAdmin(request: FastifyRequest): { admin: AdminRow; sessionId: string } {
  if (request.auth?.kind !== 'admin') {
    throw new AppError(401, ERROR_CODES.UNAUTHORIZED, 'Admin authentication required');
  }
  return { admin: request.auth.actor, sessionId: request.auth.sessionId };
}

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

export function requestMeta(request: FastifyRequest): RequestMeta {
  const ua = request.headers['user-agent'];
  return {
    ip: request.ip ?? null,
    userAgent: typeof ua === 'string' ? ua.slice(0, 256) : null,
  };
}
