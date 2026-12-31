import {
  API_PATHS,
  type AdminPuzzleResponse,
  type AdminPuzzlesResponse,
  type PuzzleTodayResponse,
  type SubmitPuzzleResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { routeRateLimit } from '../lib/route-rate-limits';
import { parseOrThrow } from '../errors';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { createPuzzleSchema, idParamsSchema, submitPuzzleSchema, updatePuzzleSchema } from '../schemas';
import {
  PUZZLE_FLAG,
  createAdminPuzzle,
  getTodayPuzzle,
  listAdminPuzzles,
  submitPuzzle,
  updateAdminPuzzle,
} from '../services/puzzles';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';

const paramId = (req: FastifyRequest): string | null => {
  const params = req.params as Record<string, unknown> | undefined;
  const value = params?.id;
  return typeof value === 'string' ? value : null;
};

/**
 * V1.0 M4-B13：每日哈希解谜（受 v10.games.puzzle 门禁，默认关闭）。
 * 用户端仅返回题目/参数/尝试次数，绝不返回答案明文或答案哈希；管理端全部管理员可读，
 * 出题/启停仅 super_admin/operator（viewer 先持久化拒绝审计再 403）。
 */
export function registerPuzzleRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requirePuzzle = makeFeatureFlagGuard(db)(PUZZLE_FLAG);
  const puzzleWriteDenied = makeAdminWriteGuard(db, {
    deniedAction: 'admin.puzzle.write_denied',
    targetType: 'puzzle',
    targetId: paramId,
  });

  app.get(API_PATHS.puzzlesToday, { preHandler: [requireUser, requirePuzzle] }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const response: PuzzleTodayResponse = await getTodayPuzzle(db, getAuthUser(req).user.id);
    return response;
  });

  app.post(API_PATHS.puzzleSubmit, { preHandler: [requireUser, requirePuzzle], config: { rateLimit: routeRateLimit('puzzleSubmit', { byUser: true }) } }, async (req) => {
    const { id } = parseOrThrow(idParamsSchema, req.params);
    const body = parseOrThrow(submitPuzzleSchema, req.body);
    const response: SubmitPuzzleResponse = await submitPuzzle(db, getAuthUser(req).user.id, id, body.answer);
    return response;
  });

  app.get(API_PATHS.adminPuzzles, { preHandler: [requireAdmin, requirePuzzle] }, async () => {
    const response: AdminPuzzlesResponse = await listAdminPuzzles(db);
    return response;
  });

  app.post(API_PATHS.adminPuzzles, { preHandler: [requireAdmin, requirePuzzle, puzzleWriteDenied] }, async (req, reply) => {
    const body = parseOrThrow(createPuzzleSchema, req.body);
    const { admin } = getAuthAdmin(req);
    const response: AdminPuzzleResponse = await createAdminPuzzle(db, {
      admin,
      body,
      ip: requestMeta(req).ip,
    });
    return reply.code(201).send(response);
  });

  app.patch(API_PATHS.adminPuzzle, { preHandler: [requireAdmin, requirePuzzle, puzzleWriteDenied] }, async (req) => {
    const { id } = parseOrThrow(idParamsSchema, req.params);
    const body = parseOrThrow(updatePuzzleSchema, req.body);
    const { admin } = getAuthAdmin(req);
    const response: AdminPuzzleResponse = await updateAdminPuzzle(db, {
      admin,
      id,
      body,
      ip: requestMeta(req).ip,
    });
    return response;
  });
}
