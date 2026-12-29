import { and, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import { notifications, type Db } from '@hash-play/database';
import { NOTIFICATION_TYPES, type NotificationType } from '@hash-play/shared-types';
import type {
  MarkNotificationsReadResponse,
  NotificationItem,
  NotificationsResponse,
} from '@hash-play/shared-types';

function toNotificationItem(row: typeof notifications.$inferSelect): NotificationItem {
  const raw = row.data as unknown;
  let data: Record<string, unknown> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    data = raw as Record<string, unknown>;
  } else if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      data = {};
    }
  }
  return {
    id: row.id,
    type: NOTIFICATION_TYPES.includes(row.type as NotificationType) ? row.type as NotificationType : 'system',
    data,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function countUnreadNotifications(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ c: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return Number(row?.c ?? 0);
}

export async function listNotifications(
  db: Db,
  userId: string,
  opts: { unreadOnly?: boolean; page?: number; pageSize?: number } = {},
): Promise<NotificationsResponse> {
  const page = opts.page ?? 1;
  const pageSize = opts.pageSize ?? 20;
  const where = opts.unreadOnly
    ? and(eq(notifications.userId, userId), isNull(notifications.readAt))
    : eq(notifications.userId, userId);

  const rows = await db
    .select()
    .from(notifications)
    .where(where)
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return {
    items: rows.map(toNotificationItem),
    unreadCount: await countUnreadNotifications(db, userId),
  };
}

/** 标记已读：ids 为空/省略时标记当前用户全部未读；只能操作自己的通知 */
export async function markNotificationsRead(
  db: Db,
  userId: string,
  ids?: string[],
): Promise<MarkNotificationsReadResponse> {
  const conditions = [eq(notifications.userId, userId), isNull(notifications.readAt)];
  if (ids && ids.length > 0) {
    conditions.push(inArray(notifications.id, ids));
  }
  const updated = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(...conditions))
    .returning({ id: notifications.id });

  return {
    updated: updated.length,
    unreadCount: await countUnreadNotifications(db, userId),
  };
}
