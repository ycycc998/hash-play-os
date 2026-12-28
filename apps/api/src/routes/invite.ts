import {
  API_PATHS,
  type InviteBindResponse,
  type InviteOverview,
  type Paginated,
  type InviteFriendItem,
} from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { parseOrThrow } from '../errors';
import { renderQrPng, renderQrSvg } from '../lib/qr';
import { toUserPublic } from '../lib/user-view';
import { inviteBindSchema, paginationSchema } from '../schemas';
import { bindInviteByCode, buildInviteLink, getInviteOverview, listInvitedFriends } from '../services/invite';
import { getAuthUser, requestMeta } from '../types';

export function registerInviteRoutes(app: FastifyInstance, ctx: AppContext, requireUser: preHandlerHookHandler): void {
  const { db, inviteEnv } = ctx;

  app.get(API_PATHS.inviteMe, { preHandler: requireUser }, async (request) => {
    const { user } = getAuthUser(request);
    const overview: InviteOverview = await getInviteOverview(db, user, inviteEnv);
    return overview;
  });

  app.get(API_PATHS.inviteQr, { preHandler: requireUser }, async (request, reply) => {
    const { user } = getAuthUser(request);
    const link = buildInviteLink(user.inviteCode, inviteEnv);
    const svg = await renderQrSvg(link);
    return reply
      .header('Content-Type', 'image/svg+xml; charset=utf-8')
      .header('Cache-Control', 'private, max-age=300')
      .send(svg);
  });

  app.get(API_PATHS.inviteQrPng, { preHandler: requireUser }, async (request, reply) => {
    const { user } = getAuthUser(request);
    const link = buildInviteLink(user.inviteCode, inviteEnv);
    const png = await renderQrPng(link);
    return reply.header('Content-Type', 'image/png').header('Cache-Control', 'private, max-age=300').send(png);
  });

  app.get(API_PATHS.invites, { preHandler: requireUser }, async (request) => {
    const { user } = getAuthUser(request);
    const query = parseOrThrow(paginationSchema, request.query);
    const response: Paginated<InviteFriendItem> = await listInvitedFriends(db, user.id, query.page, query.pageSize);
    return response;
  });

  app.post(API_PATHS.inviteBind, { preHandler: requireUser }, async (request) => {
    const { user } = getAuthUser(request);
    const body = parseOrThrow(inviteBindSchema, request.body);
    const result = await bindInviteByCode(db, user, body.code, body.channel, requestMeta(request).ip);
    const response: InviteBindResponse = { binding: result.binding, user: toUserPublic(result.user) };
    return response;
  });
}
