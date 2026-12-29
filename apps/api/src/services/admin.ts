import { and, count, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import {
  admins,
  auditLogs,
  inviteBindings,
  notifications,
  queryRows,
  sessions,
  users,
  type AdminRow,
  type Db,
  type UserRow,
} from '@hash-play/database';
import {
  ERROR_CODES,
  INVITE_CHANNELS,
  maskTelegramId,
  normalizeChannel,
  type AdminAuditLogItem,
  type AdminDashboardResponse,
  type AdminInviteChannelItem,
  type AdminInviteChannelsResponse,
  type AdminLoginResponse,
  type AdminRole,
  type AdminSessionInfo,
  type AdminUserDetail,
  type AdminUserListItem,
  type InviteChannel,
  type Paginated,
  type UserStatus,
} from '@hash-play/shared-types';
import { AppError } from '../errors';
import { writeAudit } from '../lib/audit';
import { DUMMY_PASSWORD_HASH, hashPassword, sha256Hex, verifyPassword } from '../lib/crypto';
import { createSession, revokeAllSubjectSessions, revokeSession } from '../lib/session';
import { displayNameForUser, normalizeLanguageCode } from '../lib/user-view';
import { CRM_FLAG, getUserTagCodes, getUserTagsMap, listUserNotesRaw } from './crm';
import { isFlagOn } from './features';
import { reverseInviteActivationRewardTx } from './growth';
import type { RequestMeta } from '../types';

/** 用户等级：point_accounts 缺失时按 1 级展示（真实默认值，不做估算） */
const userLevelSql = () =>
  sql<number>`coalesce((select pa.level from point_accounts pa where pa.user_id = users.id), 1)`.mapWith(Number);

const ADMIN_ROLES: AdminRole[] = ['super_admin', 'operator', 'viewer'];

export function normalizeAdminRole(role: string): AdminRole {
  return (ADMIN_ROLES as string[]).includes(role) ? (role as AdminRole) : 'viewer';
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function metaObject(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * 初始化管理员：仅在 admins 表为空且 .env 提供了 ADMIN_PASSWORD 时创建。
 * 代码中不包含任何默认明文密码；已存在管理员时绝不自动重置密码。
 */
export async function ensureInitialAdmin(
  db: Db,
  input: { username: string; password: string },
): Promise<{ created: boolean; skipped: boolean; adminId?: string }> {
  const [existing] = await db.select({ c: count() }).from(admins);
  if (Number(existing?.c ?? 0) > 0) return { created: false, skipped: false };

  const username = input.username.trim();
  if (!username) return { created: false, skipped: true };
  if (!input.password) return { created: false, skipped: true };
  if (!/^[A-Za-z0-9_]{3,32}$/.test(username)) {
    throw new Error('ADMIN_USERNAME must be 3-32 characters of letters, digits or underscore');
  }
  if (input.password.length < 8 || input.password.length > 128) {
    throw new Error('ADMIN_PASSWORD must be 8-128 characters');
  }

  const [inserted] = await db
    .insert(admins)
    .values({
      username,
      passwordHash: hashPassword(input.password),
      role: 'super_admin',
      status: 'active',
    })
    .onConflictDoNothing({ target: admins.username })
    .returning();

  if (!inserted) return { created: false, skipped: false };

  await writeAudit(db, {
    actorType: 'system',
    actorLabel: username,
    action: 'admin.seeded',
    targetType: 'admin',
    targetId: inserted.id,
    meta: { username, role: 'super_admin' },
  });
  return { created: true, skipped: false, adminId: inserted.id };
}

export function toAdminSessionInfo(admin: AdminRow): AdminSessionInfo {
  return { id: admin.id, username: admin.username, role: normalizeAdminRole(admin.role) };
}

export async function adminLogin(
  db: Db,
  input: { username: string; password: string },
  meta: RequestMeta & { ttlMs: number },
): Promise<AdminLoginResponse> {
  const username = input.username.trim();
  const [admin] = await db.select().from(admins).where(eq(admins.username, username)).limit(1);

  // 不存在的账号也执行一次 scrypt，降低用户名枚举的时序差异
  const passwordOk = admin ? verifyPassword(input.password, admin.passwordHash) : verifyPassword(input.password, DUMMY_PASSWORD_HASH) && false;

  if (!admin || !passwordOk) {
    await writeAudit(db, {
      actorType: 'system',
      actorLabel: username.slice(0, 64),
      action: 'admin.login_failed',
      targetType: 'admin',
      meta: { reason: 'ADMIN_INVALID_CREDENTIALS' },
      ip: meta.ip,
    });
    throw new AppError(401, ERROR_CODES.ADMIN_INVALID_CREDENTIALS, 'Invalid username or password');
  }

  if (admin.status !== 'active') {
    await writeAudit(db, {
      actorType: 'system',
      actorId: admin.id,
      actorLabel: admin.username,
      action: 'admin.login_failed',
      targetType: 'admin',
      targetId: admin.id,
      meta: { reason: 'ADMIN_ACCOUNT_DISABLED' },
      ip: meta.ip,
    });
    throw new AppError(403, ERROR_CODES.ADMIN_ACCOUNT_DISABLED, 'Admin account is disabled');
  }

  const session = await createSession(db, {
    subjectType: 'admin',
    subjectId: admin.id,
    ttlMs: meta.ttlMs,
    ip: meta.ip,
    userAgent: meta.userAgent,
  });

  const now = new Date();
  await db.update(admins).set({ lastLoginAt: now }).where(eq(admins.id, admin.id));
  await writeAudit(db, {
    actorType: 'admin',
    actorId: admin.id,
    actorLabel: admin.username,
    action: 'admin.login',
    targetType: 'admin',
    targetId: admin.id,
    ip: meta.ip,
  });

  return {
    token: session.token,
    expiresAt: session.expiresAt.toISOString(),
    admin: toAdminSessionInfo(admin),
  };
}

export async function adminLogout(db: Db, admin: AdminRow, sessionId: string, meta: RequestMeta): Promise<void> {
  await revokeSession(db, sessionId);
  await writeAudit(db, {
    actorType: 'admin',
    actorId: admin.id,
    actorLabel: admin.username,
    action: 'admin.logout',
    targetType: 'admin',
    targetId: admin.id,
    ip: meta.ip,
  });
}

/** 外层 users 表的邀请人数（必须显式限定 users.id，否则子查询会绑定到内层 invitees.id） */
function invitedCountSql() {
  return sql<number>`(select count(*)::int from users invitees where invitees.invited_by = users.id)`.mapWith(Number);
}

interface AdminListRow {
  id: string;
  nickname: string | null;
  firstName: string;
  lastName: string | null;
  username: string | null;
  telegramId: number;
  status: string;
  inviteCode: string;
  invitedBy: string | null;
  invitedCount: number;
  level: number;
  createdAt: Date;
  lastSeenAt: Date;
}

function toAdminListItem(row: AdminListRow, tags: string[] = []): AdminUserListItem {
  return {
    id: row.id,
    displayName: displayNameForUser({
      id: row.id,
      nickname: row.nickname,
      firstName: row.firstName,
      lastName: row.lastName,
      username: row.username,
    }),
    username: row.username,
    telegramIdMasked: maskTelegramId(row.telegramId),
    status: row.status === 'banned' ? 'banned' : 'active',
    inviteCode: row.inviteCode,
    invitedBy: row.invitedBy,
    invitedCount: Number(row.invitedCount ?? 0),
    level: Number(row.level ?? 1),
    tags,
    createdAt: row.createdAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
  };
}

export async function listAdminUsers(
  db: Db,
  opts: {
    page: number;
    pageSize: number;
    search?: string;
    status?: UserStatus;
    tag?: string;
    level?: number;
    minLevel?: number;
    maxLevel?: number;
  },
): Promise<Paginated<AdminUserListItem>> {
  const conditions: SQL[] = [];
  if (opts.status) conditions.push(eq(users.status, opts.status));
  if (opts.tag) {
    conditions.push(
      sql`exists (select 1 from user_tag_links utl where utl.user_id = ${users.id} and utl.tag_code = ${opts.tag})`,
    );
  }
  if (opts.level !== undefined) conditions.push(sql`${userLevelSql()} = ${opts.level}`);
  if (opts.minLevel !== undefined) conditions.push(sql`${userLevelSql()} >= ${opts.minLevel}`);
  if (opts.maxLevel !== undefined) conditions.push(sql`${userLevelSql()} <= ${opts.maxLevel}`);
  if (opts.search && opts.search.trim()) {
    const q = opts.search.trim().slice(0, 64);
    const pattern = `%${escapeLike(q)}%`;
    const searchConditions: SQL[] = [
      ilike(users.nickname, pattern),
      ilike(users.firstName, pattern),
      ilike(users.lastName, pattern),
      ilike(users.username, pattern),
      ilike(users.inviteCode, pattern),
    ];
    if (/^\d{1,20}$/.test(q)) {
      searchConditions.push(sql`cast(${users.telegramId} as text) = ${q}`);
    }
    const combined = or(...searchConditions);
    if (combined) conditions.push(combined);
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [totalRow] = await db.select({ total: count() }).from(users).where(where);
  const rows = await db
    .select({
      id: users.id,
      nickname: users.nickname,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
      telegramId: users.telegramId,
      status: users.status,
      inviteCode: users.inviteCode,
      invitedBy: users.invitedBy,
      invitedCount: invitedCountSql(),
      level: userLevelSql(),
      createdAt: users.createdAt,
      lastSeenAt: users.lastSeenAt,
    })
    .from(users)
    .where(where)
    .orderBy(desc(users.createdAt), desc(users.id))
    .limit(opts.pageSize)
    .offset((opts.page - 1) * opts.pageSize);

  const crmOn = await isFlagOn(db, CRM_FLAG);
  const tagMap = crmOn ? await getUserTagsMap(db, rows.map((r) => r.id)) : new Map<string, string[]>();

  return {
    items: rows.map((row) => toAdminListItem(row, tagMap.get(row.id) ?? [])),
    page: opts.page,
    pageSize: opts.pageSize,
    total: Number(totalRow?.total ?? 0),
  };
}

async function getAdminListItem(db: Db, userId: string): Promise<AdminUserListItem | null> {
  const [row] = await db
    .select({
      id: users.id,
      nickname: users.nickname,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
      telegramId: users.telegramId,
      status: users.status,
      inviteCode: users.inviteCode,
      invitedBy: users.invitedBy,
      invitedCount: invitedCountSql(),
      level: userLevelSql(),
      createdAt: users.createdAt,
      lastSeenAt: users.lastSeenAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) return null;
  const crmOn = await isFlagOn(db, CRM_FLAG);
  const tags = crmOn ? await getUserTagCodes(db, userId) : [];
  return toAdminListItem(row, tags);
}

export async function getAdminUserDetail(db: Db, userId: string): Promise<AdminUserDetail> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');

  const listItem = await getAdminListItem(db, userId);
  if (!listItem) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');

  let invitedByDisplayName: string | null = null;
  if (user.invitedBy) {
    const [inviter] = await db.select().from(users).where(eq(users.id, user.invitedBy)).limit(1);
    if (inviter) invitedByDisplayName = displayNameForUser(inviter);
  }

  const [binding] = await db
    .select({ channel: inviteBindings.channel })
    .from(inviteBindings)
    .where(eq(inviteBindings.inviteeId, user.id))
    .limit(1);

  const crmOn = await isFlagOn(db, CRM_FLAG);
  const notes = crmOn ? await listUserNotesRaw(db, user.id) : [];

  return {
    ...listItem,
    languageCode: normalizeLanguageCode(user.languageCode),
    nickname: user.nickname,
    notifyOptIn: user.notifyOptIn,
    inviteBoundAt: user.inviteBoundAt ? user.inviteBoundAt.toISOString() : null,
    invitedByDisplayName,
    channel: binding ? normalizeChannel(binding.channel) : null,
    notes,
  };
}

export async function updateUserStatusByAdmin(
  db: Db,
  input: { admin: AdminRow; userId: string; status: UserStatus; reason?: string; ip: string | null },
): Promise<AdminUserListItem> {
  const [target] = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);
  if (!target) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');

  const previous = target.status === 'banned' ? 'banned' : 'active';
  if (previous === input.status) {
    const item = await getAdminListItem(db, target.id);
    if (!item) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');
    return item;
  }

  const now = new Date();
  const reason = input.reason?.trim().slice(0, 200) || null;
  await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    await tx.update(users).set({ status: input.status }).where(eq(users.id, target.id));

    if (input.status === 'banned') {
      await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(sessions.subjectType, 'user'),
            eq(sessions.subjectId, target.id),
            sql`${sessions.revokedAt} is null`,
          ),
        );
    } else {
      await tx.insert(notifications).values({
        userId: target.id,
        type: 'system',
        data: { event: 'account_unbanned' },
        createdAt: now,
      });
    }

    // 封禁被邀请人：冲正其带来的邀请激励（只追加 reversal 流水，开关关闭时跳过）
    if (input.status === 'banned') {
      await reverseInviteActivationRewardTx(txDb, target.id, now);
    }

    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.user.status_changed',
      targetType: 'user',
      targetId: target.id,
      meta: { from: previous, to: input.status, reason },
      ip: input.ip,
    });
  });

  const item = await getAdminListItem(db, target.id);
  if (!item) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');
  return item;
}

export async function getAdminDashboard(db: Db): Promise<AdminDashboardResponse> {
  const [row] = await queryRows<{
    total_users: number;
    active_users: number;
    banned_users: number;
    bound_invites: number;
    today_new_users: number;
    today_bindings: number;
  }>(
    db,
    sql`select
      (select count(*)::int from users) as total_users,
      (select count(*)::int from users where status = 'active') as active_users,
      (select count(*)::int from users where status = 'banned') as banned_users,
      (select count(*)::int from invite_bindings) as bound_invites,
      (select count(*)::int from users where created_at >= date_trunc('day', now())) as today_new_users,
      (select count(*)::int from invite_bindings where created_at >= date_trunc('day', now())) as today_bindings`,
  );
  const channelRows = await queryRows<{ channel: string; bindings: number }>(
    db,
    sql`select channel, count(*)::int as bindings from invite_bindings group by channel order by bindings desc, channel asc`,
  );

  const totalUsers = Number(row?.total_users ?? 0);
  const boundInvites = Number(row?.bound_invites ?? 0);
  return {
    totalUsers,
    activeUsers: Number(row?.active_users ?? 0),
    bannedUsers: Number(row?.banned_users ?? 0),
    boundInvites,
    todayNewUsers: Number(row?.today_new_users ?? 0),
    todayBindings: Number(row?.today_bindings ?? 0),
    inviteConversionRate: totalUsers > 0 ? Math.round((boundInvites / totalUsers) * 10000) / 100 : 0,
    channels: channelRows.map((r) => ({ channel: r.channel, bindings: Number(r.bindings) })),
    generatedAt: new Date().toISOString(),
  };
}

export async function getAdminInviteChannels(db: Db): Promise<AdminInviteChannelsResponse> {
  const rows = await queryRows<{ channel: string; bindings: number; last_7_days: number }>(
    db,
    sql`select channel,
          count(*)::int as bindings,
          count(*) filter (where created_at >= now() - interval '7 days')::int as last_7_days
        from invite_bindings
        group by channel`,
  );
  const byChannel = new Map(rows.map((r) => [r.channel, r]));
  const total = rows.reduce((sum, r) => sum + Number(r.bindings), 0);
  const items: AdminInviteChannelItem[] = INVITE_CHANNELS.map((channel: InviteChannel) => {
    const r = byChannel.get(channel);
    const bindings = Number(r?.bindings ?? 0);
    return {
      channel,
      bindings,
      last7Days: Number(r?.last_7_days ?? 0),
      share: total > 0 ? Math.round((bindings / total) * 10000) / 100 : 0,
    };
  }).sort((a, b) => b.bindings - a.bindings || a.channel.localeCompare(b.channel));

  return { items, total };
}

export async function listAdminAuditLogs(
  db: Db,
  opts: { page: number; pageSize: number; action?: string; actorType?: string },
): Promise<Paginated<AdminAuditLogItem>> {
  const conditions: SQL[] = [];
  if (opts.action) conditions.push(eq(auditLogs.action, opts.action));
  if (opts.actorType) conditions.push(eq(auditLogs.actorType, opts.actorType));
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [totalRow] = await db.select({ total: count() }).from(auditLogs).where(where);
  const rows = await db
    .select()
    .from(auditLogs)
    .where(where)
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(opts.pageSize)
    .offset((opts.page - 1) * opts.pageSize);

  return {
    items: rows.map((row) => ({
      id: row.id,
      actorType: row.actorType,
      actorId: row.actorId,
      actorLabel: row.actorLabel,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      meta: metaObject(row.meta),
      ip: row.ip,
      createdAt: row.createdAt.toISOString(),
    })),
    page: opts.page,
    pageSize: opts.pageSize,
    total: Number(totalRow?.total ?? 0),
  };
}

/** 供测试/运维使用：吊销用户全部会话（封禁流程内部也会调用相同逻辑） */
export async function revokeUserSessions(db: Db, userId: string): Promise<void> {
  await revokeAllSubjectSessions(db, 'user', userId);
}

export { sha256Hex, inArray };
