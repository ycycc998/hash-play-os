import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import {
  connectDb,
  migrateHandle,
  type Db,
  type DbDriver,
  type DbHandle,
} from '@hash-play/database';
import { API_PATHS, ERROR_CODES } from '@hash-play/shared-types';
import Fastify, { type FastifyInstance, type FastifyServerOptions, type onRequestAsyncHookHandler } from 'fastify';
import { loadConfig, type AppConfig } from './config';
import type { AppContext } from './context';
import { AppError } from './errors';
import { makeRequireAdmin, makeRequireUser } from './lib/guards';
import { registerFeatureRoutes } from './routes/features';
import { registerAchievementRoutes } from './routes/achievements';
import { registerCosmeticRoutes } from './routes/cosmetics';
import { registerRewardRoutes } from './routes/rewards';
import { registerGameRoutes } from './routes/games';
import { registerPointRoutes } from './routes/points';
import { registerAdminRoutes } from './routes/admin';
import { registerAdminAnalyticsRoutes } from './routes/admin-analytics';
import { registerAdminCrmRoutes } from './routes/admin-crm';
import { registerCampaignRoutes } from './routes/campaigns';
import { registerFeedbackRoutes } from './routes/feedback';
import { registerSupportRoutes } from './routes/support';
import { registerRiskRoutes } from './routes/risk';
import { registerDshRoutes } from './routes/dsh';
import { registerFactoryRoutes } from './routes/factory';
import { registerThirdPartyRoutes } from './routes/third-party';
import { registerMembershipRoutes } from './routes/membership';
import { registerAdRoutes } from './routes/ads';
import { RequestMetrics } from './lib/metrics';
import { registerPuzzleRoutes } from './routes/puzzles';
import { registerDuelRoutes } from './routes/duels';
import { registerTeamChallengeRoutes } from './routes/team-challenges';
import { registerStageRoutes } from './routes/stages';
import { registerChestRoutes } from './routes/chests';
import { registerSeasonRoutes } from './routes/seasons';
import { registerStreakRoutes } from './routes/streak';
import { registerLeaderboardRoutes } from './routes/leaderboard';
import { registerFeaturedRoutes } from './routes/featured';
import { registerCollectionRoutes } from './routes/collection';
import { registerNotificationPrefsRoutes } from './routes/notification-prefs';
import { registerAuthRoutes } from './routes/auth';
import { registerInviteRoutes } from './routes/invite';
import { registerEventRoutes } from './routes/events';
import { registerMeRoutes } from './routes/me';
import { registerNotificationRoutes } from './routes/notifications';
import { registerStatusRoutes } from './routes/status';
import { ensureInitialAdmin } from './services/admin';
import './types';

export interface CreateAppOptions {
  /** 已加载的配置；不传时使用 env（默认 process.env）通过 loadConfig 解析 */
  config?: AppConfig;
  env?: NodeJS.ProcessEnv;
  /** 测试可注入已迁移的 Db；不传时按 config 建立真实连接并自动迁移 */
  db?: Db;
  driver?: DbDriver | 'unknown';
  logger?: FastifyServerOptions['logger'];
  seedAdmin?: boolean;
}

export interface AppBundle {
  app: FastifyInstance;
  config: AppConfig;
  db: Db;
  driver: DbDriver | 'unknown';
  startedAt: number;
  close: () => Promise<void>;
}

export async function createApp(options: CreateAppOptions = {}): Promise<AppBundle> {
  const config = options.config ?? loadConfig(options.env ?? process.env);
  const startedAt = Date.now();

  let handle: DbHandle | null = null;
  let db = options.db;
  let driver: DbDriver | 'unknown' = options.driver ?? 'pglite';

  if (!db) {
    handle = await connectDb({ databaseUrl: config.databaseUrl, pgliteDir: config.pgliteDir });
    db = handle.db;
    driver = handle.driver;
    await migrateHandle(handle);
  }

  if (options.seedAdmin !== false && config.adminPassword) {
    await ensureInitialAdmin(db, { username: config.adminUsername, password: config.adminPassword });
  }

  const defaultLogger: FastifyServerOptions['logger'] =
    config.nodeEnv === 'test'
      ? false
      : {
          level: config.logLevel,
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'req.headers["x-api-key"]',
              'req.headers["x-third-party-secret"]',
              'req.headers["x-subscription-signature"]',
              'res.headers["set-cookie"]',
            ],
            censor: '[REDACTED]',
          },
        };

  const app = Fastify({
    logger: options.logger ?? defaultLogger,
    bodyLimit: config.bodyLimitBytes,
    trustProxy: config.trustProxy,
    genReqId: (req) => {
      const incoming = req.headers['x-request-id'];
      if (typeof incoming === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(incoming)) return incoming;
      return randomUUID();
    },
  });
  app.decorateRequest('auth', null);

  // 安全响应头
  await app.register(helmet, {
    // V1.0 M4-B22：CSP 收口（仅同源脚本/连接；Telegram WebView 允许作为 frame-ancestor；
    // 关闭 upgrade-insecure-requests 以兼容本地 http 开发与隧道 http 场景）
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'self'", 'https://web.telegram.org', 'https://*.telegram.org'],
        // V1.0 M4-B21：第三方游戏 iframe 仅允许 THIRD_PARTY_ORIGIN_ALLOWLIST 白名单内 https origin（默认空 = 仅同源）
        frameSrc: ["'self'", ...config.thirdPartyOriginAllowlist],
        upgradeInsecureRequests: null,
      },
    },
    crossOriginResourcePolicy: { policy: 'same-site' },
  });

  // CORS 白名单（没有 Origin 的服务端调用不受影响）
  await app.register(cors, {
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const allowed = config.corsOrigins.includes('*') || config.corsOrigins.includes(origin);
      return callback(null, allowed);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset'],
    credentials: false,
    maxAge: 600,
  });

  // 全局限流；/api/status 与 /api/health 供只读监控使用，豁免限流
  let checkIp: ReturnType<typeof app.createRateLimit> | undefined;
  const ipGuard: onRequestAsyncHookHandler = async (request, reply) => {
    const result = await checkIp?.(request);
    if (result && !result.isAllowed && result.isExceeded) {
      reply.header('retry-after', result.ttlInSeconds);
      throw new AppError(429, ERROR_CODES.RATE_LIMITED, 'Too many requests');
    }
  };
  if (config.rateLimitEnabled) {
    // 按用户限流的路由（hook=preHandler）会替换掉全局限流，这里在 onRequest 补回全局 IP 计数。
    // 须先于插件注册：插件会向 preHandler 数组 push，先复制一份，避免污染多路由共用的数组。
    app.addHook('onRoute', (route) => {
      const limit = route.config?.rateLimit;
      if (!limit || limit.hook !== 'preHandler') return;
      route.preHandler = [route.preHandler ?? []].flat();
      const existing = [route.onRequest ?? []].flat();
      if (!existing.includes(ipGuard)) route.onRequest = [...existing, ipGuard];
    });
    await app.register(rateLimit, {
      global: true,
      max: config.rateLimitMax,
      timeWindow: config.rateLimitWindowMs,
      allowList: (request) => {
        const path = request.url.split('?')[0];
        return path === API_PATHS.status || path === API_PATHS.health || path === API_PATHS.dshStatus;
      },
      errorResponseBuilder: () => new AppError(429, ERROR_CODES.RATE_LIMITED, 'Too many requests'),
    });
    // 无参数时与全局限流共用同一计数桶与白名单
    checkIp = app.createRateLimit();
  }

  // 统一错误结构 { code, message, requestId }；不泄露堆栈
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        code: error.code,
        message: error.message,
        requestId: request.id,
      });
    }

    const err = error as { statusCode?: number; code?: string; message?: string };
    const statusCode = typeof err.statusCode === 'number' ? err.statusCode : 500;

    if (err.code === 'FST_ERR_CTP_BODY_TOO_LARGE' || statusCode === 413) {
      return reply.status(413).send({
        code: ERROR_CODES.PAYLOAD_TOO_LARGE,
        message: 'Request body too large',
        requestId: request.id,
      });
    }
    if (err.code === 'FST_ERR_RATE_LIMIT' || statusCode === 429) {
      return reply.status(429).send({
        code: ERROR_CODES.RATE_LIMITED,
        message: 'Too many requests',
        requestId: request.id,
      });
    }
    if (statusCode >= 400 && statusCode < 500) {
      return reply.status(statusCode).send({
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Invalid request',
        requestId: request.id,
      });
    }

    request.log.error({ err: { message: err.message, code: err.code } }, 'unhandled request error');
    return reply.status(500).send({
      code: ERROR_CODES.INTERNAL_ERROR,
      message: 'Internal server error',
      requestId: request.id,
    });
  });

  // 构建后的前端产物（同源托管）：/ = Mini App，/admin = 管理后台。
  // 目录不存在（前端尚未构建）时跳过，只提供 API；/api/* 永远返回 JSON 404。
  const webIndex = join(config.webDistDir, 'index.html');
  const adminIndex = join(config.adminDistDir, 'index.html');
  const hasWeb = existsSync(webIndex);
  const hasAdmin = existsSync(adminIndex);
  const assetCacheHeaders = (reply: { header: (key: string, value: string) => unknown }, filePath: string) => {
    if (/[\\/]assets[\\/]/.test(filePath)) reply.header('cache-control', 'public, max-age=31536000, immutable');
    else reply.header('cache-control', 'no-cache');
  };
  if (hasAdmin) {
    await app.register(fastifyStatic, {
      root: config.adminDistDir,
      prefix: '/admin/',
      wildcard: false,
      index: ['index.html'],
      setHeaders: assetCacheHeaders,
    });
  }
  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: config.webDistDir,
      prefix: '/',
      wildcard: false,
      index: ['index.html'],
      decorateReply: !hasAdmin,
      setHeaders: assetCacheHeaders,
    });
  }

  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    const isRead = request.method === 'GET' || request.method === 'HEAD';
    const acceptsHtml = String(request.headers.accept ?? '').includes('text/html');
    if (isRead && !path.startsWith('/api/') && acceptsHtml) {
      // SPA 回退：/admin/* → 管理后台 index.html；其余 → Mini App index.html
      if ((path === '/admin' || path.startsWith('/admin/')) && hasAdmin) {
        return reply
          .header('cache-control', 'no-cache')
          .type('text/html; charset=utf-8')
          .send(readFileSync(adminIndex, 'utf8'));
      }
      if (hasWeb && path !== '/admin' && !path.startsWith('/admin/')) {
        return reply
          .header('cache-control', 'no-cache')
          .type('text/html; charset=utf-8')
          .send(readFileSync(webIndex, 'utf8'));
      }
    }
    return reply.status(404).send({
      code: ERROR_CODES.NOT_FOUND,
      message: 'Route not found',
      requestId: request.id,
    });
  });

  const metrics = new RequestMetrics();
  app.addHook('onResponse', async (_request, reply) => {
    metrics.record(reply.statusCode, reply.elapsedTime);
  });
  const poolInfo =
    handle && driver === 'postgres'
      ? () => {
          const pool = (handle as unknown as { raw: { totalCount?: number; idleCount?: number; waitingCount?: number } })
            .raw;
          return {
            totalCount: Number(pool.totalCount ?? 0),
            idleCount: Number(pool.idleCount ?? 0),
            waitingCount: Number(pool.waitingCount ?? 0),
          };
        }
      : null;

  const ctx: AppContext = {
    config,
    db,
    driver,
    startedAt,
    inviteEnv: { botUsername: config.botUsername, webappUrl: config.webappUrl },
    metrics,
    poolInfo,
  };

  const requireUser = makeRequireUser(db);
  const requireAdmin = makeRequireAdmin(db);

  registerFeatureRoutes(app, ctx, requireUser, requireAdmin);
  registerAchievementRoutes(app, ctx, requireUser, requireAdmin);
  registerCosmeticRoutes(app, ctx, requireUser, requireAdmin);
  registerRewardRoutes(app, ctx, requireUser, requireAdmin);
  registerGameRoutes(app, ctx, requireUser, requireAdmin);
  registerPointRoutes(app, ctx, requireUser, requireAdmin);
  registerStatusRoutes(app, ctx);
  registerDshRoutes(app, ctx);
  registerFactoryRoutes(app, ctx, requireAdmin);
  registerThirdPartyRoutes(app, ctx, requireUser, requireAdmin);
  registerMembershipRoutes(app, ctx, requireUser, requireAdmin);
  registerAdRoutes(app, ctx, requireUser, requireAdmin);
  registerAuthRoutes(app, ctx, requireUser);
  registerMeRoutes(app, ctx, requireUser);
  registerInviteRoutes(app, ctx, requireUser);
  registerNotificationRoutes(app, ctx, requireUser);
  registerEventRoutes(app, ctx, requireUser);
  registerAdminRoutes(app, ctx, requireAdmin);
  registerAdminCrmRoutes(app, ctx, requireAdmin);
  registerAdminAnalyticsRoutes(app, ctx, requireAdmin);
  registerCampaignRoutes(app, ctx, requireUser, requireAdmin);
  registerFeedbackRoutes(app, ctx, requireUser, requireAdmin);
  registerSupportRoutes(app, ctx, requireUser, requireAdmin);
  registerRiskRoutes(app, ctx, requireAdmin);
  registerPuzzleRoutes(app, ctx, requireUser, requireAdmin);
  registerDuelRoutes(app, ctx, requireUser);
  registerTeamChallengeRoutes(app, ctx, requireUser, requireAdmin);
  registerStageRoutes(app, ctx, requireUser, requireAdmin);
  registerChestRoutes(app, ctx, requireUser, requireAdmin);
  registerSeasonRoutes(app, ctx, requireUser, requireAdmin);
  registerStreakRoutes(app, ctx, requireUser);
  registerLeaderboardRoutes(app, ctx, requireUser);
  registerFeaturedRoutes(app, ctx, requireUser);
  registerCollectionRoutes(app, ctx, requireUser);
  registerNotificationPrefsRoutes(app, ctx, requireUser);

  app.addHook('onClose', async () => {
    if (handle) await handle.close();
  });

  return {
    app,
    config,
    db,
    driver,
    startedAt,
    close: () => app.close(),
  };
}
