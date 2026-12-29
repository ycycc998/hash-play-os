import { API_PATHS, type MeResponse, type UserResponse } from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { parseOrThrow } from '../errors';
import { toUserPublic } from '../lib/user-view';
import { updateSettingsSchema } from '../schemas';
import { getUserEquipped } from '../services/cosmetics';
import { getInviteOverview } from '../services/invite';
import { updateUserSettings } from '../services/users';
import { getAuthUser } from '../types';

export function registerMeRoutes(app: FastifyInstance, ctx: AppContext, requireUser: preHandlerHookHandler): void {
  const { db, inviteEnv } = ctx;

  app.get(API_PATHS.me, { preHandler: requireUser }, async (request) => {
    const { user } = getAuthUser(request);
    const [invite, cosmetics] = await Promise.all([
      getInviteOverview(db, user, inviteEnv),
      getUserEquipped(db, user),
    ]);
    const response: MeResponse = { user: toUserPublic(user), invite, cosmetics };
    return response;
  });

  app.patch(API_PATHS.meSettings, { preHandler: requireUser }, async (request) => {
    const { user } = getAuthUser(request);
    const body = parseOrThrow(updateSettingsSchema, request.body);
    const updated = await updateUserSettings(db, user.id, {
      notifyOptIn: body.notifyOptIn,
      languageCode: body.languageCode,
      nickname: body.nickname,
    });
    const response: UserResponse = { user: toUserPublic(updated) };
    return response;
  });
}
