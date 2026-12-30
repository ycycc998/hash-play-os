import {
  API_PATHS,
  type AdminSupportTicketResponse,
  type AdminSupportTicketsResponse,
  type SupportFaqResponse,
  type SupportTicketMessageResponse,
  type SupportTicketResponse,
  type SupportTicketsResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { parseOrThrow } from '../errors';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import {
  adminSupportReplySchema,
  createSupportMessageSchema,
  createSupportTicketSchema,
  idParamsSchema,
  rateSupportTicketSchema,
  supportTicketQuerySchema,
  updateAdminSupportTicketSchema,
} from '../schemas';
import {
  SUPPORT_FLAG,
  appendUserSupportMessage,
  createSupportTicket,
  getMySupportTicket,
  getSupportFaq,
  listAdminSupportTickets,
  listMySupportTickets,
  rateSupportTicket,
  replyAdminSupportTicket,
  updateAdminSupportTicket,
} from '../services/support';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';

const paramId = (req: FastifyRequest): string | null => {
  const params = req.params as Record<string, unknown> | undefined;
  const value = params?.id;
  return typeof value === 'string' ? value : null;
};

/**
 * V1.0 M4-B17：客服中心多轮工单（受 v10.support 门禁）。
 * 用户仅可访问本人客服工单；管理端全部管理员可读，回复/更新仅 super_admin/operator（viewer 拒绝并审计）。
 */
export function registerSupportRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireSupport = makeFeatureFlagGuard(db)(SUPPORT_FLAG);
  const supportWriteDenied = makeAdminWriteGuard(db, {
    deniedAction: 'admin.support.write_denied',
    targetType: 'support_ticket',
    targetId: paramId,
  });

  app.get(API_PATHS.supportFaq, { preHandler: [requireUser, requireSupport] }, async () => {
    const response: SupportFaqResponse = getSupportFaq();
    return response;
  });

  app.get(API_PATHS.supportTickets, { preHandler: [requireUser, requireSupport] }, async (req) => {
    const response: SupportTicketsResponse = await listMySupportTickets(
      db,
      getAuthUser(req).user.id,
    );
    return response;
  });

  app.post(API_PATHS.supportTickets, { preHandler: [requireUser, requireSupport] }, async (req, reply) => {
    const body = parseOrThrow(createSupportTicketSchema, req.body);
    const ticket = await createSupportTicket(db, getAuthUser(req).user.id, {
      body: body.body,
      ...(body.category !== undefined ? { category: body.category } : {}),
    });
    const response: SupportTicketResponse = { ticket };
    return reply.code(201).send(response);
  });

  app.get(API_PATHS.supportTicket, { preHandler: [requireUser, requireSupport] }, async (req) => {
    const { id } = parseOrThrow(idParamsSchema, req.params);
    const ticket = await getMySupportTicket(db, getAuthUser(req).user.id, id);
    const response: SupportTicketResponse = { ticket };
    return response;
  });

  app.post(
    API_PATHS.supportTicketMessages,
    { preHandler: [requireUser, requireSupport] },
    async (req, reply) => {
      const { id } = parseOrThrow(idParamsSchema, req.params);
      const body = parseOrThrow(createSupportMessageSchema, req.body);
      const response: SupportTicketMessageResponse = await appendUserSupportMessage(
        db,
        getAuthUser(req).user.id,
        id,
        body.body,
      );
      return reply.code(201).send(response);
    },
  );

  app.post(
    API_PATHS.supportTicketRate,
    { preHandler: [requireUser, requireSupport] },
    async (req) => {
      const { id } = parseOrThrow(idParamsSchema, req.params);
      const body = parseOrThrow(rateSupportTicketSchema, req.body);
      const ticket = await rateSupportTicket(db, getAuthUser(req).user.id, id, body.rating);
      const response: SupportTicketResponse = { ticket };
      return response;
    },
  );

  app.get(
    API_PATHS.adminSupportTickets,
    { preHandler: [requireAdmin, requireSupport] },
    async (req) => {
      const query = parseOrThrow(supportTicketQuerySchema, req.query);
      const response: AdminSupportTicketsResponse = await listAdminSupportTickets(db, query);
      return response;
    },
  );

  app.post(
    API_PATHS.adminSupportTicketReply,
    { preHandler: [requireAdmin, requireSupport, supportWriteDenied] },
    async (req) => {
      const { id } = parseOrThrow(idParamsSchema, req.params);
      const body = parseOrThrow(adminSupportReplySchema, req.body);
      const { admin } = getAuthAdmin(req);
      const ticket = await replyAdminSupportTicket(db, {
        admin,
        ticketId: id,
        body: body.body,
        ip: requestMeta(req).ip,
      });
      const response: AdminSupportTicketResponse = { ticket };
      return response;
    },
  );

  app.patch(
    API_PATHS.adminSupportTicket,
    { preHandler: [requireAdmin, requireSupport, supportWriteDenied] },
    async (req) => {
      const { id } = parseOrThrow(idParamsSchema, req.params);
      const body = parseOrThrow(updateAdminSupportTicketSchema, req.body);
      const { admin } = getAuthAdmin(req);
      const ticket = await updateAdminSupportTicket(db, {
        admin,
        ticketId: id,
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.priority !== undefined ? { priority: body.priority } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.assignedAdminId !== undefined ? { assignedAdminId: body.assignedAdminId } : {}),
        ip: requestMeta(req).ip,
      });
      const response: AdminSupportTicketResponse = { ticket };
      return response;
    },
  );
}
