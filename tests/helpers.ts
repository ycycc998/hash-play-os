import { createApp, type AppBundle } from '../apps/api/src/app';
import { loadConfig, type AppConfig } from '../apps/api/src/config';
import { signInitData } from '../apps/api/src/lib/telegram-auth';

export const TEST_BOT_TOKEN = '123456:TEST_BOT_TOKEN_FOR_UNIT_TESTS';
export const TEST_BOT_USERNAME = 'hashtoy_bot';
export const TEST_WEBAPP_URL = 'https://example.test/app';
export const TEST_DEV_SECRET = 'test-dev-auth-secret-0123456789abcdef';
export const TEST_ADMIN_USERNAME = 'admin';
export const TEST_ADMIN_PASSWORD = 'AdminPass123!';

export function testEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const base: Record<string, string> = {
    NODE_ENV: 'test',
    PGLITE_DIR: 'memory://',
    BOT_TOKEN: TEST_BOT_TOKEN,
    BOT_USERNAME: TEST_BOT_USERNAME,
    WEBAPP_URL: TEST_WEBAPP_URL,
    TELEGRAM_LIVE: '0',
    HASH_PLAY_DEV_AUTH: '0',
    DEV_AUTH_SECRET: '',
    ADMIN_USERNAME: TEST_ADMIN_USERNAME,
    ADMIN_PASSWORD: TEST_ADMIN_PASSWORD,
    RATE_LIMIT_ENABLED: 'false',
    CORS_ORIGINS: 'http://localhost:7878,http://127.0.0.1:7879',
  };
  return { ...base, ...overrides } as NodeJS.ProcessEnv;
}

export interface TestContext {
  bundle: AppBundle;
  config: AppConfig;
  close: () => Promise<void>;
}

export async function createTestApp(overrides: Record<string, string | undefined> = {}): Promise<TestContext> {
  const env = testEnv(overrides);
  const config = loadConfig(env);
  const bundle = await createApp({ config });
  await bundle.app.ready();
  return { bundle, config, close: () => bundle.close() };
}

export interface TestUserProfile {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  language_code?: string;
}

export function makeInitData(
  profile: TestUserProfile,
  opts: { now?: number; botToken?: string; extra?: Record<string, string> } = {},
): string {
  const fields: Record<string, string> = {
    user: JSON.stringify({
      id: profile.id,
      first_name: profile.first_name ?? `User${profile.id}`,
      ...(profile.username ? { username: profile.username } : {}),
      ...(profile.last_name ? { last_name: profile.last_name } : {}),
      ...(profile.language_code ? { language_code: profile.language_code } : {}),
    }),
    ...(opts.extra ?? {}),
  };
  return signInitData(opts.botToken ?? TEST_BOT_TOKEN, fields, { now: opts.now });
}

export interface AuthedUser {
  token: string;
  userId: string;
  inviteCode: string;
  body: {
    token: string;
    expiresAt: string;
    isNewUser: boolean;
    user: { id: string; inviteCode: string; displayName: string; invitedBy: string | null };
    inviteBinding: { status: string; reason?: string; inviterUserId?: string };
    inviterPreview?: { nameInitial: string; code: string } | null;
  };
}

/** 完整走真实 initData 校验 + 登录接口 */
export async function loginTelegram(
  ctx: TestContext,
  profile: TestUserProfile,
  extra: { ref?: string; channel?: string; now?: number; initData?: string; tamper?: string } = {},
): Promise<AuthedUser> {
  const initData = extra.initData ?? makeInitData(profile, { now: extra.now });
  const payload = {
    initData: extra.tamper ?? initData,
    ...(extra.ref !== undefined ? { ref: extra.ref } : {}),
    ...(extra.channel !== undefined ? { channel: extra.channel } : {}),
  };
  const res = await ctx.bundle.app.inject({
    method: 'POST',
    url: '/api/auth/telegram',
    payload,
  });
  if (res.statusCode !== 200) {
    throw new Error(`loginTelegram failed (${res.statusCode}): ${res.body}`);
  }
  const body = res.json();
  return { token: body.token, userId: body.user.id, inviteCode: body.user.inviteCode, body };
}

export function authHeader(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

export function assertErrorShape(body: unknown, expectedCode?: string): { code: string; message: string; requestId: string } {
  const obj = body as Record<string, unknown>;
  if (!obj || typeof obj !== 'object') throw new Error('Error body must be an object');
  if (typeof obj.code !== 'string') throw new Error('Error body must contain string code');
  if (typeof obj.message !== 'string') throw new Error('Error body must contain string message');
  if (typeof obj.requestId !== 'string' || obj.requestId.length === 0) {
    throw new Error('Error body must contain non-empty requestId');
  }
  if (expectedCode && obj.code !== expectedCode) {
    throw new Error(`Expected error code ${expectedCode}, got ${obj.code}: ${obj.message}`);
  }
  if ('stack' in obj) throw new Error('Error body must not expose stack');
  return obj as { code: string; message: string; requestId: string };
}
