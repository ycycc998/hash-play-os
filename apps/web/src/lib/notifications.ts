import type { NotificationType } from '@hash-play/shared-types';
import { maskUsername } from './utils';

export interface NotificationDescriptor {
  key: string;
  params: { name?: string; username?: string };
}

export type NotificationTranslator = (key: string, options?: Record<string, unknown>) => string;

function stringField(data: Record<string, unknown>, key: string): string | undefined {
  const value = data[key];
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/** 通知文案只由 type + data 决定，全部走 i18next key */
export function describeNotification(
  type: NotificationType,
  data: Record<string, unknown> | null | undefined,
): NotificationDescriptor {
  const safeData = data ?? {};
  if (type === 'friend_joined') {
    const name = stringField(safeData, 'friendName');
    const username = maskUsername(stringField(safeData, 'friendUsername')) ?? undefined;
    if (name && username) {
      return { key: 'notifications.friendJoinedWithUsername', params: { name, username } };
    }
    if (username) {
      return { key: 'notifications.friendJoinedWithUsernameNoName', params: { username } };
    }
    if (name) {
      return { key: 'notifications.friendJoined', params: { name } };
    }
    return { key: 'notifications.friendJoinedAnonymous', params: {} };
  }
  if (stringField(safeData, 'event') === 'account_unbanned') {
    return { key: 'notifications.accountUnbanned', params: {} };
  }
  return { key: 'notifications.systemGeneric', params: {} };
}

export function renderNotificationText(
  type: NotificationType,
  data: Record<string, unknown> | null | undefined,
  t: NotificationTranslator,
): string {
  const d = describeNotification(type, data);
  if (d.key === 'notifications.friendJoinedWithUsername') {
    return t(d.key, {
      name: d.params.name ?? t('notifications.someone'),
      username: d.params.username ?? '',
    });
  }
  if (d.key === 'notifications.friendJoinedWithUsernameNoName') {
    return t(d.key, { username: d.params.username ?? '' });
  }
  if (d.key === 'notifications.friendJoined') {
    return t(d.key, { name: d.params.name ?? t('notifications.someone') });
  }
  return t(d.key);
}
