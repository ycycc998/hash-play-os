import { API_PATHS, ERROR_CODES, type AuthTelegramResponse } from '@hash-play/shared-types';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { AppContext } from '../context';
import { routeRateLimit } from '../lib/route-rate-limits';
import { AppError, parseOrThrow } from '../errors';
import { extractBearerToken, createSession, revokeSession, findActiveSession } from '../lib/session';
import { InitDataError, validateInitData, verifyDevAuth } from '../lib/telegram-auth';
import { toUserPublic } from '../lib/user-view';
import { devAuthSchema, telegramAuthSchema } from '../schemas';
import { loginWithTelegram } from '../services/users';
import { trackEvent } from '../services/events';
import { buildInviterPreview } from '../services/invite';
import { requestMeta } from '../types';

export function registerAuthRoutes(app: FastifyInstance, ctx: AppContext, requireUser: preHandlerHookHandler): void {
  const { db, config } = ctx;

  async function issueSession(userId: string, meta: { ip: string | null; userAgent: string | null }) {
    return createSession(db, {
      subjectType: 'user',
      subjectId: userId,
      ttlMs: config.sessionTtlDays * 24 * 60 * 60 * 1000,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  app.post(API_PATHS.authTelegram, { config: { rateLimit: routeRateLimit('authTelegram') } }, async (request) => {
    const body = parseOrThrow(telegramAuthSchema, request.body);
    if (!config.botToken) {
      throw new AppError(503, ERROR_CODES.TELEGRAM_NOT_CONFIGURED, 'Telegram bot token is not configured');
    }

    let validated: ReturnType<typeof validateInitData>;
    try {
      validated = validateInitData(body.initData, config.botToken, {
        maxAgeSeconds: config.initDataMaxAgeSeconds,
      });
    } catch (error) {
      if (error instanceof InitDataError) {
        throw new AppError(401, error.code, error.message);
      }
      throw error;
    }

    const meta = requestMeta(request);
    const result = await loginWithTelegram(db, validated.user, {
      ref: body.ref ?? validated.startParam ?? null,
      channel: body.channel ?? 'telegram',
      ip: meta.ip,
      chatType: validated.chatType ?? null,
    });
    const session = await issueSession(result.user.id, meta);
    await trackEvent(db, 'auth_success', result.user.id, { isNew: result.isNewUser });
    const inviterPreview =
      result.inviteBinding.status === 'bound' && result.inviteBinding.inviterUserId
        ? await buildInviterPreview(db, result.inviteBinding.inviterUserId)
        : null;

    const response: AuthTelegramResponse = {
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
      isNewUser: result.isNewUser,
      user: toUserPublic(result.user),
      inviteBinding: result.inviteBinding,
      inviterPreview,
    };
    return response;
  });

  // 仅当 HASH_PLAY_DEV_AUTH=1 且 NODE_ENV !== production 时注册；否则路由不存在（404）
  if (config.devAuthEnabled) {
    app.post(API_PATHS.authDev, { config: { rateLimit: routeRateLimit('authDev') } }, async (request) => {
      const body = parseOrThrow(devAuthSchema, request.body);
      const ok = verifyDevAuth(config.devAuthSecret, {
        telegramId: body.telegramId,
        timestamp: body.timestamp,
        signature: body.signature,
      });
      if (!ok) {
        throw new AppError(401, ERROR_CODES.INVALID_DEV_AUTH, 'Invalid or expired dev auth signature');
      }

      const meta = requestMeta(request);
      const result = await loginWithTelegram(
        db,
        {
          id: body.telegramId,
          username: body.username ?? null,
          first_name: body.firstName ?? '',
          last_name: body.lastName ?? null,
          language_code: body.languageCode ?? null,
        },
        { ref: body.ref ?? null, channel: body.channel ?? 'telegram', ip: meta.ip },
      );
      const session = await issueSession(result.user.id, meta);
      await trackEvent(db, 'auth_success', result.user.id, { isNew: result.isNewUser });
      const inviterPreview =
        result.inviteBinding.status === 'bound' && result.inviteBinding.inviterUserId
          ? await buildInviterPreview(db, result.inviteBinding.inviterUserId)
          : null;

      const response: AuthTelegramResponse = {
        token: session.token,
        expiresAt: session.expiresAt.toISOString(),
        isNewUser: result.isNewUser,
        user: toUserPublic(result.user),
        inviteBinding: result.inviteBinding,
        inviterPreview,
      };
      return response;
    });
  }

  app.post(API_PATHS.authLogout, { preHandler: requireUser }, async (request, reply) => {
    const token = extractBearerToken(request);
    if (token) {
      const session = await findActiveSession(db, 'user', token);
      if (session) await revokeSession(db, session.id);
    }
    return reply.code(204).send();
  });
}
