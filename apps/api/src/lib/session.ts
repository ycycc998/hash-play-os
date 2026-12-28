import { randomUUID } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { sessions, type Db, type SessionRow } from '@hash-play/database';
import type { FastifyRequest } from 'fastify';
import { sha256Hex, randomToken } from './crypto';

export type SubjectType = 'user' | 'admin';

export interface CreateSessionInput {
  subjectType: SubjectType;
  subjectId: string;
  ttlMs: number;
  ip?: string | null;
  userAgent?: string | null;
}

export interface CreatedSession {
  sessionId: string;
  token: string;
  expiresAt: Date;
}

/** 创建不透明随机 token 会话；数据库只保存 SHA-256 哈希 */
export async function createSession(db: Db, input: CreateSessionInput): Promise<CreatedSession> {
  const id = randomUUID();
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + input.ttlMs);
  await db.insert(sessions).values({
    id,
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    tokenHash: sha256Hex(token),
    expiresAt,
    ip: input.ip ?? null,
    userAgent: input.userAgent?.slice(0, 256) ?? null,
  });
  return { sessionId: id, token, expiresAt };
}

/** 从 Authorization: Bearer <token> 中取出 token；格式不对返回 null */
export function extractBearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+([A-Za-z0-9_-]{20,512})$/.exec(header.trim());
  return match ? match[1] : null;
}

/** 查找未吊销且未过期的会话，并刷新 last_used_at */
export async function findActiveSession(
  db: Db,
  subjectType: SubjectType,
  token: string,
): Promise<SessionRow | null> {
  const tokenHash = sha256Hex(token);
  const [session] = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        eq(sessions.subjectType, subjectType),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date()),
      ),
    )
    .limit(1);
  if (!session) return null;

  const now = new Date();
  await db.update(sessions).set({ lastUsedAt: now }).where(eq(sessions.id, session.id));
  return session;
}

/** 吊销单条会话（登出） */
export async function revokeSession(db: Db, sessionId: string): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
}

/** 吊销某主体的全部有效会话（封禁用户、禁用管理员等） */
export async function revokeAllSubjectSessions(db: Db, subjectType: SubjectType, subjectId: string): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(
      and(eq(sessions.subjectType, subjectType), eq(sessions.subjectId, subjectId), isNull(sessions.revokedAt)),
    );
}
