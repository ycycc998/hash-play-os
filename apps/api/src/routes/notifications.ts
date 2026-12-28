import {
  API_PATHS,
  type MarkNotificationsReadResponse,
  type NotificationsResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { parseOrThrow } from '../errors';
import { markNotificationsReadSchema, notificationsQuerySchema } from '../schemas';
import { listNotifications, markNotificationsRead } from '../services/notifications';
import { getAuthUser } from '../types';

export function registerNotificationRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
): void {
  const { db } = ctx;

  app.get(API_PATHS.notifications, { preHandler: requireUser }, async (request) => {
    const { user } = getAuthUser(request);
    const query = parseOrThrow(notificationsQuerySchema, request.query);
    const response: NotificationsResponse = await listNotifications(db, user.id, {
      unreadOnly: query.unreadOnly,
      page: query.page,
      pageSize: query.pageSize,
    });
    return response;
  });

  app.post(API_PATHS.notificationsRead, { preHandler: requireUser }, async (request) => {
    const { user } = getAuthUser(request);
    const body = parseOrThrow(markNotificationsReadSchema, request.body ?? {});
    const response: MarkNotificationsReadResponse = await markNotificationsRead(db, user.id, body.ids);
    return response;
  });
}
