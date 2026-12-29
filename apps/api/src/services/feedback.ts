import { and, asc, count, desc, eq, gte, inArray } from 'drizzle-orm';
import {
  feedbackReplies,
  feedbackTickets,
  notifications,
  users,
  type Db,
  type FeedbackReplyRow,
  type FeedbackTicketRow,
} from '@hash-play/database';
import {
  ERROR_CODES,
  type AdminFeedbackResponse,
  type AdminFeedbackTicketItem,
  type FeedbackMeResponse,
  type FeedbackReplyItem,
  type FeedbackStatus,
  type FeedbackTicketItem,
} from '@hash-play/shared-types';
import { AppError, validationError } from '../errors';
import { writeAudit } from '../lib/audit';
import { displayNameForUser } from '../lib/user-view';
import type { AdminActor } from './points';
import { isFlagOn } from './features';

/** 用户反馈工单与后台回复（关闭时 403）。 */
export const FEEDBACK_FLAG = 'v05.feedback';
export const FEEDBACK_MAX_LENGTH = 2000;
export const FEEDBACK_HOURLY_LIMIT = 5;
const RATE_WINDOW_MS = 60 * 60 * 1000;

async function assertFeedbackOn(db: Db): Promise<void> {
  if (!(await isFlagOn(db, FEEDBACK_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
}

function normalizePlainText(raw: string, label: string): string {
  const body = raw.replace(/\r\n?/g, '\n').trim();
  if (body.length < 1 || body.length > FEEDBACK_MAX_LENGTH) {
    throw validationError(`${label} must be 1-${FEEDBACK_MAX_LENGTH} characters`);
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body)) {
    throw validationError(`${label} contains control characters`);
  }
  return body;
}

function toReplyItem(row: FeedbackReplyRow): FeedbackReplyItem {
  return {
    id: row.id,
    ticketId: row.ticketId,
    adminId: row.adminId,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
  };
}

function toTicketItem(row: FeedbackTicketRow, replies: FeedbackReplyRow[]): FeedbackTicketItem {
  return {
    id: row.id,
    body: row.body,
    status: row.status as FeedbackStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    replies: replies.map(toReplyItem),
  };
}

async function repliesByTicket(db: Db, ticketIds: string[]): Promise<Map<string, FeedbackReplyRow[]>> {
  const map = new Map<string, FeedbackReplyRow[]>();
  if (ticketIds.length === 0) return map;
  const rows = await db
    .select()
    .from(feedbackReplies)
    .where(inArray(feedbackReplies.ticketId, ticketIds))
    .orderBy(asc(feedbackReplies.createdAt), asc(feedbackReplies.id));
  for (const row of rows) {
    const list = map.get(row.ticketId) ?? [];
    list.push(row);
    map.set(row.ticketId, list);
  }
  return map;
}

export async function createFeedbackTicket(
  db: Db,
  userId: string,
  rawBody: string,
  now: Date = new Date(),
): Promise<FeedbackTicketItem> {
  await assertFeedbackOn(db);
  const body = normalizePlainText(rawBody, 'Feedback body');

  const windowStart = new Date(now.getTime() - RATE_WINDOW_MS);
  const [recent] = await db
    .select({ c: count() })
    .from(feedbackTickets)
    .where(and(eq(feedbackTickets.userId, userId), gte(feedbackTickets.createdAt, windowStart)));
  if (Number(recent?.c ?? 0) >= FEEDBACK_HOURLY_LIMIT) {
    throw new AppError(429, ERROR_CODES.RATE_LIMITED, 'Too many feedback submissions');
  }

  const [row] = await db
    .insert(feedbackTickets)
    .values({ userId, body, status: 'open', createdAt: now, updatedAt: now })
    .returning();
  return toTicketItem(row!, []);
}

export async function listMyFeedback(db: Db, userId: string): Promise<FeedbackMeResponse> {
  await assertFeedbackOn(db);
  const rows = await db
    .select()
    .from(feedbackTickets)
    .where(eq(feedbackTickets.userId, userId))
    .orderBy(desc(feedbackTickets.createdAt), desc(feedbackTickets.id))
    .limit(100);
  const replies = await repliesByTicket(
    db,
    rows.map((r) => r.id),
  );
  return {
    items: rows.map((row) => toTicketItem(row, replies.get(row.id) ?? [])),
  };
}

function toAdminFeedbackTicket(row: FeedbackTicketRow, replies: FeedbackReplyRow[], user: {
  nickname: string | null;
  firstName: string;
  lastName: string | null;
  username: string | null;
  id: string;
}): AdminFeedbackTicketItem {
  return {
    ...toTicketItem(row, replies),
    userId: row.userId,
    userDisplayName: displayNameForUser(user),
  };
}

export async function listAdminFeedback(
  db: Db,
  query: { status?: FeedbackStatus; page: number; pageSize: number },
): Promise<AdminFeedbackResponse> {
  await assertFeedbackOn(db);
  const where = query.status ? eq(feedbackTickets.status, query.status) : undefined;
  const [totalRow] = await db
    .select({ c: count() })
    .from(feedbackTickets)
    .where(where);
  const rows = await db
    .select({
      ticket: feedbackTickets,
      user: {
        id: users.id,
        nickname: users.nickname,
        firstName: users.firstName,
        lastName: users.lastName,
        username: users.username,
      },
    })
    .from(feedbackTickets)
    .innerJoin(users, eq(users.id, feedbackTickets.userId))
    .where(where)
    .orderBy(desc(feedbackTickets.createdAt), desc(feedbackTickets.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const replies = await repliesByTicket(
    db,
    rows.map((r) => r.ticket.id),
  );

  return {
    items: rows.map((r) => toAdminFeedbackTicket(r.ticket, replies.get(r.ticket.id) ?? [], r.user)),
    page: query.page,
    pageSize: query.pageSize,
    total: Number(totalRow?.c ?? 0),
  };
}

export async function updateAdminFeedback(
  db: Db,
  input: {
    admin: AdminActor;
    ticketId: string;
    status?: FeedbackStatus;
    reply?: string;
    ip: string | null;
  },
  now: Date = new Date(),
): Promise<AdminFeedbackTicketItem> {
  await assertFeedbackOn(db);
  if (input.status === undefined && input.reply === undefined) {
    throw validationError('At least one field is required');
  }
  const replyBody = input.reply !== undefined ? normalizePlainText(input.reply, 'Reply body') : null;

  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [ticket] = await txDb
      .select()
      .from(feedbackTickets)
      .where(eq(feedbackTickets.id, input.ticketId))
      .for('update');
    if (!ticket) throw new AppError(404, ERROR_CODES.FEEDBACK_NOT_FOUND, 'Feedback ticket not found');

    let insertedReply: FeedbackReplyRow | null = null;
    if (replyBody !== null) {
      const [reply] = await txDb
        .insert(feedbackReplies)
        .values({ ticketId: ticket.id, adminId: input.admin.id, body: replyBody, createdAt: now })
        .returning();
      insertedReply = reply!;
    }

    const nextStatus: FeedbackStatus =
      input.status ?? (insertedReply ? 'replied' : (ticket.status as FeedbackStatus));

    const [updated] = await txDb
      .update(feedbackTickets)
      .set({ status: nextStatus, updatedAt: now })
      .where(eq(feedbackTickets.id, ticket.id))
      .returning();

    if (insertedReply) {
      // 客服回复属支持类通知，按规格可豁免 notify_opt_in 营销开关
      await txDb.insert(notifications).values({
        userId: ticket.userId,
        type: 'support_reply',
        data: {
          ticketId: ticket.id,
          replyId: insertedReply.id,
          status: nextStatus,
        },
        createdAt: now,
      });
    }

    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: insertedReply ? 'admin.feedback.replied' : 'admin.feedback.updated',
      targetType: 'feedback_ticket',
      targetId: ticket.id,
      meta: {
        status: nextStatus,
        hasReply: !!insertedReply,
        ...(insertedReply ? { replyId: insertedReply.id } : {}),
      },
      ip: input.ip,
    });

    const [user] = await txDb
      .select({
        id: users.id,
        nickname: users.nickname,
        firstName: users.firstName,
        lastName: users.lastName,
        username: users.username,
      })
      .from(users)
      .where(eq(users.id, ticket.userId))
      .limit(1);
    const allReplies = await txDb
      .select()
      .from(feedbackReplies)
      .where(eq(feedbackReplies.ticketId, ticket.id))
      .orderBy(asc(feedbackReplies.createdAt), asc(feedbackReplies.id));

    return toAdminFeedbackTicket(
      updated!,
      allReplies,
      user ?? { id: ticket.userId, nickname: null, firstName: '', lastName: null, username: null },
    );
  });
}
