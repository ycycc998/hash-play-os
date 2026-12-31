import {
  API_PATHS,
  type AdminTeamChallengeResponse,
  type AdminTeamChallengesResponse,
  type LeaveTeamResponse,
  type TeamChallengeClaimResponse,
  type TeamResponse,
  type TeamsMeResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { routeRateLimit } from '../lib/route-rate-limits';
import { parseOrThrow } from '../errors';
import { makeAdminWriteGuard } from '../lib/admin-write';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import {
  createTeamSchema,
  idParamsSchema,
  teamChallengeCodeParamsSchema,
  teamChallengeParamsSchema,
  teamCodeParamsSchema,
  updateAdminTeamChallengeSchema,
} from '../schemas';
import {
  TEAM_FLAG,
  claimTeamChallenge,
  createTeam,
  getMyTeam,
  joinTeam,
  leaveTeam,
  listAdminTeamChallenges,
  updateAdminTeamChallenge,
} from '../services/team-challenges';
import { getAuthAdmin, getAuthUser, requestMeta } from '../types';

const paramCode = (req: FastifyRequest): string | null => {
  const params = req.params as Record<string, unknown> | undefined;
  const value = params?.code;
  return typeof value === 'string' ? value : null;
};

/**
 * V1.0 M4-B15：团队挑战（受 v10.team_challenge 门禁，默认关闭）。
 * 免费娱乐：单人限 1 队防套利；进度按真实 game_rounds 聚合；每个成员每项挑战仅领取一次固定 HP/XP。
 */
export function registerTeamChallengeRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  requireUser: preHandlerHookHandler,
  requireAdmin: preHandlerHookHandler,
): void {
  const { db } = ctx;
  const requireFlag = makeFeatureFlagGuard(db)(TEAM_FLAG);
  const writeDenied = makeAdminWriteGuard(db, {
    deniedAction: 'admin.team_challenge.write_denied',
    targetType: 'team_challenge',
    targetId: paramCode,
  });

  app.post(API_PATHS.teams, { preHandler: [requireUser, requireFlag], config: { rateLimit: routeRateLimit('teamCreate', { byUser: true }) } }, async (req, reply) => {
    const body = parseOrThrow(createTeamSchema, req.body ?? {});
    const response: TeamResponse = await createTeam(db, getAuthUser(req).user.id, body);
    return reply.code(201).send(response);
  });

  app.get(API_PATHS.teamsMe, { preHandler: [requireUser, requireFlag] }, async (req) => {
    const response: TeamsMeResponse = await getMyTeam(db, getAuthUser(req).user.id);
    return response;
  });

  app.post(API_PATHS.teamJoin, { preHandler: [requireUser, requireFlag] }, async (req) => {
    const { code } = parseOrThrow(teamCodeParamsSchema, req.params);
    const response: TeamResponse = await joinTeam(db, getAuthUser(req).user.id, code);
    return response;
  });

  app.post(API_PATHS.teamLeave, { preHandler: [requireUser, requireFlag] }, async (req) => {
    const { id } = parseOrThrow(idParamsSchema, req.params);
    const response: LeaveTeamResponse = await leaveTeam(db, getAuthUser(req).user.id, id);
    return response;
  });

  app.post(API_PATHS.teamChallengeClaim, { preHandler: [requireUser, requireFlag] }, async (req) => {
    const { id, code } = parseOrThrow(teamChallengeParamsSchema, req.params);
    const response: TeamChallengeClaimResponse = await claimTeamChallenge(db, getAuthUser(req).user.id, id, code);
    return response;
  });

  app.get(API_PATHS.adminTeamChallenges, { preHandler: [requireAdmin, requireFlag] }, async () => {
    const response: AdminTeamChallengesResponse = await listAdminTeamChallenges(db);
    return response;
  });

  app.patch(
    API_PATHS.adminTeamChallenge,
    { preHandler: [requireAdmin, requireFlag, writeDenied] },
    async (req) => {
      const { code } = parseOrThrow(teamChallengeCodeParamsSchema, req.params);
      const body = parseOrThrow(updateAdminTeamChallengeSchema, req.body ?? {});
      const { admin } = getAuthAdmin(req);
      const response: AdminTeamChallengeResponse = await updateAdminTeamChallenge(db, {
        admin,
        code,
        enabled: body.enabled,
        ip: requestMeta(req).ip,
      });
      return response;
    },
  );
}
