import { existsSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeThirdPartyOrigin } from '@hash-play/shared-types';

/** 仓库根目录（apps/api/src/config.ts → ../../../） */
export const PROJECT_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

export interface AppConfig {
  nodeEnv: string;
  isProduction: boolean;
  host: string;
  port: number;
  logLevel: string;
  databaseUrl?: string;
  pgliteDir: string;

  botToken: string;
  botUsername: string;
  webappUrl: string;
  telegramLive: boolean;
  initDataMaxAgeSeconds: number;

  devAuthEnabled: boolean;
  devAuthSecret: string;

  sessionTtlDays: number;
  adminSessionTtlHours: number;
  adminUsername: string;
  adminPassword: string;

  corsOrigins: string[];
  rateLimitEnabled: boolean;
  rateLimitMax: number;
  rateLimitWindowMs: number;
  trustProxy: boolean;
  bodyLimitBytes: number;

  docsDir: string;
  /** 构建后的前端产物目录（同源托管：/ = Mini App，/admin = 管理后台） */
  webDistDir: string;
  adminDistDir: string;
  testResultsPath: string;
  releaseTag: string | null;
  /** V1.0 M4-B19：DSH 只读监控独立凭据；为空时 /api/dsh/status 全部 401 */
  dshReadonlyToken: string;
  /** V1.1 M5-B12：慢查询日志阈值（毫秒，默认 200；0 表示全部记录） */
  slowQueryLogMs: number;
  releasePublishedAt: string | null;
  /**
   * V1.0 M4-B21：第三方游戏 origin 白名单（`THIRD_PARTY_ORIGIN_ALLOWLIST`，逗号分隔 https origin）。
   * 默认空数组 = 拒绝一切第三方 origin；register/launch/callback 与本字段同时校验。
   */
  thirdPartyOriginAllowlist: string[];
  /** M4-B20：订阅回调 HMAC 密钥（`SUBSCRIPTION_WEBHOOK_SECRET`，至少 32 字符）；默认空 = 拒绝一切回调 */
  subscriptionWebhookSecret: string;
}

export function loadLocalEnv(): void {
  const envPath = join(PROJECT_ROOT, '.env');
  if (!existsSync(envPath)) return;
  try {
    process.loadEnvFile(envPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

function str(env: NodeJS.ProcessEnv, key: string, fallback = ''): string {
  const value = env[key];
  return value === undefined ? fallback : value.trim();
}

function int(env: NodeJS.ProcessEnv, key: string, fallback: number, min: number, max: number): number {
  const raw = env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${key} must be an integer between ${min} and ${max}`);
  }
  return parsed;
}

function bool(env: NodeJS.ProcessEnv, key: string, fallback: boolean): boolean {
  const raw = env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(value)) return true;
  if (['0', 'false', 'no', 'off'].includes(value)) return false;
  throw new Error(`${key} must be a boolean (true/false/1/0)`);
}

function resolveFromRoot(input: string): string {
  return isAbsolute(input) ? input : resolve(PROJECT_ROOT, input);
}

/** 读取并校验环境变量；生产模式下忽略 HASH_PLAY_DEV_AUTH，确保 dev 登录不存在 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = str(env, 'NODE_ENV', 'development');
  const isProduction = nodeEnv === 'production';

  const devAuthRequested = str(env, 'HASH_PLAY_DEV_AUTH', '0') === '1';
  const devAuthEnabled = devAuthRequested && !isProduction;
  const devAuthSecret = str(env, 'DEV_AUTH_SECRET', '');
  if (devAuthEnabled && devAuthSecret.length < 16) {
    throw new Error('DEV_AUTH_SECRET must be at least 16 characters when HASH_PLAY_DEV_AUTH=1');
  }

  const subscriptionWebhookSecret = str(env, 'SUBSCRIPTION_WEBHOOK_SECRET', '');
  if (subscriptionWebhookSecret && subscriptionWebhookSecret.length < 32) {
    throw new Error('SUBSCRIPTION_WEBHOOK_SECRET must be at least 32 characters');
  }

  const pgliteDirRaw = str(env, 'PGLITE_DIR', '.pglite');
  const pgliteDir = pgliteDirRaw === 'memory://' ? 'memory://' : resolveFromRoot(pgliteDirRaw);

  const corsOriginsRaw = str(
    env,
    'CORS_ORIGINS',
    'http://localhost:7878,http://127.0.0.1:7878,http://localhost:7879,http://127.0.0.1:7879',
  );

  // V1.0 M4-B21：第三方 origin 白名单（仅 https://host[:port]；非法条目启动即失败，默认拒绝一切）
  const thirdPartyOriginAllowlist: string[] = [];
  for (const entry of str(env, 'THIRD_PARTY_ORIGIN_ALLOWLIST', '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const normalized = normalizeThirdPartyOrigin(entry);
    if (!normalized) throw new Error('THIRD_PARTY_ORIGIN_ALLOWLIST entries must be https origins (https://host[:port])');
    if (!thirdPartyOriginAllowlist.includes(normalized)) thirdPartyOriginAllowlist.push(normalized);
  }

  return {
    nodeEnv,
    isProduction,
    host: str(env, 'HOST', '127.0.0.1'),
    port: int(env, 'PORT', 4000, 1, 65535),
    logLevel: str(env, 'LOG_LEVEL', 'info'),
    databaseUrl: str(env, 'DATABASE_URL', '') || undefined,
    pgliteDir,

    botToken: str(env, 'BOT_TOKEN', ''),
    botUsername: str(env, 'BOT_USERNAME', 'hashtoy_bot').replace(/^@/, ''),
    webappUrl: str(env, 'WEBAPP_URL', 'http://localhost:7878'),
    telegramLive: str(env, 'TELEGRAM_LIVE', '0') === '1',
    initDataMaxAgeSeconds: int(env, 'INIT_DATA_MAX_AGE_SECONDS', 3600, 30, 86400),

    devAuthEnabled,
    devAuthSecret,

    sessionTtlDays: int(env, 'SESSION_TTL_DAYS', 30, 1, 365),
    adminSessionTtlHours: int(env, 'ADMIN_SESSION_TTL_HOURS', 8, 1, 168),
    adminUsername: str(env, 'ADMIN_USERNAME', 'admin'),
    adminPassword: str(env, 'ADMIN_PASSWORD', ''),

    corsOrigins: corsOriginsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    rateLimitEnabled: bool(env, 'RATE_LIMIT_ENABLED', true),
    rateLimitMax: int(env, 'RATE_LIMIT_MAX', 300, 1, 100000),
    rateLimitWindowMs: int(env, 'RATE_LIMIT_WINDOW_SECONDS', 60, 1, 3600) * 1000,
    trustProxy: bool(env, 'TRUST_PROXY', false),
    bodyLimitBytes: int(env, 'BODY_LIMIT_BYTES', 64 * 1024, 1024, 10 * 1024 * 1024),

    docsDir: str(env, 'DOCS_DIR', '') ? resolveFromRoot(str(env, 'DOCS_DIR')) : join(PROJECT_ROOT, 'docs'),
    webDistDir: str(env, 'WEB_DIST_DIR', '')
      ? resolveFromRoot(str(env, 'WEB_DIST_DIR'))
      : join(PROJECT_ROOT, 'apps', 'web', 'dist'),
    adminDistDir: str(env, 'ADMIN_DIST_DIR', '')
      ? resolveFromRoot(str(env, 'ADMIN_DIST_DIR'))
      : join(PROJECT_ROOT, 'apps', 'admin', 'dist'),
    testResultsPath: str(env, 'TEST_RESULTS_PATH', '')
      ? resolveFromRoot(str(env, 'TEST_RESULTS_PATH'))
      : join(PROJECT_ROOT, 'artifacts', 'vitest-results.json'),
    releaseTag: str(env, 'RELEASE_TAG', '') || null,
    releasePublishedAt: str(env, 'RELEASE_PUBLISHED_AT', '') || null,
    dshReadonlyToken: str(env, 'DSH_READONLY_TOKEN', ''),
    slowQueryLogMs: int(env, 'SLOW_QUERY_LOG_MS', 200, 0, 60000),
    thirdPartyOriginAllowlist,
    subscriptionWebhookSecret,
  };
}
