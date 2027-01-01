import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@hash-play/shared-types';
import i18n, { SUPPORTED_LANGUAGES } from '@web/i18n';
import en from '@web/i18n/locales/en';
import zh from '@web/i18n/locales/zh';
import {
  CLIENT_ERROR_CODES as WEB_CLIENT_CODES,
  errorCodeToI18nKey,
  errorMessageKey,
  isKnownErrorCode,
} from '@web/lib/errors';
import {
  describeNotification,
  renderNotificationText,
  type NotificationTranslator,
} from '@web/lib/notifications';
import { buildTelegramShareUrl, copyToClipboard } from '@web/lib/share';
import {
  botUsernameFromLink,
  extractRefFromSearch,
  initials,
  isValidNickname,
  maskUsername,
  normalizeInviteCodeInput,
  truncateMiddle,
} from '@web/lib/utils';
import {
  CLIENT_ERROR_CODES as ADMIN_CLIENT_CODES,
  ERROR_MESSAGES as ADMIN_ERROR_MESSAGES,
  errorMessage as adminErrorMessage,
  errorText,
} from '@admin/lib/errors';
import {
  ADMIN_TOKEN_KEY,
  ADMIN_INFO_KEY,
  clearStoredAdminSession,
  getStoredAdminSession,
  setStoredAdminSession,
} from '@admin/lib/storage';
import {
  AUDIT_ACTION_LABELS,
  ACTOR_TYPE_LABELS,
  CHANNEL_LABELS,
  ROLE_LABELS,
  USER_STATUS_LABELS,
  actorTypeLabel,
  auditActionLabel,
  channelLabel,
} from '@admin/lib/labels';
import { adminUserPath, adminUserStatusPath } from '@admin/lib/api';
import {
  canWrite,
  clampPage,
  formatAuditMeta,
  formatDateTime as adminFormatDateTime,
  formatNumber as adminFormatNumber,
  formatPercent,
  isUserStatus,
  pageCount,
  truncateMiddle as adminTruncateMiddle,
} from '@admin/lib/utils';
import { USER_TOKEN_KEY } from '@web/lib/storage';

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object') keys.push(...collectKeys(value as Record<string, unknown>, path));
    else keys.push(path);
  }
  return keys.sort();
}

function collectLeaves(obj: Record<string, unknown>, prefix = ''): Array<[string, string]> {
  const leaves: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object') leaves.push(...collectLeaves(value as Record<string, unknown>, path));
    else leaves.push([path, String(value)]);
  }
  return leaves;
}

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
}

describe('i18n：中英双语 key 完整对齐', () => {
  const zhKeys = collectKeys(zh as unknown as Record<string, unknown>);
  const enKeys = collectKeys(en as unknown as Record<string, unknown>);

  it('zh 与 en 的 key 集合完全一致', () => {
    expect(enKeys).toEqual(zhKeys);
    expect(zhKeys.length).toBeGreaterThan(100);
  });

  it('所有文案非空，且同一 key 的插值变量一致', () => {
    const zhLeaves = new Map(collectLeaves(zh as unknown as Record<string, unknown>));
    const enLeaves = new Map(collectLeaves(en as unknown as Record<string, unknown>));
    for (const [key, value] of zhLeaves) {
      expect(value.trim().length, `zh.${key} 不能为空`).toBeGreaterThan(0);
      const enValue = enLeaves.get(key);
      expect(enValue, `en.${key} 缺失`).toBeDefined();
      expect(enValue!.trim().length, `en.${key} 不能为空`).toBeGreaterThan(0);
      expect(placeholders(enValue!), `en.${key} 插值变量不一致`).toEqual(placeholders(value));
    }
  });

  it('只支持 zh 与 en；en 语言包切换时按需加载', async () => {
    expect([...SUPPORTED_LANGUAGES].sort()).toEqual(['en', 'zh']);
    await i18n.changeLanguage('en');
    expect(i18n.getResourceBundle('en', 'translation')).toEqual(en);
    await i18n.changeLanguage('zh');
  });
});

describe('错误码 → i18next key 映射', () => {
  it('shared-types 中每个 ERROR_CODE 都有 key，且 zh/en 文案都存在', async () => {
    const zhErrors = (zh as { errors: Record<string, string> }).errors;
    const enErrors = (en as { errors: Record<string, string> }).errors;
    for (const code of Object.values(ERROR_CODES)) {
      expect(isKnownErrorCode(code)).toBe(true);
      expect(errorCodeToI18nKey(code)).toBe(`errors.${code}`);
      expect(zhErrors[code], `zh.errors.${code} 缺失`).toBeTruthy();
      expect(enErrors[code], `en.errors.${code} 缺失`).toBeTruthy();
    }
    for (const code of WEB_CLIENT_CODES) {
      expect(zhErrors[code], `zh.errors.${code} 缺失`).toBeTruthy();
      expect(enErrors[code], `en.errors.${code} 缺失`).toBeTruthy();
    }
    await i18n.changeLanguage('zh');
    expect(i18n.t('errors.USER_BANNED')).toBe('账号已被封禁');
    expect(i18n.t('errors.INVALID_INIT_DATA')).toContain('重新打开小程序');
    expect(i18n.t('errors.RATE_LIMITED')).toContain('稍后再试');
  });

  it('未知错误码与 null 回退到 errors.UNKNOWN', () => {
    expect(errorCodeToI18nKey('SOMETHING_NEW')).toBe('errors.UNKNOWN');
    expect(errorCodeToI18nKey(null)).toBe('errors.UNKNOWN');
    expect(errorCodeToI18nKey(undefined)).toBe('errors.UNKNOWN');
    expect(errorCodeToI18nKey('UNAUTHORIZED')).toBe('errors.UNAUTHORIZED');
    expect(errorCodeToI18nKey('NETWORK_ERROR')).toBe('errors.NETWORK_ERROR');
    expect(errorMessageKey({ code: 'RATE_LIMITED' })).toBe('errors.RATE_LIMITED');
    expect(errorMessageKey(new Error('boom'))).toBe('errors.UNKNOWN');
    expect(isKnownErrorCode('NOPE')).toBe(false);
  });
});

describe('通知文案（type + data → i18next）', () => {
  const zhT: NotificationTranslator = (key, options) => i18n.t(key, options ?? {});

  it('friend_joined 带用户名时做掩码，不暴露完整用户名', async () => {
    await i18n.changeLanguage('zh');
    const desc = describeNotification('friend_joined', {
      friendUserId: 'u1',
      friendName: 'Bob',
      friendUsername: 'bobby_long',
      channel: 'telegram',
    });
    expect(desc.key).toBe('notifications.friendJoinedWithUsername');
    expect(desc.params.username).toBe('b***g');
    const text = renderNotificationText(
      'friend_joined',
      { friendName: 'Bob', friendUsername: 'bobby_long' },
      zhT,
    );
    expect(text).toBe('Bob（@b***g）通过你的邀请加入了');
    expect(text).not.toContain('bobby_long');

    await i18n.changeLanguage('en');
    expect(renderNotificationText('friend_joined', { friendName: 'Bob', friendUsername: 'bobby_long' }, zhT)).toBe(
      'Bob (@b***g) joined through your invite',
    );
  });

  it('friend_joined 缺少名字或用户名时使用兜底文案', async () => {
    await i18n.changeLanguage('zh');
    expect(renderNotificationText('friend_joined', { friendName: 'Carol' }, zhT)).toBe('Carol 通过你的邀请加入了');
    expect(renderNotificationText('friend_joined', { friendUsername: 'dave' }, zhT)).toBe(
      '一位新好友（@d***e）通过你的邀请加入了',
    );
    expect(renderNotificationText('friend_joined', null, zhT)).toBe('一位新好友通过你的邀请加入了');
    expect(describeNotification('friend_joined', { friendUsername: '   ' }).params.username).toBeUndefined();
  });

  it('system 通知区分解封事件与通用兜底', async () => {
    await i18n.changeLanguage('zh');
    expect(describeNotification('system', { event: 'account_unbanned' }).key).toBe(
      'notifications.accountUnbanned',
    );
    expect(renderNotificationText('system', { event: 'account_unbanned' }, zhT)).toBe(
      '账号已解除封禁，欢迎回来。',
    );
    expect(renderNotificationText('system', { event: 'something_else' }, zhT)).toBe(
      '你有一条新的系统通知。',
    );
    expect(renderNotificationText('system', null, zhT)).toBe('你有一条新的系统通知。');
    await i18n.changeLanguage('en');
    expect(renderNotificationText('system', { event: 'account_unbanned' }, zhT)).toContain('unbanned');
  });
});

describe('工具函数', () => {
  it('maskUsername 掩码用户名', () => {
    expect(maskUsername('alice')).toBe('a***e');
    expect(maskUsername('ab')).toBe('a***');
    expect(maskUsername('a')).toBe('*');
    expect(maskUsername('  bob  ')).toBe('b***b');
    expect(maskUsername('')).toBeNull();
    expect(maskUsername(null)).toBeNull();
    expect(maskUsername(undefined)).toBeNull();
  });

  it('normalizeInviteCodeInput 与 extractRefFromSearch 规范化邀请码', () => {
    expect(normalizeInviteCodeInput(' abcd2345 ')).toBe('ABCD2345');
    expect(normalizeInviteCodeInput('ref_h7k2m9q4')).toBe('H7K2M9Q4');
    expect(normalizeInviteCodeInput('short')).toBeNull();
    expect(normalizeInviteCodeInput('ABCD234!')).toBeNull();
    expect(normalizeInviteCodeInput(null)).toBeNull();

    expect(extractRefFromSearch('?ref=abcd2345')).toBe('ABCD2345');
    expect(extractRefFromSearch('?foo=1&ref=ref_h7k2m9q4')).toBe('H7K2M9Q4');
    expect(extractRefFromSearch('?ref=bad')).toBeNull();
    expect(extractRefFromSearch('')).toBeNull();
  });

  it('buildTelegramShareUrl 正确编码链接与文案', () => {
    const url = buildTelegramShareUrl('https://t.me/hashtoy_bot?startapp=ABCD2345', '一起来玩 & 邀请码：ABCD2345');
    expect(url.startsWith('https://t.me/share/url?url=')).toBe(true);
    const parsed = new URL(url);
    expect(parsed.searchParams.get('url')).toBe('https://t.me/hashtoy_bot?startapp=ABCD2345');
    expect(parsed.searchParams.get('text')).toBe('一起来玩 & 邀请码：ABCD2345');
  });

  it('copyToClipboard 在不可用环境下返回 false 而不抛异常', async () => {
    await expect(copyToClipboard('x')).resolves.toBe(false);
  });

  it('昵称校验、首字母、截断与 bot 用户名提取', () => {
    expect(isValidNickname('小明')).toBe(true);
    expect(isValidNickname('  ')).toBe(false);
    expect(isValidNickname('a'.repeat(32))).toBe(true);
    expect(isValidNickname('a'.repeat(33))).toBe(false);
    expect(isValidNickname('bad\u0000name')).toBe(false);
    expect(initials('Alice Bob')).toBe('AB');
    expect(initials('小明')).toBe('小明');
    expect(initials('   ')).toBe('?');
    expect(truncateMiddle('1234567890abcdef', 4, 4)).toBe('1234…cdef');
    expect(truncateMiddle('short', 4, 4)).toBe('short');
    expect(botUsernameFromLink('https://t.me/hashtoy_bot?startapp=ABCD2345')).toBe('hashtoy_bot');
    expect(botUsernameFromLink('https://example.com/x', 'fallback_bot')).toBe('fallback_bot');
  });

  it('用户 token 与管理后台 token 使用不同的 sessionStorage key', () => {
    expect(USER_TOKEN_KEY).toBe('hp_user_token');
    expect(ADMIN_TOKEN_KEY).toBe('hp_admin_token');
    expect(ADMIN_INFO_KEY).toBe('hp_admin_info');
    expect(USER_TOKEN_KEY).not.toBe(ADMIN_TOKEN_KEY);
  });
});

describe('管理后台工具与文案映射', () => {
  it('所有 shared-types 错误码和管理端补充码都有中文文案', () => {
    for (const code of Object.values(ERROR_CODES)) {
      expect(ADMIN_ERROR_MESSAGES[code], `admin 缺少 ${code} 文案`).toBeTruthy();
    }
    for (const code of ADMIN_CLIENT_CODES) {
      expect(ADMIN_ERROR_MESSAGES[code], `admin 缺少 ${code} 文案`).toBeTruthy();
    }
    expect(adminErrorMessage('ADMIN_FORBIDDEN')).toContain('权限不足');
    expect(adminErrorMessage('ADMIN_INVALID_CREDENTIALS')).toContain('账号或密码错误');
    expect(adminErrorMessage('NOT_A_REAL_CODE')).toBe(ADMIN_ERROR_MESSAGES.UNKNOWN);
    expect(errorText({ code: 'USER_NOT_FOUND' })).toBe('未找到该用户');
    expect(errorText(new Error('x'))).toBe(ADMIN_ERROR_MESSAGES.UNKNOWN);
  });

  it('角色、渠道、动作标签覆盖后端枚举并提供兜底', () => {
    expect(ROLE_LABELS.super_admin).toBe('超级管理员');
    expect(ROLE_LABELS.operator).toBe('运营管理员');
    expect(ROLE_LABELS.viewer).toBe('只读观察员');
    expect(USER_STATUS_LABELS.active).toBe('正常');
    expect(USER_STATUS_LABELS.banned).toBe('已封禁');
    for (const channel of ['telegram', 'share_link', 'direct', 'unknown'] as const) {
      expect(CHANNEL_LABELS[channel]).toBeTruthy();
      expect(channelLabel(channel)).toBe(CHANNEL_LABELS[channel]);
    }
    expect(channelLabel('other')).toBe('other');
    for (const actor of ['user', 'admin', 'system']) {
      expect(ACTOR_TYPE_LABELS[actor]).toBeTruthy();
    }
    expect(actorTypeLabel('cron')).toBe('cron');
    for (const action of [
      'admin.seeded',
      'admin.login',
      'admin.login_failed',
      'admin.user.status_changed',
      'invite.bound',
    ]) {
      expect(AUDIT_ACTION_LABELS[action]).toBeTruthy();
    }
    expect(auditActionLabel('custom.action')).toBe('custom.action');
  });

  it('仅 super_admin / operator 可写，viewer 只读', () => {
    expect(canWrite('super_admin')).toBe(true);
    expect(canWrite('operator')).toBe(true);
    expect(canWrite('viewer')).toBe(false);
    expect(canWrite(null)).toBe(false);
    expect(canWrite(undefined)).toBe(false);
  });

  it('管理员 API 路径正确编码 :id', () => {
    expect(adminUserPath('abc-123')).toBe('/api/admin/users/abc-123');
    expect(adminUserStatusPath('abc/123')).toBe('/api/admin/users/abc%2F123/status');
  });

  it('分页、格式化与审计 meta 工具', () => {
    expect(pageCount(0, 20)).toBe(1);
    expect(pageCount(21, 20)).toBe(2);
    expect(pageCount(10, 0)).toBe(1);
    expect(clampPage(0, 100, 20)).toBe(1);
    expect(clampPage(99, 100, 20)).toBe(5);
    expect(clampPage(Number.NaN, 100, 20)).toBe(1);
    expect(formatPercent(50, 'zh')).toBe('50%');
    expect(formatPercent(33.333, 'zh')).toBe('33.33%');
    expect(adminFormatNumber(1234.5, 'zh')).toBe('1,234.5');
    expect(adminFormatNumber(Number.NaN, 'zh')).toBe('0');
    expect(adminFormatDateTime(null, 'zh')).toBe('—');
    expect(adminFormatDateTime('not-a-date', 'zh')).toBe('—');
    expect(adminFormatDateTime('2026-12-29T02:00:00.000Z', 'zh')).not.toBe('—');
    expect(isUserStatus('active')).toBe(true);
    expect(isUserStatus('banned')).toBe(true);
    expect(isUserStatus('deleted')).toBe(false);
    expect(adminTruncateMiddle('1234567890abcdef', 4, 4)).toBe('1234…cdef');
    expect(formatAuditMeta(null)).toBe('—');
    expect(formatAuditMeta({})).toBe('—');
    expect(formatAuditMeta({ from: 'active', to: 'banned' })).toContain('"to": "banned"');
  });

  it('管理后台会话读写与清理（node 环境无 sessionStorage 时安全降级）', () => {
    expect(getStoredAdminSession()).toBeNull();
    expect(() => setStoredAdminSession({ token: 't', admin: { id: '1', username: 'a', role: 'viewer' }, expiresAt: null })).not.toThrow();
    expect(() => clearStoredAdminSession()).not.toThrow();
  });
});
