import { eq, sql } from 'drizzle-orm';
import { users, type Db, type UserRow } from '@hash-play/database';
import {
  ERROR_CODES,
  type InviteBindingResult,
  type InviteChannel,
  type LanguageCode,
  type UpdateSettingsRequest,
} from '@hash-play/shared-types';
import { AppError } from '../errors';
import { normalizeLanguageCode } from '../lib/user-view';
import { attemptBindInvite, generateUniqueInviteCode, resolveChannel } from './invite';
import { handleNicknameSetTx } from './points';

export interface TelegramProfileInput {
  id: number;
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  language_code?: string | null;
}

export interface LoginResult {
  user: UserRow;
  isNewUser: boolean;
  inviteBinding: InviteBindingResult;
}

function cleanText(value: string | null | undefined, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

function normalizeProfile(profile: TelegramProfileInput) {
  return {
    username: cleanText(profile.username, 64),
    firstName: cleanText(profile.first_name, 64) ?? '',
    lastName: cleanText(profile.last_name, 64),
    languageCode: normalizeLanguageCode(profile.language_code),
  };
}

export async function getUserById(db: Db, id: string): Promise<UserRow | undefined> {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row;
}

export async function getUserByTelegramId(db: Db, telegramId: number): Promise<UserRow | undefined> {
  const [row] = await db.select().from(users).where(eq(users.telegramId, telegramId)).limit(1);
  return row;
}

/**
 * Telegram 登录 / 注册核心流程：
 * - telegram_id 唯一决定身份（同一 tg 账号永远映射同一个平台 USER ID）
 * - 已存在：更新资料与 last_seen_at，不更换邀请码、不更换已绑定邀请关系
 * - 语言跟随 Telegram，但用户在应用内手动选过后以手动选择为准
 * - 已存在但尚未绑定：本次携带有效 ref 时允许一次性绑定（首绑）
 * - 新用户：生成专属邀请码并建号；若带有效 ref 则绑定邀请
 * - 被封禁用户拒绝登录（403 USER_BANNED）
 */
export async function loginWithTelegram(
  db: Db,
  profile: TelegramProfileInput,
  opts: { ref?: string | null; channel?: InviteChannel | string | null; ip?: string | null; chatType?: string | null } = {},
): Promise<LoginResult> {
  const telegramId = Number(profile.id);
  if (!Number.isSafeInteger(telegramId) || telegramId <= 0) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Invalid Telegram user id');
  }

  const data = normalizeProfile(profile);
  const now = new Date();
  const existing = await getUserByTelegramId(db, telegramId);

  if (existing) {
    if (existing.status === 'banned') {
      throw new AppError(403, ERROR_CODES.USER_BANNED, 'User is banned');
    }
    const [updated] = await db
      .update(users)
      .set({
        username: data.username,
        firstName: data.firstName,
        lastName: data.lastName,
        // 在语句内判断，避免与并发的语言设置请求互相覆盖。
        languageCode: sql`case when ${users.languageManual} then ${users.languageCode} else ${data.languageCode} end`,
        lastSeenAt: now,
      })
      .where(eq(users.id, existing.id))
      .returning();

    let user = updated ?? existing;
    let inviteBinding: InviteBindingResult = { status: 'ignored' };
    if (opts.ref) {
      inviteBinding = await attemptBindInvite(
        db,
        user,
        opts.ref,
        resolveChannel(opts.channel, 'telegram'),
        opts.ip,
        opts.chatType ?? null,
      );
      if (inviteBinding.status === 'bound') {
        user = (await getUserById(db, user.id)) ?? user;
      }
    }
    return { user, isNewUser: false, inviteBinding };
  }

  let inviteCode: string;
  try {
    inviteCode = await generateUniqueInviteCode(db);
  } catch (error) {
    throw error;
  }

  const inserted = await db
    .insert(users)
    .values({
      telegramId,
      username: data.username,
      firstName: data.firstName,
      lastName: data.lastName,
      languageCode: data.languageCode,
      inviteCode,
      notifyOptIn: true,
      createdAt: now,
      lastSeenAt: now,
    })
    .onConflictDoNothing({ target: users.telegramId })
    .returning();

  if (inserted.length === 0) {
    // 并发首登竞争：另一请求已建号，按老用户流程处理
    return loginWithTelegram(db, profile, opts);
  }

  let user = inserted[0];
  let inviteBinding: InviteBindingResult = { status: 'ignored' };
  if (opts.ref) {
    inviteBinding = await attemptBindInvite(
      db,
      user,
      opts.ref,
      resolveChannel(opts.channel, 'telegram'),
      opts.ip,
      opts.chatType ?? null,
    );
    if (inviteBinding.status === 'bound') {
      user = (await getUserById(db, user.id)) ?? user;
    }
  }
  return { user, isNewUser: true, inviteBinding };
}

/** 个人中心：更新通知开关 / 语言 / 昵称，只更新传入字段 */
export async function updateUserSettings(
  db: Db,
  userId: string,
  input: UpdateSettingsRequest,
): Promise<UserRow> {
  const patch: Partial<typeof users.$inferInsert> = {};
  if (input.notifyOptIn !== undefined) patch.notifyOptIn = input.notifyOptIn;
  if (input.languageCode !== undefined) {
    patch.languageCode = input.languageCode as LanguageCode;
    patch.languageManual = true;
  }
  if (input.nickname !== undefined) {
    patch.nickname = input.nickname === null ? null : input.nickname.trim();
  }
  if (Object.keys(patch).length === 0) {
    const current = await getUserById(db, userId);
    if (!current) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');
    return current;
  }
  const [updated] = await db.update(users).set(patch).where(eq(users.id, userId)).returning();
  if (!updated) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');
  if (typeof patch.nickname === 'string' && patch.nickname.length > 0) {
    await handleNicknameSetTx(db, userId);
  }
  return updated;
}
