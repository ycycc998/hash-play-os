import {
  API_PATHS,
  type DuelResponse,
  type DuelRevealResponse,
  type DuelsMeResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { routeRateLimit } from '../lib/route-rate-limits';
import { parseOrThrow } from '../errors';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { createDuelSchema, duelCodeParamsSchema, idParamsSchema, joinDuelSchema } from '../schemas';
import { DUEL_FLAG, cancelDuel, createDuel, getDuel, joinDuel, listMyDuels, revealDuel } from '../services/duels';
import { getAuthUser } from '../types';

/**
 * V1.0 M4-B14：好友对战（受 v10.games.duel 门禁，默认关闭）。
 * 免费娱乐：建房 → 好友凭房间码加入（FOR UPDATE，仅 1 人成功）→ 双 seed 揭示（可独立复算）；
 * 仅固定参与 HP/XP（与输赢无关、双方相同），无任何 HP 扣除或输赢转移；同对手每日有效战绩上限。
 */
export function registerDuelRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireDuel = makeFeatureFlagGuard(db)(DUEL_FLAG);
  const pre = [requireUser, requireDuel];

  app.post(API_PATHS.duels, { preHandler: pre, config: { rateLimit: routeRateLimit('duelCreate', { byUser: true }) } }, async (req, reply) => {
    const body = parseOrThrow(createDuelSchema, req.body ?? {});
    const response: DuelResponse = await createDuel(db, getAuthUser(req).user.id, body);
    return reply.code(201).send(response);
  });

  app.get(API_PATHS.duelsMe, { preHandler: pre }, async (req) => {
    const response: DuelsMeResponse = await listMyDuels(db, getAuthUser(req).user.id);
    return response;
  });

  app.get(API_PATHS.duel, { preHandler: pre }, async (req) => {
    const { id } = parseOrThrow(idParamsSchema, req.params);
    const response: DuelResponse = await getDuel(db, getAuthUser(req).user.id, id);
    return response;
  });

  app.post(API_PATHS.duelJoin, { preHandler: pre }, async (req) => {
    const { code } = parseOrThrow(duelCodeParamsSchema, req.params);
    const body = parseOrThrow(joinDuelSchema, req.body ?? {});
    const response: DuelResponse = await joinDuel(db, getAuthUser(req).user.id, code, body);
    return response;
  });

  app.post(API_PATHS.duelCancel, { preHandler: pre }, async (req) => {
    const { code } = parseOrThrow(duelCodeParamsSchema, req.params);
    const response: DuelResponse = await cancelDuel(db, getAuthUser(req).user.id, code);
    return response;
  });

  app.post(API_PATHS.duelReveal, { preHandler: pre }, async (req) => {
    const { code } = parseOrThrow(duelCodeParamsSchema, req.params);
    const response: DuelRevealResponse = await revealDuel(db, getAuthUser(req).user.id, code);
    return response;
  });
}
