import { eq } from 'drizzle-orm';
import { userNotificationPrefs, type Db } from '@hash-play/database';
import type {
  NotificationPrefCategory,
  NotificationPrefsResponse,
  UpdateNotificationPrefsRequest,
} from '@hash-play/shared-types';
import { writeAudit } from '../lib/audit';
import { isFlagOn } from './features';

/**
 * V1.1 M5.3：通知分类偏好（M5-B09），受 v11.notify_prefs 门禁（默认关闭）。
 * 分类：task（任务/奖励）、social（好友/对战/团队）、season（赛季/精选）、system（系统/客服/安全）。
 * 默认全部开启；system 固定开启不可关闭（DB CHECK system_enabled = true + 服务层强制 true）。
 * 生效点：后端创建站内通知前调用 isNotificationAllowed（按偏好过滤，不写库、不推送）；
 * 既有总开关 notify_opt_in 语义不变；不新增 Bot 私信。
 */
export const NOTIFY_PREFS_FLAG = 'v11.notify_prefs';
export const NOTIFY_PREFS_AUDIT_ACTION = 'notification_prefs_updated';

const DEFAULT_PREFS: NotificationPrefsResponse = {
  taskEnabled: true,
  socialEnabled: true,
  seasonEnabled: true,
  systemEnabled: true,
};

/**
 * 已有通知类型 → 分类映射（与 NOTIFICATION_TYPES 对齐）：
 * - task：achievement_unlocked、reward_redeemed
 * - social：friend_joined、duel_invite
 * - system：system、support_reply、campaign_notice、risk_notice（固定开启，不可关闭）
 * - season：当前无既有真实通知类型创建；未来 `season_*` / `featured_*` 前缀自动归入 season
 * 未知类型按前缀兜底，最终回退 system（固定开启，避免误吞系统/安全通知）。
 */
export const NOTIFICATION_TYPE_CATEGORY: Readonly<Record<string, NotificationPrefCategory>> = {
  friend_joined: 'social',
  duel_invite: 'social',
  achievement_unlocked: 'task',
  reward_redeemed: 'task',
  campaign_notice: 'system',
  support_reply: 'system',
  system: 'system',
  risk_notice: 'system',
};

export function notificationCategoryForType(type: string): NotificationPrefCategory {
  const mapped = NOTIFICATION_TYPE_CATEGORY[type];
  if (mapped) return mapped;
  if (type.startsWith('season') || type.startsWith('featured')) return 'season';
  if (type.startsWith('task') || type.startsWith('reward') || type.startsWith('achievement')) return 'task';
  if (type.startsWith('friend') || type.startsWith('duel') || type.startsWith('team')) return 'social';
  return 'system';
}

export function prefsFromRow(row: typeof userNotificationPrefs.$inferSelect | undefined): NotificationPrefsResponse {
  if (!row) return { ...DEFAULT_PREFS };
  return {
    taskEnabled: row.taskEnabled,
    socialEnabled: row.socialEnabled,
    seasonEnabled: row.seasonEnabled,
    // system 固定开启：始终返回 true（数据库 CHECK (system_enabled = true) 兜底）
    systemEnabled: true,
  };
}

export async function getNotificationPrefs(db: Db, userId: string): Promise<NotificationPrefsResponse> {
  const [row] = await db
    .select()
    .from(userNotificationPrefs)
    .where(eq(userNotificationPrefs.userId, userId))
    .limit(1);
  return prefsFromRow(row);
}

export async function updateNotificationPrefs(
  db: Db,
  userId: string,
  input: UpdateNotificationPrefsRequest,
  opts: { ip?: string | null } = {},
): Promise<NotificationPrefsResponse> {
  const now = new Date();
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(userNotificationPrefs)
      .where(eq(userNotificationPrefs.userId, userId))
      .limit(1);
    const next: NotificationPrefsResponse = {
      taskEnabled: input.taskEnabled ?? existing?.taskEnabled ?? true,
      socialEnabled: input.socialEnabled ?? existing?.socialEnabled ?? true,
      seasonEnabled: input.seasonEnabled ?? existing?.seasonEnabled ?? true,
      systemEnabled: true,
    };
    const values = {
      taskEnabled: next.taskEnabled,
      socialEnabled: next.socialEnabled,
      seasonEnabled: next.seasonEnabled,
      systemEnabled: true,
      updatedAt: now,
    };
    if (existing) {
      await tx.update(userNotificationPrefs).set(values).where(eq(userNotificationPrefs.userId, userId));
    } else {
      await tx
        .insert(userNotificationPrefs)
        .values({ userId, ...values })
        .onConflictDoUpdate({ target: userNotificationPrefs.userId, set: values });
    }
    // 审计仅记录四个分类开关值，不含 telegramId / username 等敏感信息
    await writeAudit(tx, {
      actorType: 'user',
      actorId: userId,
      action: NOTIFY_PREFS_AUDIT_ACTION,
      targetType: 'user_notification_prefs',
      targetId: userId,
      meta: { ...next },
      ip: opts.ip ?? null,
    });
    return next;
  });
}

/**
 * 创建站内通知前的分类过滤（各 insert(notifications) 调用点在写库前调用）：
 * - v11.notify_prefs 关闭：不过滤（返回 true，既有行为不变）
 * - system 类固定开启：始终允许（不查库）
 * - 用户无偏好记录：默认全开（返回 true）
 * - task / social / season 按对应用户偏好过滤（关闭则不写库、不推送）
 */
export async function isNotificationAllowed(db: Db, userId: string, type: string): Promise<boolean> {
  const category = notificationCategoryForType(type);
  if (category === 'system') return true;
  if (!(await isFlagOn(db, NOTIFY_PREFS_FLAG))) return true;
  const [row] = await db
    .select()
    .from(userNotificationPrefs)
    .where(eq(userNotificationPrefs.userId, userId))
    .limit(1);
  if (!row) return true;
  if (category === 'task') return row.taskEnabled;
  if (category === 'social') return row.socialEnabled;
  return row.seasonEnabled;
}
