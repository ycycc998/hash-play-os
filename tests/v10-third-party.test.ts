import { createHash, createHmac, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  MIGRATIONS_DIR,
  admins,
  auditLogs,
  connectDb,
  featureFlags,
  migrateHandle,
  pointLedger,
  thirdPartyApps,
  thirdPartyRounds,
  thirdPartyTickets,
} from '@hash-play/database';
import { BUILTIN_GAMES, BUILTIN_GAME_LIST, GAME_CODES, ruleDefinition } from '@hash-play/game-engine';
import {
  THIRD_PARTY_CALLBACK_HEADERS,
  THIRD_PARTY_FLAG,
  normalizeThirdPartyOrigin,
  thirdPartySignaturePayload,
  type ThirdPartyCallbackFields,
} from '@hash-play/shared-types';
import { loadConfig } from '../apps/api/src/config';
import { mapDbError } from '../apps/api/src/errors';
import {
  authHeader,
  createTestApp,
  loginTelegram,
  TEST_ADMIN_PASSWORD,
  TEST_ADMIN_USERNAME,
  type AuthedUser,
  type TestContext,
} from './helpers';

const ALLOWED_ORIGIN = 'https://partner.example.com';
const SECOND_ALLOWED_ORIGIN = 'https://mini.example.org:8443';

function signCallback(
  secret: string,
  body: ThirdPartyCallbackFields,
  opts?: { timestamp?: number; nonce?: string; secretHeader?: string; signatureOverride?: string },
) {
  const timestamp = String(opts?.timestamp ?? Math.floor(Date.now() / 1000));
  const nonce = opts?.nonce ?? `n_${randomBytes(12).toString('hex')}`;
  const signature =
    opts?.signatureOverride ??
    createHmac('sha256', secret).update(thirdPartySignaturePayload(timestamp, nonce, body), 'utf8').digest('hex');
  return {
    [THIRD_PARTY_CALLBACK_HEADERS.secret]: opts?.secretHeader ?? secret,
    [THIRD_PARTY_CALLBACK_HEADERS.timestamp]: timestamp,
    [THIRD_PARTY_CALLBACK_HEADERS.nonce]: nonce,
    [THIRD_PARTY_CALLBACK_HEADERS.signature]: signature,
  };
}

function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

describe('M4-B21 插件接口与第三方 origin 白名单单元测试', () => {
  it('BUILTIN_GAMES 注册表与 GAME_CODES / ruleDefinition 一致，包含插件元数据', () => {
    expect(BUILTIN_GAME_LIST).toHaveLength(GAME_CODES.length);
    expect(GAME_CODES).toHaveLength(7);
    for (const code of GAME_CODES) {
      const def = BUILTIN_GAMES[code];
      expect(def).toMatchObject({
        code,
        nameKey: `games.${code}.name`,
        provider: 'builtin',
        entry: 'route',
        badgeKey: null,
        iconKey: code,
      });
      const rules = ruleDefinition(code);
      expect(rules.options).toEqual([...def.options]);
      expect(rules.derivation).toBe(def.derivation);
      expect(rules.summaryKey).toBe(def.summaryKey);
    }
  });

  it('normalizeThirdPartyOrigin 仅允许合法 https://host[:port]，拒绝 http/javascript/data/IP/localhost/path', () => {
    expect(normalizeThirdPartyOrigin('https://partner.example.com')).toBe('https://partner.example.com');
    expect(normalizeThirdPartyOrigin('https://mini.example.org:8443/')).toBe('https://mini.example.org:8443');
    for (const bad of [
      '',
      'http://partner.example.com',
      'javascript:alert(1)',
      'data:text/html,<h1>x</h1>',
      'https://localhost',
      'https://localhost:3000',
      'https://foo.local',
      'https://127.0.0.1',
      'https://[::1]',
      'https://user:pass@partner.example.com',
      'https://partner.example.com/path',
      'https://partner.example.com?a=1',
      'https://partner.example.com#hash',
      null,
      123,
    ]) {
      expect(normalizeThirdPartyOrigin(bad), String(bad)).toBeNull();
    }
  });

  it('loadConfig 解析合法白名单并拒绝非法条目', () => {
    const empty = loadConfig({});
    expect(empty.thirdPartyOriginAllowlist).toEqual([]);
    const ok = loadConfig({ THIRD_PARTY_ORIGIN_ALLOWLIST: ` ${ALLOWED_ORIGIN}, ${SECOND_ALLOWED_ORIGIN}, ${ALLOWED_ORIGIN} ` });
    expect(ok.thirdPartyOriginAllowlist).toEqual([ALLOWED_ORIGIN, SECOND_ALLOWED_ORIGIN]);
    expect(() => loadConfig({ THIRD_PARTY_ORIGIN_ALLOWLIST: 'http://evil.example.com' })).toThrow();
    expect(() => loadConfig({ THIRD_PARTY_ORIGIN_ALLOWLIST: 'javascript:alert(1)' })).toThrow();
  });
});

describe('M4-B21 迁移 0023 幂等与数据库约束', () => {
  it('重复执行 0023 幂等；flag 默认 false + requires_approval=true；约束与只追加触发器生效', async () => {
    const handle = await connectDb();
    try {
      await migrateHandle(handle);
      const sqlText = readFileSync(join(MIGRATIONS_DIR, '0023_v10_third_party.sql'), 'utf8');
      await (handle.raw as { exec(sql: string): Promise<unknown> }).exec(sqlText);
      await (handle.raw as { exec(sql: string): Promise<unknown> }).exec(sqlText);

      const [flag] = await handle.db.select().from(featureFlags).where(eq(featureFlags.key, THIRD_PARTY_FLAG));
      expect(flag).toMatchObject({ key: THIRD_PARTY_FLAG, enabled: false, requiresApproval: true, approvedAt: null, approvedBy: null });

      // 非法 origin、超上限 daily_hp_cap、非法 scope 被 DB CHECK 拒绝
      const validHash = sha256Hex('test-secret');
      await expect(
        handle.db.insert(thirdPartyApps).values({
          code: 'bad_http',
          name: 'Bad',
          nameKey: 'thirdParty.bad.name',
          originUrl: 'http://evil.example.com',
          secretHash: validHash,
        }),
      ).rejects.toThrow();
      await expect(
        handle.db.insert(thirdPartyApps).values({
          code: 'bad_cap',
          name: 'Bad Cap',
          nameKey: 'thirdParty.bad.name',
          originUrl: ALLOWED_ORIGIN,
          secretHash: validHash,
          dailyHpCap: 21,
        }),
      ).rejects.toThrow();
      await expect(
        handle.db.insert(thirdPartyApps).values({
          code: 'bad_scope',
          name: 'Bad Scope',
          nameKey: 'thirdParty.bad.name',
          originUrl: ALLOWED_ORIGIN,
          secretHash: validHash,
          allowedScopes: ['deduct_points'],
        }),
      ).rejects.toThrow();
    } finally {
      await handle.close();
    }
  });
});

describe('M4-B21 第三方游戏接入 API + 大厅合并（隔离内存 PGlite）', () => {
  let ctx: TestContext;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let superAdminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let appSecret = '';
  let secondAppSecret = '';

  const call = (
    method: 'GET' | 'POST' | 'PATCH',
    url: string,
    opts?: { token?: string; payload?: unknown; headers?: Record<string, string> },
  ) =>
    ctx.bundle.app.inject({
      method,
      url,
      headers: {
        ...(opts?.token ? authHeader(opts.token) : {}),
        ...(opts?.headers ?? {}),
      },
      ...(opts?.payload === undefined ? {} : { payload: opts.payload as Record<string, unknown> }),
    });

  beforeAll(async () => {
    ctx = await createTestApp({
      THIRD_PARTY_ORIGIN_ALLOWLIST: `${ALLOWED_ORIGIN},${SECOND_ALLOWED_ORIGIN}`,
    });
    alice = await loginTelegram(ctx, { id: 960001, username: 'alice_tp' });
    bob = await loginTelegram(ctx, { id: 960002, username: 'bob_tp' });
    superAdminToken = (
      await call('POST', '/api/admin/login', {
        payload: { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD },
      })
    ).json().token;
    const [root] = await ctx.bundle.db.select().from(admins);
    for (const role of ['operator', 'viewer'] as const) {
      await ctx.bundle.db.insert(admins).values({
        username: `tp_${role}`,
        role,
        passwordHash: root!.passwordHash,
      });
      const token = (
        await call('POST', '/api/admin/login', {
          payload: { username: `tp_${role}`, password: TEST_ADMIN_PASSWORD },
        })
      ).json().token;
      if (role === 'operator') operatorToken = token;
      else viewerToken = token;
    }
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('CSP frame-src 仅包含 self 与 THIRD_PARTY_ORIGIN_ALLOWLIST 白名单', async () => {
    const res = await call('GET', '/api/health');
    expect(res.statusCode).toBe(200);
    const csp = String(res.headers['content-security-policy'] ?? '');
    expect(csp).toContain(`frame-src 'self' ${ALLOWED_ORIGIN} ${SECOND_ALLOWED_ORIGIN}`);
  });

  it('flag 关闭态：大厅仅返回 7 款内置游戏，ticket/launch/callback/admin 均 403 FEATURE_DISABLED', async () => {
    const gamesRes = await call('GET', '/api/games', { token: alice.token });
    expect(gamesRes.statusCode).toBe(200);
    const items = gamesRes.json().items as Array<Record<string, unknown>>;
    expect(items).toHaveLength(7);
    expect(items.every((g) => g.provider === 'builtin' && g.entry === 'route' && g.badgeKey === null)).toBe(true);

    expect((await call('POST', '/api/third-party/apps/demo_game/ticket', { token: alice.token })).json()).toMatchObject({
      code: 'FEATURE_DISABLED',
    });
    expect((await call('GET', '/api/third-party/apps/demo_game/launch', { token: alice.token })).json()).toMatchObject({
      code: 'FEATURE_DISABLED',
    });
    expect((await call('POST', '/api/third-party/apps/demo_game/callback', { payload: {} })).json()).toMatchObject({
      code: 'FEATURE_DISABLED',
    });
    expect((await call('GET', '/api/admin/third-party-apps', { token: superAdminToken })).statusCode).toBe(403);
    expect((await call('POST', '/api/admin/third-party-apps', { token: superAdminToken, payload: {} })).statusCode).toBe(403);
  });

  it('v10.third_party 要求审批：未审批开启返回 403 FEATURE_APPROVAL_REQUIRED；审批不自动开启', async () => {
    const denied = await call('PATCH', `/api/admin/features/${THIRD_PARTY_FLAG}`, {
      token: superAdminToken,
      payload: { enabled: true },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().code).toBe('FEATURE_APPROVAL_REQUIRED');

    const approved = await call('POST', `/api/admin/features/${THIRD_PARTY_FLAG}/approve`, {
      token: superAdminToken,
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().feature.enabled).toBe(false);

    const enabled = await call('PATCH', `/api/admin/features/${THIRD_PARTY_FLAG}`, {
      token: superAdminToken,
      payload: { enabled: true },
    });
    expect(enabled.statusCode).toBe(200);
    expect(enabled.json().feature.enabled).toBe(true);
  });

  it('管理端 RBAC + origin 校验 + 密钥哈希存储 + 审批门禁 + 审计无密钥', async () => {
    // 鉴权隔离
    expect((await call('GET', '/api/admin/third-party-apps', { token: alice.token })).statusCode).toBe(401);
    expect((await call('POST', '/api/third-party/apps/demo_game/ticket', { token: superAdminToken })).statusCode).toBe(401);

    // viewer/operator 只读，写返回 403 + 审计
    for (const [token, role] of [
      [viewerToken, 'viewer'],
      [operatorToken, 'operator'],
    ] as const) {
      expect((await call('GET', '/api/admin/third-party-apps', { token })).statusCode).toBe(200);
      for (const req of [
        call('POST', '/api/admin/third-party-apps', { token, payload: { code: 'x_app', name: 'X', originUrl: ALLOWED_ORIGIN } }),
        call('PATCH', '/api/admin/third-party-apps/x_app', { token, payload: { name: 'Y' } }),
        call('POST', '/api/admin/third-party-apps/x_app/approve', { token, payload: {} }),
        call('POST', '/api/admin/third-party-apps/x_app/rotate-secret', { token, payload: {} }),
      ]) {
        const res = await req;
        expect(res.statusCode).toBe(403);
        expect(res.json().code).toBe('ADMIN_FORBIDDEN');
      }
      const logs = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.third_party.write_denied'));
      expect(logs.filter((l) => l.meta?.role === role)).toHaveLength(4);
    }

    // 非法 origin / 非白名单 origin 拒绝
    for (const originUrl of [
      'http://partner.example.com',
      'javascript:alert(1)',
      'data:text/html,hi',
      'https://not-allowlisted.example.net',
    ]) {
      const bad = await call('POST', '/api/admin/third-party-apps', {
        token: superAdminToken,
        payload: { code: 'bad_origin', name: 'Bad', originUrl },
      });
      expect(bad.statusCode, originUrl).toBe(400);
      expect(bad.json().code).toBe('VALIDATION_ERROR');
    }

    // super_admin 创建成功：只返回一次明文 secret；库内只存哈希；默认 enabled=false 且未审批
    const createRes = await call('POST', '/api/admin/third-party-apps', {
      token: superAdminToken,
      payload: {
        code: 'demo_game',
        name: 'Demo Mini Game',
        originUrl: ALLOWED_ORIGIN,
        iconKey: 'rocket',
        sortOrder: 50,
        dailyHpCap: 2,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const createdBody = createRes.json();
    appSecret = createdBody.secret;
    expect(appSecret).toMatch(/^[a-f0-9]{64}$/);
    expect(createdBody.app).toMatchObject({
      code: 'demo_game',
      name: 'Demo Mini Game',
      originUrl: ALLOWED_ORIGIN,
      iconKey: 'rocket',
      sortOrder: 50,
      enabled: false,
      dailyHpCap: 2,
      allowedScopes: ['session_completed'],
      approvedAt: null,
      approvedBy: null,
    });
    expect(createdBody.app).not.toHaveProperty('secret');
    expect(createdBody.app).not.toHaveProperty('secretHash');

    // 创建第二个应用用于跨应用票据拒绝测试
    const secondRes = await call('POST', '/api/admin/third-party-apps', {
      token: superAdminToken,
      payload: { code: 'second_game', name: 'Second Game', originUrl: SECOND_ALLOWED_ORIGIN, sortOrder: 60, dailyHpCap: 0 },
    });
    expect(secondRes.statusCode).toBe(201);
    secondAppSecret = secondRes.json().secret;
    await call('POST', '/api/admin/third-party-apps/second_game/approve', { token: superAdminToken, payload: {} });
    await call('PATCH', '/api/admin/third-party-apps/second_game', { token: superAdminToken, payload: { enabled: true } });

    // 重复 code 返回 409
    const dup = await call('POST', '/api/admin/third-party-apps', {
      token: superAdminToken,
      payload: { code: 'demo_game', name: 'Dup', originUrl: ALLOWED_ORIGIN },
    });
    expect(dup.statusCode).toBe(409);

    // 库内只存哈希，不含明文
    const [row] = await ctx.bundle.db.select().from(thirdPartyApps).where(eq(thirdPartyApps.code, 'demo_game'));
    expect(row!.secretHash).toBe(sha256Hex(appSecret));
    expect(row!.secretHash).not.toBe(appSecret);

    // 未审批不能启用
    const enableBeforeApprove = await call('PATCH', '/api/admin/third-party-apps/demo_game', {
      token: superAdminToken,
      payload: { enabled: true },
    });
    expect(enableBeforeApprove.statusCode).toBe(403);
    expect(enableBeforeApprove.json().code).toBe('THIRD_PARTY_NOT_ALLOWED');

    // GET 列表绝不返回 secret 或 secretHash
    const listRes = await call('GET', '/api/admin/third-party-apps', { token: viewerToken });
    const serialized = listRes.body;
    expect(serialized).not.toContain(appSecret);
    expect(serialized).not.toContain(row!.secretHash);

    // 审批（不自动启用）→ 再启用
    const approveRes = await call('POST', '/api/admin/third-party-apps/demo_game/approve', {
      token: superAdminToken,
      payload: {},
    });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.json().app.enabled).toBe(false);
    expect(approveRes.json().app.approvedAt).toEqual(expect.any(String));

    const enableRes = await call('PATCH', '/api/admin/third-party-apps/demo_game', {
      token: superAdminToken,
      payload: { enabled: true },
    });
    expect(enableRes.statusCode).toBe(200);
    expect(enableRes.json().app.enabled).toBe(true);

    // 审计中不包含明文 secret 或 secretHash
    const allLogs = await ctx.bundle.db.select().from(auditLogs);
    const logsText = JSON.stringify(allLogs);
    expect(logsText).not.toContain(appSecret);
    expect(logsText).not.toContain(row!.secretHash);
  });

  it('大厅 /api/games 合并内置 7 款 + 启用第三方，禁用即消失', async () => {
    // 先临时禁用 second_game，验证 7 + 1 = 8
    await call('PATCH', '/api/admin/third-party-apps/second_game', { token: superAdminToken, payload: { enabled: false } });
    const res1 = await call('GET', '/api/games', { token: alice.token });
    expect(res1.statusCode).toBe(200);
    const items1 = res1.json().items as Array<Record<string, unknown>>;
    expect(items1).toHaveLength(8);
    expect(items1.filter((g) => g.provider === 'builtin')).toHaveLength(7);
    const tp = items1.find((g) => g.code === 'demo_game')!;
    expect(tp).toMatchObject({
      code: 'demo_game',
      name: 'Demo Mini Game',
      nameKey: 'thirdParty.demo_game.name',
      enabled: true,
      rulesVersion: 1,
      sortOrder: 50,
      provider: 'third_party',
      entry: 'ticket',
      category: 'third_party',
      badgeKey: 'games.badge.thirdParty',
      iconKey: 'rocket',
      rules: { derivation: 'third-party-callback-v1', options: [], summaryKey: 'games.thirdParty.rules' },
    });

    // 排序升序
    const orders = items1.map((i) => Number(i.sortOrder));
    expect(orders).toEqual([...orders].sort((a, b) => a - b));

    // 禁用 demo_game 后立即从大厅消失
    await call('PATCH', '/api/admin/third-party-apps/demo_game', { token: superAdminToken, payload: { enabled: false } });
    const res2 = await call('GET', '/api/games', { token: alice.token });
    expect(res2.json().items).toHaveLength(7);
    expect(res2.json().items.some((g: { code: string }) => g.code === 'demo_game')).toBe(false);

    // 恢复 demo_game 与 second_game 供后续测试使用
    await call('PATCH', '/api/admin/third-party-apps/demo_game', { token: superAdminToken, payload: { enabled: true } });
    await call('PATCH', '/api/admin/third-party-apps/second_game', { token: superAdminToken, payload: { enabled: true } });
  });

  it('ticket 与 launch 响应零敏感字段，库内仅存哈希，且过期/跨应用/一次性均拒绝', async () => {
    const ticketRes = await call('POST', '/api/third-party/apps/demo_game/ticket', { token: alice.token });
    expect(ticketRes.statusCode).toBe(200);
    expect(ticketRes.headers['cache-control']).toBe('no-store');
    const ticketJson = ticketRes.json();
    expect(Object.keys(ticketJson).sort()).toEqual(['appCode', 'expiresAt', 'ticket']);
    for (const forbidden of [alice.token, alice.userId, '960001', 'initData', 'telegramId', 'session']) {
      expect(ticketRes.body).not.toContain(forbidden);
    }

    const launchRes = await call('GET', '/api/third-party/apps/demo_game/launch', { token: alice.token });
    expect(launchRes.statusCode).toBe(200);
    expect(launchRes.headers['cache-control']).toBe('no-store');
    const launchJson = launchRes.json();
    expect(Object.keys(launchJson).sort()).toEqual(['appCode', 'expiresAt', 'name', 'nameKey', 'originUrl', 'ticket']);
    expect(launchJson.originUrl).toBe(ALLOWED_ORIGIN);
    for (const forbidden of [alice.token, alice.userId, '960001', 'initData', 'telegramId', 'session']) {
      expect(launchRes.body).not.toContain(forbidden);
    }

    // 库内只存 sha256(ticket)
    const [ticketRow] = await ctx.bundle.db
      .select()
      .from(thirdPartyTickets)
      .where(eq(thirdPartyTickets.nonce, sha256Hex(ticketJson.ticket)));
    expect(ticketRow).toBeDefined();
    expect(ticketRow!.nonce).not.toBe(ticketJson.ticket);

    // 跨应用票据拒绝（demo_game 的票据发给 second_game）
    const crossBody: ThirdPartyCallbackFields = {
      event: 'session_completed',
      ticket: ticketJson.ticket,
      gameRoundExternalId: 'cross-round-1',
      idempotencyKey: 'cross_idem_0001',
    };
    const crossRes = await call('POST', '/api/third-party/apps/second_game/callback', {
      payload: crossBody,
      headers: signCallback(secondAppSecret, crossBody),
    });
    expect(crossRes.statusCode).toBe(401);
    expect(crossRes.json().code).toBe('THIRD_PARTY_SIGNATURE_INVALID');

    // 过期票据拒绝
    const expiredTicket = (await call('POST', '/api/third-party/apps/demo_game/ticket', { token: alice.token })).json().ticket;
    await ctx.bundle.db
      .update(thirdPartyTickets)
      .set({ createdAt: new Date(Date.now() - 120_000), expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(thirdPartyTickets.nonce, sha256Hex(expiredTicket)));
    const expBody: ThirdPartyCallbackFields = {
      event: 'session_completed',
      ticket: expiredTicket,
      gameRoundExternalId: 'exp-round-1',
      idempotencyKey: 'exp_idem_0001',
    };
    const expRes = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: expBody,
      headers: signCallback(appSecret, expBody),
    });
    expect(expRes.statusCode).toBe(401);
    expect(expRes.json().code).toBe('THIRD_PARTY_SIGNATURE_INVALID');
  });

  it('回调 HMAC 校验、防重放、幂等重试、daily_hp_cap 封顶、严格禁资金/扣分字段与只追加触发器', async () => {
    const t1 = (await call('POST', '/api/third-party/apps/demo_game/ticket', { token: bob.token })).json().ticket;
    const body1: ThirdPartyCallbackFields = {
      event: 'session_completed',
      ticket: t1,
      gameRoundExternalId: 'ext-round-1',
      idempotencyKey: 'idem_round_0001',
    };

    // 禁止扣分/资金/转账/userId 字段（strict schema → 400）
    for (const extra of [
      { deductHp: 5 },
      { amount: 100 },
      { transferTo: alice.userId },
      { recharge: true },
      { withdraw: 1 },
      { payout: 50 },
      { userId: alice.userId },
      { event: 'deduct_points' },
    ]) {
      const bad = await call('POST', '/api/third-party/apps/demo_game/callback', {
        payload: { ...body1, ...extra },
        headers: signCallback(appSecret, body1),
      });
      expect(bad.statusCode, JSON.stringify(extra)).toBe(400);
      expect(bad.json().code).toBe('VALIDATION_ERROR');
    }

    // 错签 / 错 secret / 过期时间戳 → 401
    expect(
      (
        await call('POST', '/api/third-party/apps/demo_game/callback', {
          payload: body1,
          headers: signCallback(appSecret, body1, { signatureOverride: 'a'.repeat(64) }),
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await call('POST', '/api/third-party/apps/demo_game/callback', {
          payload: body1,
          headers: signCallback(appSecret, body1, { secretHeader: 'b'.repeat(64) }),
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await call('POST', '/api/third-party/apps/demo_game/callback', {
          payload: body1,
          headers: signCallback(appSecret, body1, { timestamp: Math.floor(Date.now() / 1000) - 600 }),
        })
      ).statusCode,
    ).toBe(401);

    // 合法第 1 局 → 发放 1 HP / 2 XP
    const nonce1 = `nonce_${randomBytes(10).toString('hex')}`;
    const ok1 = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: body1,
      headers: signCallback(appSecret, body1, { nonce: nonce1 }),
    });
    expect(ok1.statusCode).toBe(200);
    expect(ok1.json()).toEqual({
      accepted: true,
      event: 'session_completed',
      duplicate: false,
      status: 'granted',
      grantedHp: 1,
      grantedXp: 2,
      dailyHpCap: 2,
      hpGrantedToday: 1,
    });

    // 幂等重试 → 200 duplicate=true，不重复发放
    const dup1 = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: body1,
      headers: signCallback(appSecret, body1, { nonce: nonce1 }),
    });
    expect(dup1.statusCode).toBe(200);
    expect(dup1.json()).toMatchObject({ accepted: true, duplicate: true, status: 'granted', grantedHp: 1, grantedXp: 2 });

    // 同 idempotencyKey 换内容 → 409 IDEMPOTENCY_CONFLICT
    const conflictBody: ThirdPartyCallbackFields = { ...body1, gameRoundExternalId: 'ext-round-different' };
    const conflictRes = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: conflictBody,
      headers: signCallback(appSecret, conflictBody),
    });
    expect(conflictRes.statusCode).toBe(409);
    expect(conflictRes.json().code).toBe('IDEMPOTENCY_CONFLICT');

    // 已使用票据 + 新 idempotencyKey → 401
    const reuseBody: ThirdPartyCallbackFields = { ...body1, idempotencyKey: 'idem_round_reuse_0001' };
    const reuseRes = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: reuseBody,
      headers: signCallback(appSecret, reuseBody),
    });
    expect(reuseRes.statusCode).toBe(401);
    expect(reuseRes.json().code).toBe('THIRD_PARTY_SIGNATURE_INVALID');

    // 第 2 局 → 发放 1 HP / 2 XP（累计 2/2 达上限）
    const t2 = (await call('POST', '/api/third-party/apps/demo_game/ticket', { token: bob.token })).json().ticket;
    const body2: ThirdPartyCallbackFields = {
      event: 'session_completed',
      ticket: t2,
      gameRoundExternalId: 'ext-round-2',
      idempotencyKey: 'idem_round_0002',
    };
    // 复用 nonce1 → 401 防重放
    const replayRes = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: body2,
      headers: signCallback(appSecret, body2, { nonce: nonce1 }),
    });
    expect(replayRes.statusCode).toBe(401);

    const ok2 = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: body2,
      headers: signCallback(appSecret, body2),
    });
    expect(ok2.statusCode).toBe(200);
    expect(ok2.json()).toMatchObject({ accepted: true, duplicate: false, status: 'granted', grantedHp: 1, grantedXp: 2, hpGrantedToday: 2 });

    // 第 3 局 → daily_hp_cap 封顶，不发但 200 记录
    const t3 = (await call('POST', '/api/third-party/apps/demo_game/ticket', { token: bob.token })).json().ticket;
    const body3: ThirdPartyCallbackFields = {
      event: 'session_completed',
      ticket: t3,
      gameRoundExternalId: 'ext-round-3',
      idempotencyKey: 'idem_round_0003',
    };
    const ok3 = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: body3,
      headers: signCallback(appSecret, body3),
    });
    expect(ok3.statusCode).toBe(200);
    expect(ok3.json()).toMatchObject({ accepted: true, duplicate: false, status: 'capped', grantedHp: 0, grantedXp: 0, hpGrantedToday: 2 });

    // 账本严格只记 2 次 HP + 2 次 XP
    const ledgerRows = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, bob.userId));
    expect(ledgerRows.filter((r) => r.reason === 'third_party_complete' && r.currency === 'HP').map((r) => r.delta)).toEqual([1, 1]);
    expect(ledgerRows.filter((r) => r.reason === 'third_party_complete' && r.currency === 'XP').map((r) => r.delta)).toEqual([2, 2]);

    // 跨用户拒绝：票据只归属签发用户 bob；夹带他人 userId 已被上方 400 拒收；他人（alice）账本零第三方发放
    const aliceLedger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, alice.userId));
    expect(aliceLedger.filter((r) => r.reason === 'third_party_complete')).toHaveLength(0);

    // 触发器禁止 UPDATE / DELETE third_party_rounds
    const [roundRow] = await ctx.bundle.db.select().from(thirdPartyRounds).where(eq(thirdPartyRounds.appCode, 'demo_game'));
    try {
      await ctx.bundle.db.update(thirdPartyRounds).set({ grantedHp: 9 }).where(eq(thirdPartyRounds.id, roundRow!.id));
      expect.unreachable('should throw');
    } catch (err) {
      expect(mapDbError(err)?.statusCode).toBe(409);
    }
    try {
      await ctx.bundle.db.delete(thirdPartyRounds).where(eq(thirdPartyRounds.id, roundRow!.id));
      expect.unreachable('should throw');
    } catch (err) {
      expect(mapDbError(err)?.statusCode).toBe(409);
    }
  });

  it('并发重复回调：同 idempotencyKey 只发放一次，其余返回 duplicate=true', async () => {
    const carol = await loginTelegram(ctx, { id: 960003, username: 'carol_tp' });
    const ticket = (await call('POST', '/api/third-party/apps/demo_game/ticket', { token: carol.token })).json().ticket as string;
    const body: ThirdPartyCallbackFields = {
      event: 'session_completed',
      ticket,
      gameRoundExternalId: 'concurrent-round-1',
      idempotencyKey: 'concurrent_idem_0001',
    };
    const headers = signCallback(appSecret, body);
    const results = await Promise.all(
      Array.from({ length: 3 }, () =>
        call('POST', '/api/third-party/apps/demo_game/callback', { payload: body, headers }),
      ),
    );
    for (const res of results) {
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({ accepted: true, status: 'granted', grantedHp: 1, grantedXp: 2 });
    }
    expect(results.filter((r) => r.json().duplicate === false)).toHaveLength(1);
    expect(results.filter((r) => r.json().duplicate === true)).toHaveLength(2);
    const ledger = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, carol.userId));
    expect(ledger.filter((r) => r.reason === 'third_party_complete' && r.currency === 'HP')).toHaveLength(1);
    expect(ledger.filter((r) => r.reason === 'third_party_complete' && r.currency === 'XP')).toHaveLength(1);
  });

  it('rotate-secret 立即让旧密钥失效并启用新密钥，且 daily_hp_cap=0 不发分', async () => {
    const rotateRes = await call('POST', '/api/admin/third-party-apps/demo_game/rotate-secret', {
      token: superAdminToken,
      payload: {},
    });
    expect(rotateRes.statusCode).toBe(200);
    const newSecret = rotateRes.json().secret as string;
    expect(newSecret).toMatch(/^[a-f0-9]{64}$/);
    expect(newSecret).not.toBe(appSecret);

    const t = (await call('POST', '/api/third-party/apps/demo_game/ticket', { token: alice.token })).json().ticket;
    const body: ThirdPartyCallbackFields = {
      event: 'session_completed',
      ticket: t,
      gameRoundExternalId: 'rotate-round-1',
      idempotencyKey: 'rotate_idem_0001',
    };
    const oldRes = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: body,
      headers: signCallback(appSecret, body),
    });
    expect(oldRes.statusCode).toBe(401);

    const newRes = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: body,
      headers: signCallback(newSecret, body),
    });
    expect(newRes.statusCode).toBe(200);
    expect(newRes.json()).toMatchObject({ accepted: true, status: 'granted', grantedHp: 1, grantedXp: 2 });

    // daily_hp_cap=0 的 second_game 正常 200 记录但 0/0 发放
    const t0 = (await call('POST', '/api/third-party/apps/second_game/ticket', { token: alice.token })).json().ticket;
    const body0: ThirdPartyCallbackFields = {
      event: 'session_completed',
      ticket: t0,
      gameRoundExternalId: 'cap0-round-1',
      idempotencyKey: 'cap0_idem_0001',
    };
    const res0 = await call('POST', '/api/third-party/apps/second_game/callback', {
      payload: body0,
      headers: signCallback(secondAppSecret, body0),
    });
    expect(res0.statusCode).toBe(200);
    expect(res0.json()).toMatchObject({ accepted: true, status: 'capped', grantedHp: 0, grantedXp: 0, dailyHpCap: 0 });
  });

  const ticketFor = async (user: AuthedUser) =>
    (await call('POST', '/api/third-party/apps/demo_game/ticket', { token: user.token })).json().ticket as string;
  const roundBody = (ticket: string, tag: string): ThirdPartyCallbackFields => ({
    event: 'session_completed',
    ticket,
    gameRoundExternalId: `${tag}-round`,
    idempotencyKey: `${tag}_idem_0001`,
  });
  const rewardRows = async (userId: string) =>
    (await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, userId))).filter(
      (r) => r.reason === 'third_party_complete',
    );
  /** 轮换密钥，使本用例不依赖前面用例留下的密钥 */
  const freshSecret = async () =>
    (await call('POST', '/api/admin/third-party-apps/demo_game/rotate-secret', { token: superAdminToken, payload: {} }))
      .json().secret as string;

  it('super_admin 的创建/审批/修改/轮换均写审计，且记录操作人', async () => {
    await freshSecret();
    const logs = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.targetId, 'demo_game'));
    for (const action of ['created', 'approved', 'updated', 'secret_rotated']) {
      const hit = logs.find((l) => l.action === `admin.third_party.${action}`);
      expect(hit, action).toMatchObject({ actorType: 'admin', actorLabel: TEST_ADMIN_USERNAME });
    }
  });

  it('跨用户：奖励只记给票据持有人；他人的票据不能复用同一 idempotencyKey', async () => {
    const secret = await freshSecret();
    const owner = await loginTelegram(ctx, { id: 960004, username: 'dave_tp' });
    const other = await loginTelegram(ctx, { id: 960005, username: 'erin_tp' });
    const body = roundBody(await ticketFor(owner), 'owner');
    const ok = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: body,
      headers: signCallback(secret, body),
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(await rewardRows(owner.userId)).toHaveLength(2);
    expect(await rewardRows(other.userId)).toHaveLength(0);

    const stolen = { ...body, ticket: await ticketFor(other) };
    const res = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: stolen,
      headers: signCallback(secret, stolen),
    });
    expect(res.statusCode).toBe(409);
    expect(await rewardRows(other.userId)).toHaveLength(0);
  });

  it('签名后篡改请求体、未来时间戳均 401，且不消费票据', async () => {
    const secret = await freshSecret();
    const user = await loginTelegram(ctx, { id: 960006, username: 'frank_tp' });
    const body = roundBody(await ticketFor(user), 'tamper');
    const tampered = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: { ...body, gameRoundExternalId: 'tampered-round' },
      headers: signCallback(secret, body),
    });
    expect(tampered.statusCode).toBe(401);
    const future = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: body,
      headers: signCallback(secret, body, { timestamp: Math.floor(Date.now() / 1000) + 600 }),
    });
    expect(future.statusCode).toBe(401);
    const ok = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: body,
      headers: signCallback(secret, body),
    });
    expect(ok.json()).toMatchObject({ duplicate: false, status: 'granted' });
  });

  it('并发的不同票据也不能突破 daily_hp_cap', async () => {
    const secret = await freshSecret();
    const user = await loginTelegram(ctx, { id: 960007, username: 'grace_tp' });
    const bodies: ThirdPartyCallbackFields[] = [];
    for (let i = 0; i < 4; i++) bodies.push(roundBody(await ticketFor(user), `burst${i}`));
    const results = await Promise.all(
      bodies.map((body) =>
        call('POST', '/api/third-party/apps/demo_game/callback', { payload: body, headers: signCallback(secret, body) }),
      ),
    );
    expect(results.map((r) => r.json().status).sort()).toEqual(['capped', 'capped', 'granted', 'granted']);
    const hp = (await rewardRows(user.userId)).filter((r) => r.currency === 'HP');
    expect(hp.reduce((sum, r) => sum + r.delta, 0)).toBe(2);
  });

  it('已启用应用在总开关关闭后从大厅消失，已签发票据也无法领奖', async () => {
    const secret = await freshSecret();
    const user = await loginTelegram(ctx, { id: 960008, username: 'heidi_tp' });
    const body = roundBody(await ticketFor(user), 'flagoff');
    const codes = async () =>
      (await call('GET', '/api/games', { token: user.token })).json().items.map((g: { code: string }) => g.code);
    expect(await codes()).toContain('demo_game');

    const off = await call('PATCH', `/api/admin/features/${THIRD_PARTY_FLAG}`, {
      token: superAdminToken,
      payload: { enabled: false },
    });
    expect(off.statusCode).toBe(200);
    expect(await codes()).toHaveLength(GAME_CODES.length);
    for (const res of [
      await call('POST', '/api/third-party/apps/demo_game/ticket', { token: user.token }),
      await call('GET', '/api/third-party/apps/demo_game/launch', { token: user.token }),
      await call('POST', '/api/third-party/apps/demo_game/callback', { payload: body, headers: signCallback(secret, body) }),
    ]) {
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe('FEATURE_DISABLED');
    }
    expect(await rewardRows(user.userId)).toHaveLength(0);
  });

  it('修改已批准应用的 originUrl：清除批准、自动停用、写审计，重新批准后才能启用', async () => {
    // 上一用例关闭了总开关，这里重新打开
    const on = await call('PATCH', `/api/admin/features/${THIRD_PARTY_FLAG}`, { token: superAdminToken, payload: { enabled: true } });
    expect(on.statusCode).toBe(200);
    const secret = await freshSecret();
    const user = await loginTelegram(ctx, { id: 960009, username: 'ivan_tp' });
    const patch = (payload: Record<string, unknown>) =>
      call('PATCH', '/api/admin/third-party-apps/demo_game', { token: superAdminToken, payload });
    const revocations = async () =>
      (await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.third_party.approval_revoked'))).filter(
        (l) => l.targetId === 'demo_game',
      );

    // 域名未变（仅尾部斜杠）不撤销批准
    const same = await patch({ originUrl: `${ALLOWED_ORIGIN}/` });
    expect(same.json().app).toMatchObject({ enabled: true, approvedAt: expect.any(String) });
    expect(same.json()).not.toHaveProperty('secret');
    // 非白名单域名被拒，批准与启用状态不变
    expect((await patch({ originUrl: 'https://not-allowlisted.example.net' })).statusCode).toBe(400);
    // 改域名同时要求启用：整个请求拒绝
    const both = await patch({ originUrl: SECOND_ALLOWED_ORIGIN, enabled: true });
    expect(both.statusCode).toBe(403);
    expect(both.json().code).toBe('THIRD_PARTY_NOT_ALLOWED');
    const [untouched] = await ctx.bundle.db.select().from(thirdPartyApps).where(eq(thirdPartyApps.code, 'demo_game'));
    expect(untouched).toMatchObject({ originUrl: ALLOWED_ORIGIN, enabled: true });
    expect(await revocations()).toHaveLength(0);

    const body = roundBody(await ticketFor(user), 'moved');
    const moved = await patch({ originUrl: SECOND_ALLOWED_ORIGIN });
    expect(moved.statusCode, moved.body).toBe(200);
    expect(moved.json().app).toMatchObject({
      originUrl: SECOND_ALLOWED_ORIGIN,
      enabled: false,
      approvedBy: null,
      approvedAt: null,
    });
    // 密钥同时轮换：明文只在本次响应返回，库内只存新哈希，审计不含明文
    const newSecret = moved.json().secret as string;
    expect(newSecret).toMatch(/^[a-f0-9]{64}$/);
    expect(newSecret).not.toBe(secret);
    expect(moved.headers['cache-control']).toBe('no-store');
    const [movedRow] = await ctx.bundle.db.select().from(thirdPartyApps).where(eq(thirdPartyApps.code, 'demo_game'));
    expect(movedRow!.secretHash).toBe(sha256Hex(newSecret));
    const audit = JSON.stringify(await ctx.bundle.db.select().from(auditLogs));
    expect(audit).not.toContain(newSecret);
    expect(audit).not.toContain(movedRow!.secretHash);
    const logs = await revocations();
    expect(logs).toHaveLength(1);
    expect(logs[0]!.meta).toMatchObject({
      reason: 'ORIGIN_CHANGED',
      previousOriginUrl: ALLOWED_ORIGIN,
      originUrl: SECOND_ALLOWED_ORIGIN,
      wasEnabled: true,
    });

    // 旧批准失效：不能直接启用，已签发票据不能领奖，也不再签发新票据
    expect((await patch({ enabled: true })).statusCode).toBe(403);
    const callback = await call('POST', '/api/third-party/apps/demo_game/callback', {
      payload: body,
      headers: signCallback(secret, body),
    });
    expect(callback.statusCode).toBe(401);
    expect((await call('POST', '/api/third-party/apps/demo_game/ticket', { token: user.token })).statusCode).toBe(403);
    expect(await rewardRows(user.userId)).toHaveLength(0);

    const approved = await call('POST', '/api/admin/third-party-apps/demo_game/approve', {
      token: superAdminToken,
      payload: {},
    });
    expect(approved.statusCode).toBe(200);
    expect((await patch({ enabled: true })).json().app).toMatchObject({ enabled: true, originUrl: SECOND_ALLOWED_ORIGIN });

    // 重新启用后旧密钥仍无效，新密钥可用
    const fresh = roundBody(await ticketFor(user), 'rekeyed');
    const report = (key: string) =>
      call('POST', '/api/third-party/apps/demo_game/callback', { payload: fresh, headers: signCallback(key, fresh) });
    expect((await report(secret)).statusCode).toBe(401);
    expect((await report(newSecret)).json()).toMatchObject({ accepted: true, status: 'granted' });
  });

  const report = (code: string, body: ThirdPartyCallbackFields, headers: Record<string, string>) =>
    call('POST', `/api/third-party/apps/${code}/callback`, { payload: body, headers });
  const roundsFor = (userId: string) =>
    ctx.bundle.db.select().from(thirdPartyRounds).where(eq(thirdPartyRounds.userId, userId));
  const ticketRowFor = async (ticket: string) =>
    (await ctx.bundle.db.select().from(thirdPartyTickets).where(eq(thirdPartyTickets.nonce, sha256Hex(ticket))))[0]!;

  it('S1：封禁前签发的票据在有效期内回调 → 403 USER_BANNED，零账本、零记录、票据不消费', async () => {
    const secret = await freshSecret();
    const user = await loginTelegram(ctx, { id: 960012, username: 'niaj_tp' });
    const ticket = await ticketFor(user);
    const body = roundBody(ticket, 'banned');
    const banned = await call('PATCH', `/api/admin/users/${user.userId}/status`, {
      token: superAdminToken,
      payload: { status: 'banned', reason: 'S1 regression' },
    });
    expect(banned.statusCode, banned.body).toBe(200);
    expect((await ticketRowFor(ticket)).expiresAt.getTime()).toBeGreaterThan(Date.now());

    const res = await report('demo_game', body, signCallback(secret, body));
    expect(res.statusCode, res.body).toBe(403);
    expect(res.json().code).toBe('USER_BANNED');
    expect(await rewardRows(user.userId)).toHaveLength(0);
    expect(await roundsFor(user.userId)).toHaveLength(0);
    expect((await ticketRowFor(ticket)).usedAt).toBeNull();
  });

  it('S2：未认证请求对不存在 / 停用 / 未批准 / 可用的应用得到同样的响应；认证后才返回状态类错误', async () => {
    const secret = await freshSecret();
    const create = async (code: string) =>
      (
        await call('POST', '/api/admin/third-party-apps', {
          token: superAdminToken,
          payload: { code, name: code, originUrl: ALLOWED_ORIGIN },
        })
      ).json().secret as string;
    const unapproved = await create('probe_unapproved');
    const disabled = await create('probe_disabled');
    await call('POST', '/api/admin/third-party-apps/probe_disabled/approve', { token: superAdminToken, payload: {} });

    const body = roundBody('x'.repeat(43), 'probe');
    const codes = ['no_such_app', 'probe_unapproved', 'probe_disabled', 'demo_game'];
    for (const headers of [{}, signCallback('c'.repeat(64), body)]) {
      for (const code of codes) {
        const res = await report(code, body, headers);
        expect(res.statusCode, code).toBe(401);
        expect(res.json()).toMatchObject({ code: 'THIRD_PARTY_SIGNATURE_INVALID', message: 'Invalid third-party signature' });
      }
    }
    // 持有正确密钥但签名错误，同样不泄露状态
    for (const [code, key] of [['probe_unapproved', unapproved], ['probe_disabled', disabled]] as const) {
      const badSig = await report(code, body, signCallback(key, body, { signatureOverride: 'a'.repeat(64) }));
      expect(badSig.statusCode, code).toBe(401);
      const authed = await report(code, body, signCallback(key, body));
      expect(authed.statusCode, code).toBe(403);
      expect(authed.json().code).toBe('THIRD_PARTY_NOT_ALLOWED');
    }
    expect(secret).toMatch(/^[a-f0-9]{64}$/);
  });

  it.each([
    ['idempotencyKey', 'third_party_rounds_app_idem_uq', "NEW.idempotency_key, 'rival_' || NEW.nonce", 960013],
    ['nonce', 'third_party_rounds_app_nonce_uq', "'rival_' || NEW.idempotency_key, NEW.nonce", 960014],
  ])('S3：并发写入撞 %s 唯一约束 → 409 而非 500，事务整体回滚', async (_label, constraint, keys, telegramId) => {
    const secret = await freshSecret();
    const user = await loginTelegram(ctx, { id: telegramId, username: `s3_${telegramId}` });
    const ticket = await ticketFor(user);
    const body = roundBody(ticket, `race${telegramId}`);
    // PGlite 单连接无法真正交错两个事务：用触发器在服务层查重之后、插入之前写入“并发胜者”
    await ctx.bundle.db.execute(sql.raw(`
      CREATE OR REPLACE FUNCTION test_rival_round() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF pg_trigger_depth() = 1 THEN
          INSERT INTO third_party_rounds(app_code, user_id, ticket_id, game_round_external_id, idempotency_key, nonce, status)
          VALUES (NEW.app_code, NEW.user_id, NEW.ticket_id, NEW.game_round_external_id, ${keys}, 'capped');
        END IF;
        RETURN NEW;
      END;
      $$`));
    await ctx.bundle.db.execute(
      sql.raw('CREATE TRIGGER test_rival_round BEFORE INSERT ON third_party_rounds FOR EACH ROW EXECUTE FUNCTION test_rival_round()'),
    );
    try {
      const res = await report('demo_game', body, signCallback(secret, body));
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json().code).toBe('IDEMPOTENCY_CONFLICT');
      expect(res.json().message).toContain(constraint.endsWith('idem_uq') ? 'idempotency key' : 'nonce');
    } finally {
      await ctx.bundle.db.execute(sql.raw('DROP TRIGGER test_rival_round ON third_party_rounds'));
      await ctx.bundle.db.execute(sql.raw('DROP FUNCTION test_rival_round()'));
    }
    expect(await roundsFor(user.userId)).toHaveLength(0);
    expect(await rewardRows(user.userId)).toHaveLength(0);
    expect((await ticketRowFor(ticket)).usedAt).toBeNull();
  });

  it('ticket 与 launch 均按用户限流 30 次/分钟，超限 429', async () => {
    const limited = await createTestApp({
      THIRD_PARTY_ORIGIN_ALLOWLIST: ALLOWED_ORIGIN,
      RATE_LIMIT_ENABLED: 'true',
      RATE_LIMIT_MAX: '1000',
      RATE_LIMIT_WINDOW_SECONDS: '60',
    });
    try {
      const first = await loginTelegram(limited, { id: 960010, username: 'judy_tp' });
      const second = await loginTelegram(limited, { id: 960011, username: 'mallory_tp' });
      const [root] = await limited.bundle.db.select().from(admins);
      await limited.bundle.db
        .update(featureFlags)
        .set({ enabled: true, approvedBy: root!.id, approvedAt: new Date(), updatedAt: new Date() })
        .where(eq(featureFlags.key, THIRD_PARTY_FLAG));
      await limited.bundle.db.insert(thirdPartyApps).values({
        code: 'demo_game',
        name: 'Demo',
        nameKey: 'thirdParty.demo_game.name',
        originUrl: ALLOWED_ORIGIN,
        secretHash: sha256Hex('unused'),
        enabled: true,
        approvedBy: root!.id,
        approvedAt: new Date(),
      });
      // 两个用户来自同一 IP：各自独立计数，说明键是用户而非 IP
      for (const [method, action] of [
        ['POST', 'ticket'],
        ['GET', 'launch'],
      ] as const) {
        const hit = (token: string) =>
          limited.bundle.app.inject({ method, url: `/api/third-party/apps/demo_game/${action}`, headers: authHeader(token) });
        for (let i = 0; i < 30; i++) {
          const res = await hit(first.token);
          expect(res.statusCode, `${action} ${i + 1} ${res.body}`).toBe(200);
        }
        const over = await hit(first.token);
        expect(over.statusCode, action).toBe(429);
        expect(over.json().code).toBe('RATE_LIMITED');
        expect((await hit(second.token)).statusCode, action).toBe(200);
      }
    } finally {
      await limited.close();
    }
  });
});
