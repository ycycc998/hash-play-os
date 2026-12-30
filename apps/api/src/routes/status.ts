import { pingDb } from '@hash-play/database';
import {
  API_PATHS,
  APP_VERSION,
  CURRENT_STAGE,
  type HealthResponse,
  type StatusResponse,
} from '@hash-play/shared-types';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import { getFeatureFlagStats, getSchemaVersion } from '../lib/dsh';
import { readTestsSummary, summarizeTasksFile } from '../lib/status';

export function registerStatusRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get(API_PATHS.health, async (_request, reply) => {
    const healthy = await pingDb(ctx.db);
    const body: HealthResponse = {
      status: healthy ? 'ok' : 'degraded',
      service: 'hash-play-api',
      version: APP_VERSION,
      database: healthy ? 'ok' : 'error',
      timestamp: new Date().toISOString(),
    };
    return reply.code(healthy ? 200 : 503).send(body);
  });

  app.get(API_PATHS.status, async () => {
    const { config } = ctx;
    const healthy = await pingDb(ctx.db);
    const configured = Boolean(config.botToken);
    const connected = configured && config.telegramLive;
    const mode = config.telegramLive ? (configured ? 'live' : 'missing-token') : configured ? 'standby' : 'disabled';

    const schemaVersion = await getSchemaVersion(ctx.db);
    let featureFlagsEnabled = 0;
    try {
      featureFlagsEnabled = (await getFeatureFlagStats(ctx.db)).enabled;
    } catch {
      featureFlagsEnabled = 0;
    }

    const body: StatusResponse = {
      version: APP_VERSION,
      stage: CURRENT_STAGE,
      tasks: summarizeTasksFile(config.docsDir),
      tests: readTestsSummary(config.testResultsPath),
      uptimeSeconds: Math.max(0, Math.floor((Date.now() - ctx.startedAt) / 1000)),
      telegram: {
        connected,
        botUsername: config.botUsername,
        mode,
      },
      database: {
        healthy,
        engine: ctx.driver === 'postgres' || ctx.driver === 'pglite' ? ctx.driver : 'unknown',
      },
      lastRelease: {
        tag: config.releaseTag,
        publishedAt: config.releasePublishedAt,
      },
      schemaVersion,
      featureFlagsEnabled,
      generatedAt: new Date().toISOString(),
    };
    return body;
  });
}
