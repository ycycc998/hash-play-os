import { and, asc, count, desc, eq, gte, inArray } from 'drizzle-orm';
import {
  admins,
  feedbackTickets,
  notifications,
  ticketMessages,
  users,
  type Db,
  type FeedbackTicketRow,
  type TicketMessageRow,
} from '@hash-play/database';
import {
  ERROR_CODES,
  SUPPORT_MESSAGE_MAX_LENGTH,
  SUPPORT_TICKET_HOURLY_LIMIT,
  type AdminSupportTicketItem,
  type AdminSupportTicketsResponse,
  type FeedbackStatus,
  type SupportFaqItem,
  type SupportFaqResponse,
  type SupportMessageSender,
  type SupportTicketCategory,
  type SupportTicketItem,
  type SupportTicketMessageItem,
  type SupportTicketMessageResponse,
  type SupportTicketPriority,
  type SupportTicketsResponse,
} from '@hash-play/shared-types';
import { AppError, validationError } from '../errors';
import { writeAudit } from '../lib/audit';
import { displayNameForUser } from '../lib/user-view';
import { isFlagOn } from './features';
import { usersWithPerk } from './membership';
import type { AdminActor } from './points';

/** V1.0 M4-B17：客服中心多轮工单（演进自 V0.5 feedback_tickets；默认关闭）。 */
export const SUPPORT_FLAG = 'v10.support';
const RATE_WINDOW_MS = 60 * 60 * 1000;

/** 静态 FAQ（纯文本；文案由前端按 questionKey / answerKey 渲染）。 */
export const SUPPORT_FAQ_ITEMS: readonly SupportFaqItem[] = [
  { code: 'account_login', questionKey: 'support.faq.account_login.question', answerKey: 'support.faq.account_login.answer' },
  { code: 'invite_binding', questionKey: 'support.faq.invite_binding.question', answerKey: 'support.faq.invite_binding.answer' },
  { code: 'points_tasks', questionKey: 'support.faq.points_tasks.question', answerKey: 'support.faq.points_tasks.answer' },
  { code: 'games_stages', questionKey: 'support.faq.games_stages.question', answerKey: 'support.faq.games_stages.answer' },
];

async function assertSupportOn(db: Db): Promise<void> {
  if (!(await isFlagOn(db, SUPPORT_FLAG))) {
    throw new AppError(403, ERROR_CODES.FEATURE_DISABLED, 'Feature is disabled');
  }
}

function normalizePlainText(raw: string, label: string): string {
  const body = raw.replace(/\r\n?/g, '\n').trim();
  if (body.length < 1 || body.length > SUPPORT_MESSAGE_MAX_LENGTH) {
    throw validationError(`${label} must be 1-${SUPPORT_MESSAGE_MAX_LENGTH} characters`);
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body)) {
    throw validationError(`${label} contains control characters`);
  }
  return body;
}

export function getSupportFaq(): SupportFaqResponse {
  return { items: SUPPORT_FAQ_ITEMS.map((item) => ({ ...item })) };
}

function toMessageItem(row: TicketMessageRow): SupportTicketMessageItem {
  return {
    id: row.id,
    ticketId: row.ticketId,
    senderType: row.senderType as SupportMessageSender,
    senderId: row.senderId,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
  };
}

function toTicketItem(row: FeedbackTicketRow, messages: TicketMessageRow[]): SupportTicketItem {
  return {
    id: row.id,
    body: row.body,
    status: row.status as FeedbackStatus,
    category: row.category as SupportTicketCategory,
    priority: row.priority as SupportTicketPriority,
    assignedAdminId: row.assignedAdminId ?? null,
    rating: row.rating ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    messages: messages.map(toMessageItem),
  };
}

async function messagesByTicket(db: Db, ticketIds: string[]): Promise<Map<string, TicketMessageRow[]>> {
  const map = new Map<string, TicketMessageRow[]>();
  if (ticketIds.length === 0) return map;
  const rows = await db
    .select()
    .from(ticketMessages)
    .where(inArray(ticketMessages.ticketId, ticketIds))
    .orderBy(asc(ticketMessages.createdAt), asc(ticketMessages.id));
  for (const row of rows) {
    const list = map.get(row.ticketId) ?? [];
    list.push(row);
    map.set(row.ticketId, list);
  }
  return map;
}

async function listMessagesForTicket(db: Db, ticketId: string): Promise<TicketMessageRow[]> {
  return db
    .select()
    .from(ticketMessages)
    .where(eq(ticketMessages.ticketId, ticketId))
    .orderBy(asc(ticketMessages.createdAt), asc(ticketMessages.id));
}

export async function createSupportTicket(
  db: Db,
  userId: string,
  input: { body: string; category?: SupportTicketCategory },
  now: Date = new Date(),
): Promise<SupportTicketItem> {
  await assertSupportOn(db);
  const body = normalizePlainText(input.body, 'Ticket body');
  const category: SupportTicketCategory = input.category ?? 'general';

  const windowStart = new Date(now.getTime() - RATE_WINDOW_MS);
  const [recent] = await db
    .select({ c: count() })
    .from(feedbackTickets)
    .where(and(eq(feedbackTickets.userId, userId), gte(feedbackTickets.createdAt, windowStart)));
  if (Number(recent?.c ?? 0) >= SUPPORT_TICKET_HOURLY_LIMIT) {
    throw new AppError(429, ERROR_CODES.RATE_LIMITED, 'Too many support tickets');
  }

  // 会员客服优先权益：建单时定级，之后由客服照常调整
  const priority: SupportTicketPriority = (await usersWithPerk(db, [userId], 'prioritySupport', now)).has(userId) ? 'high' : 'normal';

  const result = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [ticket] = await txDb
      .insert(feedbackTickets)
      .values({
        userId,
        body,
        status: 'open',
        category,
        priority,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    const [message] = await txDb
      .insert(ticketMessages)
      .values({ ticketId: ticket!.id, senderType: 'user', senderId: userId, body, createdAt: now })
      .returning();
    return { ticket: ticket!, message: message! };
  });
  return toTicketItem(result.ticket, [result.message]);
}

export async function listMySupportTickets(db: Db, userId: string): Promise<SupportTicketsResponse> {
  await assertSupportOn(db);
  const rows = await db
    .select()
    .from(feedbackTickets)
    .where(eq(feedbackTickets.userId, userId))
    .orderBy(desc(feedbackTickets.createdAt), desc(feedbackTickets.id))
    .limit(100);
  const messages = await messagesByTicket(
    db,
    rows.map((row) => row.id),
  );
  return { items: rows.map((row) => toTicketItem(row, messages.get(row.id) ?? [])) };
}

export async function getMySupportTicket(
  db: Db,
  userId: string,
  ticketId: string,
): Promise<SupportTicketItem> {
  await assertSupportOn(db);
  const [ticket] = await db
    .select()
    .from(feedbackTickets)
    .where(and(eq(feedbackTickets.id, ticketId), eq(feedbackTickets.userId, userId)));
  if (!ticket) throw new AppError(404, ERROR_CODES.TICKET_NOT_FOUND, 'Support ticket not found');
  return toTicketItem(ticket, await listMessagesForTicket(db, ticket.id));
}

export async function appendUserSupportMessage(
  db: Db,
  userId: string,
  ticketId: string,
  rawBody: string,
  now: Date = new Date(),
): Promise<SupportTicketMessageResponse> {
  await assertSupportOn(db);
  const body = normalizePlainText(rawBody, 'Message body');
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [ticket] = await txDb
      .select()
      .from(feedbackTickets)
      .where(and(eq(feedbackTickets.id, ticketId), eq(feedbackTickets.userId, userId)))
      .for('update');
    if (!ticket) throw new AppError(404, ERROR_CODES.TICKET_NOT_FOUND, 'Support ticket not found');
    if (ticket.status === 'closed') {
      throw new AppError(409, ERROR_CODES.TICKET_CLOSED, 'Support ticket is closed');
    }
    const [message] = await txDb
      .insert(ticketMessages)
      .values({ ticketId: ticket.id, senderType: 'user', senderId: userId, body, createdAt: now })
      .returning();
    const nextStatus: FeedbackStatus = ticket.status === 'replied' ? 'open' : (ticket.status as FeedbackStatus);
    const [updated] = await txDb
      .update(feedbackTickets)
      .set({ status: nextStatus, updatedAt: now })
      .where(eq(feedbackTickets.id, ticket.id))
      .returning();
    const messages = await listMessagesForTicket(txDb, ticket.id);
    return { ticket: toTicketItem(updated!, messages), message: toMessageItem(message!) };
  });
}

export async function rateSupportTicket(
  db: Db,
  userId: string,
  ticketId: string,
  rating: number,
  now: Date = new Date(),
): Promise<SupportTicketItem> {
  await assertSupportOn(db);
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [ticket] = await txDb
      .select()
      .from(feedbackTickets)
      .where(and(eq(feedbackTickets.id, ticketId), eq(feedbackTickets.userId, userId)))
      .for('update');
    if (!ticket) throw new AppError(404, ERROR_CODES.TICKET_NOT_FOUND, 'Support ticket not found');
    const [updated] = await txDb
      .update(feedbackTickets)
      .set({ rating, updatedAt: now })
      .where(eq(feedbackTickets.id, ticket.id))
      .returning();
    const messages = await listMessagesForTicket(txDb, ticket.id);
    return toTicketItem(updated!, messages);
  });
}

function toAdminSupportTicket(
  row: FeedbackTicketRow,
  messages: TicketMessageRow[],
  user: { nickname: string | null; firstName: string; lastName: string | null; username: string | null; id: string },
): AdminSupportTicketItem {
  return {
    ...toTicketItem(row, messages),
    userId: row.userId,
    userDisplayName: displayNameForUser(user),
  };
}

async function loadAdminTicket(
  db: Db,
  ticketId: string,
): Promise<AdminSupportTicketItem> {
  const [row] = await db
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
    .where(eq(feedbackTickets.id, ticketId));
  if (!row) throw new AppError(404, ERROR_CODES.TICKET_NOT_FOUND, 'Support ticket not found');
  return toAdminSupportTicket(row.ticket, await listMessagesForTicket(db, ticketId), row.user);
}

export async function listAdminSupportTickets(
  db: Db,
  query: {
    status?: FeedbackStatus;
    priority?: SupportTicketPriority;
    category?: SupportTicketCategory;
    assignedAdminId?: string;
    page: number;
    pageSize: number;
  },
): Promise<AdminSupportTicketsResponse> {
  await assertSupportOn(db);
  const conditions = [
    ...(query.status ? [eq(feedbackTickets.status, query.status)] : []),
    ...(query.priority ? [eq(feedbackTickets.priority, query.priority)] : []),
    ...(query.category ? [eq(feedbackTickets.category, query.category)] : []),
    ...(query.assignedAdminId ? [eq(feedbackTickets.assignedAdminId, query.assignedAdminId)] : []),
  ];
  const where = conditions.length > 1 ? and(...conditions) : conditions[0];
  const [totalRow] = await db.select({ c: count() }).from(feedbackTickets).where(where);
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
  const messages = await messagesByTicket(
    db,
    rows.map((row) => row.ticket.id),
  );
  return {
    items: rows.map((row) => toAdminSupportTicket(row.ticket, messages.get(row.ticket.id) ?? [], row.user)),
    page: query.page,
    pageSize: query.pageSize,
    total: Number(totalRow?.c ?? 0),
  };
}

export async function replyAdminSupportTicket(
  db: Db,
  input: { admin: AdminActor; ticketId: string; body: string; ip: string | null },
  now: Date = new Date(),
): Promise<AdminSupportTicketItem> {
  await assertSupportOn(db);
  const body = normalizePlainText(input.body, 'Reply body');
  const ticketId = await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [ticket] = await txDb
      .select()
      .from(feedbackTickets)
      .where(eq(feedbackTickets.id, input.ticketId))
      .for('update');
    if (!ticket) throw new AppError(404, ERROR_CODES.TICKET_NOT_FOUND, 'Support ticket not found');
    if (ticket.status === 'closed') {
      throw new AppError(409, ERROR_CODES.TICKET_CLOSED, 'Support ticket is closed');
    }
    const [message] = await txDb
      .insert(ticketMessages)
      .values({ ticketId: ticket.id, senderType: 'admin', senderId: input.admin.id, body, createdAt: now })
      .returning();
    await txDb
      .update(feedbackTickets)
      .set({ status: 'replied', updatedAt: now })
      .where(eq(feedbackTickets.id, ticket.id));
    // 客服回复属支持类通知，按规格豁免 notify_opt_in 营销开关
    await txDb.insert(notifications).values({
      userId: ticket.userId,
      type: 'support_reply',
      data: { ticketId: ticket.id, messageId: message!.id, status: 'replied' },
      createdAt: now,
    });
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.support.replied',
      targetType: 'support_ticket',
      targetId: ticket.id,
      meta: { status: 'replied', messageId: message!.id },
      ip: input.ip,
    });
    return ticket.id;
  });
  return loadAdminTicket(db, ticketId);
}

export async function updateAdminSupportTicket(
  db: Db,
  input: {
    admin: AdminActor;
    ticketId: string;
    status?: FeedbackStatus;
    priority?: SupportTicketPriority;
    category?: SupportTicketCategory;
    assignedAdminId?: string | null;
    ip: string | null;
  },
  now: Date = new Date(),
): Promise<AdminSupportTicketItem> {
  await assertSupportOn(db);
  if (
    input.status === undefined &&
    input.priority === undefined &&
    input.category === undefined &&
    input.assignedAdminId === undefined
  ) {
    throw validationError('At least one field is required');
  }
  await db.transaction(async (tx) => {
    const txDb = tx as unknown as Db;
    const [ticket] = await txDb
      .select()
      .from(feedbackTickets)
      .where(eq(feedbackTickets.id, input.ticketId))
      .for('update');
    if (!ticket) throw new AppError(404, ERROR_CODES.TICKET_NOT_FOUND, 'Support ticket not found');
    if (input.assignedAdminId) {
      const [assignee] = await txDb
        .select({ id: admins.id })
        .from(admins)
        .where(eq(admins.id, input.assignedAdminId));
      if (!assignee) throw validationError('Assigned admin not found');
    }
    const before = {
      status: ticket.status,
      priority: ticket.priority,
      category: ticket.category,
      assignedAdminId: ticket.assignedAdminId ?? null,
    };
    const [updated] = await txDb
      .update(feedbackTickets)
      .set({
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.assignedAdminId !== undefined ? { assignedAdminId: input.assignedAdminId } : {}),
        updatedAt: now,
      })
      .where(eq(feedbackTickets.id, ticket.id))
      .returning();
    const after = {
      status: updated!.status,
      priority: updated!.priority,
      category: updated!.category,
      assignedAdminId: updated!.assignedAdminId ?? null,
    };
    await writeAudit(txDb, {
      actorType: 'admin',
      actorId: input.admin.id,
      actorLabel: input.admin.username,
      action: 'admin.support.updated',
      targetType: 'support_ticket',
      targetId: ticket.id,
      meta: { before, after },
      ip: input.ip,
    });
  });
  return loadAdminTicket(db, input.ticketId);
}
