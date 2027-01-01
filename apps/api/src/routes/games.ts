import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { gameModules, gameRuleVersions } from '@hash-play/database';
import { GAME_CODES, ruleDefinition } from '@hash-play/game-engine';
import { API_PATHS } from '@hash-play/shared-types';
import type { AppContext } from '../context';
import { routeRateLimit } from '../lib/route-rate-limits';
import { AppError, parseOrThrow } from '../errors';
import { requireAdminRole } from '../lib/guards';
import { makeFeatureFlagGuard } from '../lib/feature-flags';
import { GAME_FEATURE_FLAGS } from '../services/features';
import { decodeCursor } from '../lib/pagination';
import { writeAudit } from '../lib/audit';
import { getAuthAdmin, getAuthUser } from '../types';
import { adminModules, getCommitment, history, lobbyModules, modules, play, racingTrace, roundView, verify } from '../services/games';

const codeParams = z.object({ code: z.enum(GAME_CODES) }).strict();
const pagination = z.object({ page: z.coerce.number().int().min(1).max(1000000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20), game: z.enum(GAME_CODES).optional(), cursor: z.string().trim().min(1).max(512).optional() }).strict();
const playBody = z.object({ option: z.string().min(1).max(16), clientSeed: z.string().min(1).max(128).optional(),
  idempotencyKey: z.string().min(1).max(128).optional(), commitmentHash: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict();
const versionBody = z.object({ version: z.number().int().min(2).max(2147483647), rules: z.object({
  derivation: z.string(), options: z.array(z.string()).max(10), summaryKey: z.string(),
}).strict() }).strict();

export function registerGameRoutes(app: FastifyInstance, ctx: AppContext, requireUser: preHandlerHookHandler, requireAdmin: preHandlerHookHandler) {
  const { db } = ctx;
  const checkWriter = requireAdminRole('super_admin', 'operator');
  const auditWriter: preHandlerHookHandler = async (req, reply) => {
    const admin = getAuthAdmin(req).admin;
    if (admin.role === 'viewer') {
      await writeAudit(db, { actorType: 'admin', actorId: admin.id, action: 'admin.game.write_denied', targetType: 'game', meta: { method: req.method, role: admin.role } });
    }
    await checkWriter.call(app, req, reply, () => {});
  };
  const writable = [requireAdmin, auditWriter];
  app.get(API_PATHS.games, { preHandler: requireUser }, async () => ({ items: await lobbyModules(db, ctx.config.thirdPartyOriginAllowlist) }));
  app.get(API_PATHS.gamesCommitment, { preHandler: requireUser }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    return getCommitment(db, getAuthUser(req).user.id);
  });
  const featureFlagGuard = makeFeatureFlagGuard(db);
  const gameFeatureGuard: preHandlerHookHandler = async (req, reply) => {
    const { code } = parseOrThrow(codeParams, req.params);
    const flag = GAME_FEATURE_FLAGS[code];
    if (flag) await featureFlagGuard(flag).call(app, req, reply, () => {});
  };
  app.post(API_PATHS.gamesPlay, { preHandler: [requireUser, gameFeatureGuard], config: { rateLimit: routeRateLimit('gamesPlay', { byUser: true }) } }, async req => {
    const { code } = parseOrThrow(codeParams, req.params);
    return play(db, getAuthUser(req).user.id, code, parseOrThrow(playBody, req.body));
  });
  app.get(API_PATHS.gamesHistory, { preHandler: requireUser }, async req => {
    const { page, pageSize, game, cursor } = parseOrThrow(pagination, req.query);
    const decoded = cursor ? decodeCursor(cursor) : undefined;
    const { rows, ...meta } = await history(db, page, pageSize, game, getAuthUser(req).user.id, decoded);
    return { items: rows.map(roundView), ...meta };
  });
  app.get(API_PATHS.gamesVerify, { preHandler: requireUser }, async req => {
    const { id } = parseOrThrow(z.object({ id: z.uuid() }).strict(), req.params);
    return verify(db, getAuthUser(req).user.id, id);
  });
  // V1.0 哈希赛车轨迹：受 v10.games.racing 门禁，仅本人轮次，返回可离线复算的逐帧轨迹
  app.get(
    API_PATHS.gamesRacingTrace,
    { preHandler: [requireUser, featureFlagGuard('v10.games.racing')] },
    async req => {
      const { id } = parseOrThrow(z.object({ id: z.uuid() }).strict(), req.params);
      return racingTrace(db, getAuthUser(req).user.id, id);
    },
  );
  app.get(API_PATHS.adminGames, { preHandler: requireAdmin }, async () => ({ items: await adminModules(db) }));
  app.get(API_PATHS.adminGameRounds, { preHandler: requireAdmin }, async req => {
    const { page, pageSize, game, cursor } = parseOrThrow(pagination, req.query);
    const decoded = cursor ? decodeCursor(cursor) : undefined;
    const { rows, ...meta } = await history(db, page, pageSize, game, undefined, decoded);
    return { items: rows.map(r => ({ ...roundView(r), userId: r.userId })), ...meta };
  });
  app.patch(API_PATHS.adminGame, { preHandler: writable }, async req => {
    const { code } = parseOrThrow(codeParams, req.params);
    const body = parseOrThrow(z.object({ enabled: z.boolean() }).strict(), req.body);
    await db.transaction(async tx => {
      await tx.update(gameModules).set({ enabled: body.enabled, updatedAt: new Date() }).where(eq(gameModules.code, code));
      await writeAudit(tx, { actorType: 'admin', actorId: getAuthAdmin(req).admin.id, action: 'admin.game.enabled_changed', targetType: 'game', targetId: code, meta: body });
    });
    return { game: (await modules(db)).find(m => m.code === code)! };
  });
  app.post(API_PATHS.adminGameRuleVersion, { preHandler: writable }, async (req, reply) => {
    const { code } = parseOrThrow(codeParams, req.params);
    const body = parseOrThrow(versionBody, req.body);
    const canonical = ruleDefinition(code);
    if (body.rules.derivation !== canonical.derivation || body.rules.summaryKey !== canonical.summaryKey || JSON.stringify(body.rules.options) !== JSON.stringify(canonical.options)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Only implemented canonical rules can be versioned');
    }
    await db.transaction(async tx => {
      const inserted = await tx.insert(gameRuleVersions).values({ gameCode: code, version: body.version, rulesJson: canonical }).onConflictDoNothing().returning();
      if (!inserted.length) throw new AppError(409, 'BAD_REQUEST', 'Rule version already exists');
      await writeAudit(tx, { actorType: 'admin', actorId: getAuthAdmin(req).admin.id, action: 'admin.game.rule_version_created', targetType: 'game', targetId: code, meta: { version: body.version } });
    });
    return reply.code(201).send({ gameCode: code, version: body.version, rules: canonical, active: false });
  });
}
