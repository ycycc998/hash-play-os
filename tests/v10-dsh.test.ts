import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { admins, featureFlags, MIGRATIONS_DIR, riskAlerts, users } from '@hash-play/database';
import {
  TEST_ADMIN_PASSWORD,
  TEST_ADMIN_USERNAME,
  TEST_BOT_TOKEN,
  TEST_DEV_SECRET,
  assertErrorShape,
  authHeader,
  createTestApp,
  loginTelegram,
  type AuthedUser,
  type TestContext,
} from './helpers';

const LATEST_MIGRATION = readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .at(-1)!;
const DSH_TOKEN = 'dsh-readonly-token-test-0123456789';
const DSH_AUTH = { authorization: `Bearer ${DSH_TOKEN}` };

describe('V1.0 M4-B19 DSH 只读监控（v10.dsh_status + DSH_READONLY_TOKEN）', () => {
  let ctx: TestContext;
  let user: AuthedUser;
  let adminToken: string;

  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, headers: Record<string, string> = {}, payload?: object) =>
    ctx.bundle.app.inject({
      method,
      url,
      headers,
      ...(payload === undefined ? {} : { payload }),
    });

  async function setFlag(enabled: boolean): Promise<void> {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v10.dsh_status'));
  }

  beforeAll(async () => {
    ctx = await createTestApp({ DSH_READONLY_TOKEN: DSH_TOKEN });
    user = await loginTelegram(ctx, { id: 610001, username: 'dshuser', first_name: 'Dsh' });
    const login = await call('POST', '/api/admin/login', {}, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD });
    expect(login.statusCode).toBe(200);
    adminToken = login.json().token;
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('鉴权与开关：无/错 token 或用户/管理员 token 均 401 DSH_UNAUTHORIZED；有效 token 但 flag 关闭 403 DSH_DISABLED', async () => {
    await setFlag(false);
    for (const headers of [
      {},
      { authorization: 'Bearer wrong-token' },
      { authorization: `Bearer ${DSH_TOKEN}x` },
      authHeader(user.token),
      authHeader(adminToken),
    ]) {
      const res = await call('GET', '/api/dsh/status', headers);
      expect(res.statusCode, JSON.stringify(headers)).toBe(401);
      assertErrorShape(res.json(), 'DSH_UNAUTHORIZED');
    }
    const disabled = await call('GET', '/api/dsh/status', DSH_AUTH);
    expect(disabled.statusCode).toBe(403);
    assertErrorShape(disabled.json(), 'DSH_DISABLED');

    // 默认 flag 为 false（fresh 数据库）
    const reset = await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled: false })
      .where(eq(featureFlags.key, 'v10.dsh_status'));
    expect(reset.rowCount ?? 0).toBeGreaterThanOrEqual(0);
  });

  it('flag 开启：200 返回真实运行指标、迁移版本、开关统计、24h 活动与风控未决告警；零敏感字段', async () => {
    await setFlag(true);
    // 真实数据准备：一个未决告警（已存在 user 由 loginTelegram 创建）
    await ctx.bundle.db.insert(riskAlerts).values({
      userId: user.userId,
      ruleCode: 'high_frequency_invite',
      severity: 'high',
      evidenceJson: { count: 10 },
      status: 'open',
    });
    const [adminRow] = await ctx.bundle.db.select().from(admins).limit(1);
    expect(adminRow).toBeTruthy();

    const totalFlags = (await ctx.bundle.db.select({ key: featureFlags.key }).from(featureFlags)).length;
    const res = await call('GET', '/api/dsh/status', DSH_AUTH);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json();
    expect(body).toMatchObject({
      status: 'ok',
      version: '1.1.0',
      schemaVersion: LATEST_MIGRATION,
      database: { healthy: true, engine: 'pglite', pool: null },
      featureFlags: { total: totalFlags, enabled: 1, pendingApproval: 1 },
      telegram: { mode: 'standby', connected: false, botUsername: 'hashtoy_bot' },
    });
    expect(typeof body.stage).toBe('string');
    expect(body.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(body.metrics).toMatchObject({
      windowSeconds: 300,
      requestCount: expect.any(Number),
      p95LatencyMs: expect.any(Number),
      error5xxCount: expect.any(Number),
    });
    expect(body.metrics.requestCount).toBeGreaterThanOrEqual(1);
    expect(body.metrics.p95LatencyMs).toBeGreaterThanOrEqual(0);
    expect(body.activity24h).toMatchObject({
      activeUsers: expect.any(Number),
      newUsers: expect.any(Number),
      gameRounds: expect.any(Number),
      openRiskAlerts: 1,
    });
    expect(body.activity24h.activeUsers).toBeGreaterThanOrEqual(1);
    expect(body.activity24h.newUsers).toBeGreaterThanOrEqual(1);
    expect(typeof body.generatedAt).toBe('string');

    // 零 PII / 零密钥 / 零 pending seed
    const raw = res.body;
    for (const forbidden of [
      DSH_TOKEN,
      TEST_BOT_TOKEN,
      TEST_ADMIN_PASSWORD,
      TEST_DEV_SECRET,
      'telegramId',
      'telegram_id',
      '"userId"',
      'serverSeed',
      'server_seed',
      'passwordHash',
      'pendingSeed',
      'authorization',
    ]) {
      expect(raw, `must not contain ${forbidden}`).not.toContain(forbidden);
    }
    // 不返回用户 ID 列表或任何用户级数据
    expect(JSON.stringify(body)).not.toContain(user.userId);
  });

  it('/api/status 保持兼容并补充 schemaVersion 与 featureFlagsEnabled（不泄露 token）', async () => {
    const res = await call('GET', '/api/status');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.schemaVersion).toBe(LATEST_MIGRATION);
    expect(body.featureFlagsEnabled).toBe(1);
    expect(body).toMatchObject({
      version: '1.1.0',
      database: { healthy: true, engine: 'pglite' },
      telegram: { botUsername: 'hashtoy_bot' },
    });
    expect(res.body).not.toContain(DSH_TOKEN);
    expect(res.body).not.toContain(TEST_BOT_TOKEN);
  });

  it('只读：调用 DSH 接口前后业务表行数不变（不写库）', async () => {
    const before = {
      users: (await ctx.bundle.db.select().from(users)).length,
      flags: (await ctx.bundle.db.select().from(featureFlags)).length,
      alerts: (await ctx.bundle.db.select().from(riskAlerts)).length,
      admins: (await ctx.bundle.db.select().from(admins)).length,
    };
    for (let i = 0; i < 3; i++) {
      expect((await call('GET', '/api/dsh/status', DSH_AUTH)).statusCode).toBe(200);
    }
    const after = {
      users: (await ctx.bundle.db.select().from(users)).length,
      flags: (await ctx.bundle.db.select().from(featureFlags)).length,
      alerts: (await ctx.bundle.db.select().from(riskAlerts)).length,
      admins: (await ctx.bundle.db.select().from(admins)).length,
    };
    expect(after).toEqual(before);
  });

  it('专属限流：60 次/分钟，第 61 次返回 429 RATE_LIMITED；豁免全局限流', async () => {
    // 使用独立 app，避免与前面用例的计数相互影响；同时打开很小的全局限流验证豁免
    const limited = await createTestApp({
      DSH_READONLY_TOKEN: DSH_TOKEN,
      RATE_LIMIT_ENABLED: 'true',
      RATE_LIMIT_MAX: '5',
      RATE_LIMIT_WINDOW_SECONDS: '60',
    });
    try {
      await limited.bundle.db
        .update(featureFlags)
        .set({ enabled: true, updatedAt: new Date() })
        .where(eq(featureFlags.key, 'v10.dsh_status'));
      for (let i = 0; i < 60; i++) {
        const res = await limited.bundle.app.inject({
          method: 'GET',
          url: '/api/dsh/status',
          headers: DSH_AUTH,
        });
        expect(res.statusCode, `request ${i + 1}`).toBe(200);
      }
      const over = await limited.bundle.app.inject({
        method: 'GET',
        url: '/api/dsh/status',
        headers: DSH_AUTH,
      });
      expect(over.statusCode).toBe(429);
      assertErrorShape(over.json(), 'RATE_LIMITED');
    } finally {
      await limited.close();
    }
  });
});
