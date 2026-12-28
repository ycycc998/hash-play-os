import { auditLogs, type Db } from '@hash-play/database';

export interface AuditInput {
  actorType: 'user' | 'admin' | 'system';
  actorId?: string | null;
  actorLabel?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  meta?: Record<string, unknown> | null;
  ip?: string | null;
}

/** 写入审计日志。事务中调用时可传入 tx（类型上按 Db 使用）。 */
export async function writeAudit(db: Db, input: AuditInput): Promise<void> {
  await db.insert(auditLogs).values({
    actorType: input.actorType,
    actorId: input.actorId ?? null,
    actorLabel: input.actorLabel ?? null,
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    meta: input.meta ?? null,
    ip: input.ip ?? null,
  });
}
