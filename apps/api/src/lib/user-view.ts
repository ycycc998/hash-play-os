import type { UserRow } from '@hash-play/database';
import type { LanguageCode, UserPublic } from '@hash-play/shared-types';

export function normalizeLanguageCode(input: unknown): LanguageCode {
  if (typeof input === 'string') {
    const v = input.trim().toLowerCase();
    if (v === 'zh' || v.startsWith('zh-') || v.startsWith('zh_')) return 'zh';
    if (v === 'en' || v.startsWith('en-') || v.startsWith('en_')) return 'en';
  }
  return 'zh';
}

type NameFields = Pick<UserRow, 'nickname' | 'firstName' | 'lastName' | 'username' | 'id'>;

export function displayNameForUser(user: NameFields): string {
  const nickname = user.nickname?.trim();
  if (nickname) return nickname;
  const full = [user.firstName, user.lastName]
    .map((part) => part?.trim() ?? '')
    .filter(Boolean)
    .join(' ');
  if (full) return full;
  if (user.username?.trim()) return user.username.trim();
  return `Player-${user.id.slice(0, 4)}`;
}

/** 数据库行 → 对外公开用户对象（不含任何 token / 哈希 / 内部字段） */
export function toUserPublic(row: UserRow): UserPublic {
  return {
    id: row.id,
    telegramId: Number(row.telegramId),
    username: row.username,
    firstName: row.firstName,
    lastName: row.lastName,
    nickname: row.nickname,
    displayName: displayNameForUser(row),
    languageCode: normalizeLanguageCode(row.languageCode),
    status: row.status === 'banned' ? 'banned' : 'active',
    inviteCode: row.inviteCode,
    invitedBy: row.invitedBy,
    inviteBoundAt: row.inviteBoundAt ? row.inviteBoundAt.toISOString() : null,
    notifyOptIn: row.notifyOptIn,
    createdAt: row.createdAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
  };
}
