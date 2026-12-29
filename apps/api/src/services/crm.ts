import { randomBytes } from 'node:crypto';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import {
  queryRows,
  userNotes,
  userTagLinks,
  userTags,
  users,
  type AdminRow,
  type Db,
} from '@hash-play/database';
import {
  ERROR_CODES,
  type AdminTagItem,
  type AdminUserNoteItem,
  type AdminUserTagsResponse,
  type DeleteAdminTagResponse,
} from '@hash-play/shared-types';
import { AppError } from '../errors';
import { writeAudit } from '../lib/audit';
import { isFlagOn } from './features';

/** 开关：轻量 CRM（标签/备注/筛选）。关闭时全部 CRM 接口 403。 */
export const CRM_FLAG = 'v05.crm';

export const TAG_CODE_RE = /^[a-z0-9_]{1,64}$/;
export const NOTE_MAX_LENGTH = 2000;

async function assertCrmOn(db: Db): Promise<void> {
  if (!(await isFlagOn(db, CRM_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
}

function normalizeTagName(raw: string): string {
  const name = raw.trim();
  if (name.length < 1 || name.length > 32) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Tag name must be 1-32 characters');
  }
  if (/[\u0000-\u001f\u007f]/.test(name)) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Tag name contains control characters');
  }
  return name;
}

/** 由标签名派生稳定 code：ASCII 字母数字转小写下划线；非 ASCII 名称回退随机 tag_ 前缀。 */
function baseTagCode(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 56);
  return slug.length > 0 ? slug : `tag_${randomBytes(4).toString('hex')}`;
}

function normalizeNoteBody(raw: string): string {
  const body = raw.replace(/\r\n?/g, '\n').trim();
  if (body.length < 1 || body.length > NOTE_MAX_LENGTH) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, `Note body must be 1-${NOTE_MAX_LENGTH} characters`);
  }
  // 只允许可打印文本、换行与制表符；拒绝其余控制字符
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body)) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Note body contains control characters');
  }
  return body;
}

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return (e?.code ?? e?.cause?.code) === '23505';
}

async function ensureUserExists(db: Db, userId: string): Promise<void> {
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new AppError(404, ERROR_CODES.USER_NOT_FOUND, 'User not found');
}

export async function listAdminTags(db: Db): Promise<AdminTagItem[]> {
  await assertCrmOn(db);
  const links = await db
    .select({ tagCode: userTagLinks.tagCode, c: sql<number>`count(*)::int`.mapWith(Number) })
    .from(userTagLinks)
    .groupBy(userTagLinks.tagCode);
  const counts = new Map(links.map((l) => [l.tagCode, Number(l.c)]));
  const rows = await db.select().from(userTags).orderBy(asc(userTags.code));
  return rows.map((row) => ({
    code: row.code,
    name: row.name,
    color: row.color,
    userCount: counts.get(row.code) ?? 0,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function createAdminTag(
  db: Db,
  input: { admin: AdminRow; name: string; ip: string | null },
): Promise<AdminTagItem> {
  await assertCrmOn(db);
  const name = normalizeTagName(input.name);

  const [existingByName] = await db.select().from(userTags).where(eq(userTags.name, name)).limit(1);
  if (existingByName) throw new AppError(409, ERROR_CODES.TAG_ALREADY_EXISTS, 'Tag name already exists');

  const base = baseTagCode(name);
  let code = base;
  for (let attempt = 0; attempt < 5; attempt++) {
    const [clash] = await db.select({ code: userTags.code }).from(userTags).where(eq(userTags.code, code)).limit(1);
    if (!clash) break;
    code = `${base.slice(0, 56)}_${randomBytes(3).toString('hex')}`;
  }

  let row: typeof userTags.$inferSelect;
  try {
    const [inserted] = await db.insert(userTags).values({ code, name, color: null }).returning();
    row = inserted!;
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError(409, ERROR_CODES.TAG_ALREADY_EXISTS, 'Tag name already exists');
    }
    throw error;
  }

  await writeAudit(db, {
    actorType: 'admin',
    actorId: input.admin.id,
    actorLabel: input.admin.username,
    action: 'admin.tag.created',
    targetType: 'user_tag',
    targetId: row.code,
    meta: { name: row.name },
    ip: input.ip,
  });

  return {
    code: row.code,
    name: row.name,
    color: row.color,
    userCount: 0,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function deleteAdminTag(
  db: Db,
  input: { admin: AdminRow; code: string; ip: string | null },
): Promise<DeleteAdminTagResponse> {
  await assertCrmOn(db);
  const [tag] = await db.select().from(userTags).where(eq(userTags.code, input.code)).limit(1);
  if (!tag) throw new AppError(404, ERROR_CODES.TAG_NOT_FOUND, 'Tag not found');

  const [countRow] = await db
    .select({ c: sql<number>`count(*)::int`.mapWith(Number) })
    .from(userTagLinks)
    .where(eq(userTagLinks.tagCode, tag.code));
  const removedLinks = Number(countRow?.c ?? 0);

  await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    await txDb.delete(userTagLinks).where(eq(userTagLinks.tagCode, tag.code));
    await txDb.delete(userTags).where(eq(userTags.code, tag.code));
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.tag.deleted',
      targetType: 'user_tag',
      targetId: tag.code,
      meta: { name: tag.name, removedLinks },
      ip: input.ip,
    });
  });

  return { deleted: true, code: tag.code, removedLinks };
}

export async function getUserTagCodes(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ tagCode: userTagLinks.tagCode })
    .from(userTagLinks)
    .where(eq(userTagLinks.userId, userId))
    .orderBy(asc(userTagLinks.tagCode));
  return rows.map((r) => r.tagCode);
}

export async function getUserTagsMap(db: Db, userIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (userIds.length === 0) return map;
  const rows = await db
    .select({ userId: userTagLinks.userId, tagCode: userTagLinks.tagCode })
    .from(userTagLinks)
    .where(inArray(userTagLinks.userId, userIds))
    .orderBy(asc(userTagLinks.tagCode));
  for (const row of rows) {
    const list = map.get(row.userId) ?? [];
    list.push(row.tagCode);
    map.set(row.userId, list);
  }
  return map;
}

export async function setUserTagsByAdmin(
  db: Db,
  input: { admin: AdminRow; userId: string; tags: string[]; ip: string | null },
): Promise<AdminUserTagsResponse> {
  await assertCrmOn(db);
  await ensureUserExists(db, input.userId);

  const desired = [...new Set(input.tags.map((t) => t.trim()))].sort();
  for (const code of desired) {
    if (!TAG_CODE_RE.test(code)) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, `Invalid tag code: ${code}`);
    }
  }
  if (desired.length > 0) {
    const found = await db.select({ code: userTags.code }).from(userTags).where(inArray(userTags.code, desired));
    const foundSet = new Set(found.map((r) => r.code));
    const missing = desired.filter((c) => !foundSet.has(c));
    if (missing.length > 0) {
      throw new AppError(404, ERROR_CODES.TAG_NOT_FOUND, `Tag not found: ${missing.join(', ')}`);
    }
  }

  const before = await getUserTagCodes(db, input.userId);
  await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    await txDb.delete(userTagLinks).where(eq(userTagLinks.userId, input.userId));
    if (desired.length > 0) {
      await txDb.insert(userTagLinks).values(
        desired.map((tagCode) => ({
          userId: input.userId,
          tagCode,
          assignedBy: input.admin.id,
        })),
      );
    }
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.user.tags_updated',
      targetType: 'user',
      targetId: input.userId,
      meta: { before, after: desired },
      ip: input.ip,
    });
  });

  return { userId: input.userId, tags: desired };
}

interface NoteRow {
  id: string;
  user_id: string;
  author_admin_id: string;
  body: string;
  created_at: Date | string;
  author_label: string | null;
}

function toNoteItem(row: NoteRow): AdminUserNoteItem {
  return {
    id: row.id,
    userId: row.user_id,
    authorAdminId: row.author_admin_id,
    authorLabel: row.author_label ?? null,
    body: row.body,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/** 读取用户备注（仅文本，按时间倒序最近 100 条）。调用方负责 flag 与用户存在性校验。 */
export async function listUserNotesRaw(db: Db, userId: string): Promise<AdminUserNoteItem[]> {
  const rows = await queryRows<NoteRow>(
    db,
    sql`select n.id::text as id, n.user_id::text as user_id, n.author_admin_id::text as author_admin_id,
               n.body, n.created_at, a.username as author_label
        from user_notes n
        left join admins a on a.id = n.author_admin_id
        where n.user_id = ${userId}
        order by n.created_at desc, n.id desc
        limit 100`,
  );
  return rows.map(toNoteItem);
}

export async function listUserNotes(db: Db, userId: string): Promise<AdminUserNoteItem[]> {
  await assertCrmOn(db);
  await ensureUserExists(db, userId);
  return listUserNotesRaw(db, userId);
}

export async function addUserNoteByAdmin(
  db: Db,
  input: { admin: AdminRow; userId: string; body: string; ip: string | null },
): Promise<AdminUserNoteItem> {
  await assertCrmOn(db);
  await ensureUserExists(db, input.userId);
  const body = normalizeNoteBody(input.body);

  const note = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [inserted] = await txDb
      .insert(userNotes)
      .values({ userId: input.userId, authorAdminId: input.admin.id, body })
      .returning();
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.user.note_added',
      targetType: 'user',
      targetId: input.userId,
      // 审计只记录备注 id，不复制正文，降低敏感内容扩散面
      meta: { noteId: inserted!.id, length: body.length },
      ip: input.ip,
    });
    return inserted!;
  });

  return {
    id: note.id,
    userId: note.userId,
    authorAdminId: note.authorAdminId,
    authorLabel: input.admin.username,
    body: note.body,
    createdAt: note.createdAt.toISOString(),
  };
}
