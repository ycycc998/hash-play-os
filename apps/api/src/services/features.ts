import { eq } from 'drizzle-orm';
import { featureFlags, type Db } from '@hash-play/database';
import type { AdminFeatureItem } from '@hash-play/shared-types';
import { AppError } from '../errors';
import { writeAudit } from '../lib/audit';

export const GAME_FEATURE_FLAGS: Readonly<Record<string, string | undefined>> = {
  'hash-color': 'v04.hash_color', 'lucky-wheel': 'v04.lucky_wheel', 'hash-flip': 'v04.hash_flip',
  'hash-racing': 'v10.games.racing',
};

type Flag = typeof featureFlags.$inferSelect;
export function featureView(flag: Flag): AdminFeatureItem {
  return { ...flag, approvedAt: flag.approvedAt?.toISOString() ?? null, updatedAt: flag.updatedAt.toISOString() };
}
export function isFeatureEnabled(flag: Flag): boolean {
  return flag.enabled && (!flag.requiresApproval || !!(flag.approvedAt && flag.approvedBy));
}
export async function listFeatures(db: Db) {
  return db.select().from(featureFlags).orderBy(featureFlags.key);
}
/** 只读判断开关是否生效（未配置视为关闭）；不抛错，供需要「关 = 旧行为」的分支使用。 */
export async function isFlagOn(db: Db, key: string): Promise<boolean> {
  const [flag] = await db.select().from(featureFlags).where(eq(featureFlags.key, key));
  return !!flag && isFeatureEnabled(flag);
}
/** 在 play 事务内持共享锁；管理端更新提交后新场次不能穿透。 */
export async function assertFeatureEnabled(db: Db, key: string, lock = false): Promise<void> {
  const query = db.select().from(featureFlags).where(eq(featureFlags.key, key));
  const [flag] = await (lock ? query.for('share') : query);
  if (!flag?.enabled) throw new AppError(403, 'FEATURE_DISABLED', 'Feature is disabled');
  if (!isFeatureEnabled(flag)) throw new AppError(403, 'FEATURE_APPROVAL_REQUIRED', 'Feature approval required');
}
export async function changeFeature(db: Db, key: string, adminId: string, action: 'update' | 'approve', enabled?: boolean) {
  // 拒绝结果在事务提交后抛出，确保拒绝审计不会被回滚。
  const result = await db.transaction(async tx => {
    const [before] = await tx.select().from(featureFlags).where(eq(featureFlags.key, key)).for('update');
    if (!before) throw new AppError(404, 'FEATURE_FLAG_NOT_FOUND', 'Feature flag not found');
    if (action === 'update' && enabled && before.requiresApproval && !(before.approvedAt && before.approvedBy)) {
      await writeAudit(tx, { actorType: 'admin', actorId: adminId, action: 'admin.feature.write_denied', targetType: 'feature_flag', targetId: key,
        meta: { reason: 'FEATURE_APPROVAL_REQUIRED', before: featureView(before), requested: { enabled } } });
      return null;
    }
    const [after] = await tx.update(featureFlags).set(action === 'approve'
      ? { approvedBy: adminId, approvedAt: new Date(), updatedAt: new Date() }
      : { enabled: enabled!, updatedAt: new Date() }).where(eq(featureFlags.key, key)).returning();
    await writeAudit(tx, { actorType: 'admin', actorId: adminId, action: action === 'approve' ? 'admin.feature.approved' : 'admin.feature.updated',
      targetType: 'feature_flag', targetId: key, meta: { before: featureView(before), after: featureView(after) } });
    return featureView(after);
  });
  if (!result) throw new AppError(403, 'FEATURE_APPROVAL_REQUIRED', 'Feature approval required');
  return result;
}
