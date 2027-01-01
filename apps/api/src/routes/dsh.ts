import { createHash, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { featureFlags, pingDb } from '@hash-play/database';
import {
  API_PATHS,
  APP_VERSION,
  CURRENT_STAGE,
  ERROR_CODES,
  type DshDegradedResponse,
  type DshStatusResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import { AppError } from '../errors';
import { getActivity24h, getFeatureFlagStats, getSchemaVersion, getV11Metrics, timedQuery } from '../lib/dsh';
import { extractBearerToken } from '../lib/session';
import { isFeatureEnabled } from '../services/features';

export const DSH_FLAG = 'v10.dsh_status';
export const DSH_RATE_LIMIT_MAX = 60;
const DSH_RATE_WINDOW_MS = 60_000;

function constantTimeTokenMatch(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * V1.0 M4-B19：DSH 只读监控接口（GET /api/dsh/status）。
 * - 独立只读凭据 Authorization: Bearer <DSH_READONLY_TOKEN>（恒定时间比较）；缺失/错误 401 DSH_UNAUTHORIZED。
 * - 受 v10.dsh_status 门禁（需有效启用）；关闭 403 DSH_DISABLED。
 * - 豁免全局限流但自带 60 次/分钟专属限流；响应零 PII/密钥/pending seed；只读不写库。
 */
export function registerDshRoutes(app: FastifyInstance, ctx: AppContext): void {
  const buckets = new Map<string, { windowStart: number; count: number }>();

  app.get(API_PATHS.dshStatus, async (request, reply) => {
    const provided = extractBearerToken(request);
    if (!constantTimeTokenMatch(provided ?? '', ctx.config.dshReadonlyToken)) {
      throw new AppError(401, ERROR_CODES.DSH_UNAUTHORIZED, 'DSH read-only credential is invalid');
    }

    // 慢查询日志（M5-B12）：按 SLOW_QUERY_LOG_MS 阈值记录只读查询耗时，仅 query/durationMs/thresholdMs，无 PII/密钥
    const slowLog = request.log;
    const slowMs = ctx.config.slowQueryLogMs;
    const [flag] = await timedQuery(
      'dsh.flag_gate',
      () => ctx.db.select().from(featureFlags).where(eq(featureFlags.key, DSH_FLAG)),
      slowLog,
      slowMs,
    );
    if (!flag || !isFeatureEnabled(flag)) {
      throw new AppError(403, ERROR_CODES.DSH_DISABLED, 'DSH status is disabled');
    }

    // 专属低限流：60 次/分钟（固定窗口，按进程内计数；不记录客户端指纹）
    const nowMs = Date.now();
    const bucket = buckets.get('dsh') ?? { windowStart: nowMs, count: 0 };
    if (nowMs - bucket.windowStart >= DSH_RATE_WINDOW_MS) {
      bucket.windowStart = nowMs;
      bucket.count = 0;
    }
    if (bucket.count >= DSH_RATE_LIMIT_MAX) {
      throw new AppError(429, ERROR_CODES.RATE_LIMITED, 'Too many DSH status requests');
    }
    bucket.count += 1;
    buckets.set('dsh', bucket);

    const generatedAt = new Date().toISOString();
    const healthy = await pingDb(ctx.db);
    if (!healthy) {
      const degraded: DshDegradedResponse = { status: 'degraded', database: 'error', generatedAt };
      return reply.code(503).send(degraded);
    }

    try {
      const { config } = ctx;
      const configured = Boolean(config.botToken);
      const connected = configured && config.telegramLive;
      const mode = config.telegramLive
        ? configured
          ? 'live'
          : 'missing-token'
        : configured
          ? 'standby'
          : 'disabled';
      const [schemaVersion, flagStats, activity, v11] = await Promise.all([
        timedQuery('dsh.schema_version', () => getSchemaVersion(ctx.db), slowLog, slowMs),
        timedQuery('dsh.feature_flags', () => getFeatureFlagStats(ctx.db), slowLog, slowMs),
        timedQuery('dsh.activity24h', () => getActivity24h(ctx.db), slowLog, slowMs),
        timedQuery('dsh.v11_metrics', () => getV11Metrics(ctx.db), slowLog, slowMs),
      ]);
      const body: DshStatusResponse = {
        status: 'ok',
        version: APP_VERSION,
        stage: CURRENT_STAGE,
        schemaVersion,
        uptimeSeconds: Math.max(0, Math.floor((Date.now() - ctx.startedAt) / 1000)),
        database: {
          healthy: true,
          engine: ctx.driver === 'postgres' || ctx.driver === 'pglite' ? ctx.driver : 'unknown',
          pool: ctx.poolInfo ? ctx.poolInfo() : null,
        },
        metrics: ctx.metrics.snapshot(),
        featureFlags: flagStats,
        activity24h: activity,
        v11,
        telegram: { mode, connected, botUsername: config.botUsername },
        generatedAt,
      };
      reply.header('cache-control', 'no-store');
      return body;
    } catch {
      const degraded: DshDegradedResponse = { status: 'degraded', database: 'error', generatedAt };
      return reply.code(503).send(degraded);
    }
  });
}
