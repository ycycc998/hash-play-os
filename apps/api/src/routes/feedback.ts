import {
  API_PATHS,
  type AdminFeedbackResponse,
  type AdminFeedbackTicketResponse,
  type CreateFeedbackResponse,
  type FeedbackMeResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { parseOrThrow } from '../errors';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import {
  adminFeedbackQuerySchema,
  createFeedbackSchema,
  idParamsSchema,
  updateAdminFeedbackSchema,
} from '../schemas';
import {
  FEEDBACK_FLAG,
  createFeedbackTicket,
  listAdminFeedback,
  listMyFeedback,
  updateAdminFeedback,
} from '../services/feedback';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';

const paramId = (req: FastifyRequest): string | null => {
  const params = req.params as Record<string, unknown> | undefined;
  const value = params?.id;
  return typeof value === 'string' ? value : null;
};

/**
 * V0.5 M4-B12：用户反馈工单与后台回复（受 v05.feedback 门禁）。
 * 用户仅看本人、5 条/小时限频；管理端全部管理员可读，回复仅 super_admin/operator（viewer 拒绝并审计）。
 */
export function registerFeedbackRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireFeedback = makeFeatureFlagGuard(db)(FEEDBACK_FLAG);
  const feedbackWriteDenied = makeAdminWriteGuard(db, {
    deniedAction: 'admin.feedback.write_denied',
    targetType: 'feedback_ticket',
    targetId: paramId,
  });

  app.post(API_PATHS.feedback, { preHandler: [requireUser, requireFeedback] }, async (req, reply) => {
    const body = parseOrThrow(createFeedbackSchema, req.body);
    const ticket = await createFeedbackTicket(db, getAuthUser(req).user.id, body.body);
    const response: CreateFeedbackResponse = { ticket };
    return reply.code(201).send(response);
  });

  app.get(API_PATHS.feedbackMe, { preHandler: [requireUser, requireFeedback] }, async (req) => {
    const response: FeedbackMeResponse = await listMyFeedback(db, getAuthUser(req).user.id);
    return response;
  });

  app.get(
    API_PATHS.adminFeedback,
    { preHandler: [requireAdmin, requireFeedback] },
    async (req) => {
      const query = parseOrThrow(adminFeedbackQuerySchema, req.query);
      const response: AdminFeedbackResponse = await listAdminFeedback(db, query);
      return response;
    },
  );

  app.patch(
    API_PATHS.adminFeedbackTicket,
    { preHandler: [requireAdmin, requireFeedback, feedbackWriteDenied] },
    async (req) => {
      const { id } = parseOrThrow(idParamsSchema, req.params);
      const body = parseOrThrow(updateAdminFeedbackSchema, req.body);
      const { admin } = getAuthAdmin(req);
      const ticket = await updateAdminFeedback(db, {
        admin,
        ticketId: id,
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(body.reply !== undefined ? { reply: body.reply } : {}),
        ip: requestMeta(req).ip,
      });
      const response: AdminFeedbackTicketResponse = { ticket };
      return response;
    },
  );
}
