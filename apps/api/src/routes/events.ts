import { API_PATHS } from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { AppError, parseOrThrow } from '../errors';
import { trackEventSchema } from '../schemas';
import {
  GROWTH_EVENTS_FLAG,
  assertEventRateLimit,
  sanitizeEventPayload,
  trackEvent,
} from '../services/events';
import { isFlagOn } from '../services/features';
import { getAuthUser } from '../types';

export function registerEventRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
): void {
  const { db } = ctx;

  // 前端埋点上报：只接受白名单事件名与白名单字段；开关关闭时整条路由拒绝（403）。
  app.post(API_PATHS.events, { preHandler: requireUser }, async (request, reply) => {
    const { user } = getAuthUser(request);
    if (!(await isFlagOn(db, GROWTH_EVENTS_FLAG))) {
      throw new AppError(403, 'FEATURE_DISABLED', 'Feature is disabled');
    }
    const body = parseOrThrow(trackEventSchema, request.body);
    assertEventRateLimit(user.id);
    const written = await trackEvent(db, body.name, user.id, sanitizeEventPayload(body.payload));
    return reply.code(202).send({ accepted: written });
  });
}
