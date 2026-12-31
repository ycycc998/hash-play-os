import { and, isNotNull, lt } from 'drizzle-orm';
import { sessions, type Db } from '@hash-play/database';

export interface CleanupSessionsOptions {
  now?: Date;
  /** 已吊销会话保留天数（默认 7 天；超过后清理） */
  revokedRetentionDays?: number;
}

export interface CleanupSessionsResult {
  deletedExpired: number;
  deletedRevoked: number;
  totalDeleted: number;
}

/**
 * 清理过期会话与超过保留期的已吊销会话（幂等；仅删除 sessions 表，不触碰用户/积分等业务数据）。
 */
export async function cleanupSessions(
  db: Db,
  options: CleanupSessionsOptions = {},
): Promise<CleanupSessionsResult> {
  const now = options.now ?? new Date();
  const retentionDays = options.revokedRetentionDays ?? 7;
  const revokedCutoff = new Date(now.getTime() - Math.max(0, retentionDays) * 24 * 60 * 60 * 1000);
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const expired = await txDb
      .delete(sessions)
      .where(lt(sessions.expiresAt, now))
      .returning({ id: sessions.id });
    const revoked = await txDb
      .delete(sessions)
      .where(and(isNotNull(sessions.revokedAt), lt(sessions.revokedAt, revokedCutoff)))
      .returning({ id: sessions.id });
    return {
      deletedExpired: expired.length,
      deletedRevoked: revoked.length,
      totalDeleted: expired.length + revoked.length,
    };
  });
}
