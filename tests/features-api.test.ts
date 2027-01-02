import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { admins, auditLogs, connectDb, featureFlags, gameModules, gameRuleVersions, migrateHandle, MIGRATIONS_DIR, notifications, pointLedger, queryRows } from '@hash-play/database';
import { NOTIFICATION_TYPES } from '@hash-play/shared-types';
import { ruleDefinition } from '@hash-play/game-engine';
import { makeFeatureFlagGuard } from '../apps/api/src/lib/feature-flags';
import { assertFeatureEnabled } from '../apps/api/src/services/features';
import { authHeader, createTestApp, loginTelegram, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME, type AuthedUser, type TestContext } from './helpers';

const newGames = [ ['hash-color', 'v04.hash_color', 'red'], ['lucky-wheel', 'v04.lucky_wheel', 's0'], ['hash-flip', 'v04.hash_flip', 'heads'] ] as const;
describe('M4 功能开关 / 新游戏 / 通知（独立内存 PGlite）', () => {
  let ctx: TestContext, user: AuthedUser, admin: string, viewer: string, operator: string;
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: object) => ctx.bundle.app.inject({ method, url, headers: token ? authHeader(token) : {}, ...(payload === undefined ? {} : { payload }) });
  beforeAll(async () => {
    ctx = await createTestApp();
    // 直接验证可复用的 preHandler 工厂，独立 app 不影响真实服务。
    user = await loginTelegram(ctx, { id: 940001 });
    admin = (await call('POST', '/api/admin/login', undefined, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD })).json().token;
    const [root] = await ctx.bundle.db.select().from(admins);
    for (const role of ['viewer', 'operator'] as const) {
      await ctx.bundle.db.insert(admins).values({ username: `m4_${role}`, role, passwordHash: root.passwordHash });
      const token = (await call('POST', '/api/admin/login', undefined, { username: `m4_${role}`, password: TEST_ADMIN_PASSWORD })).json().token;
      if (role === 'viewer') viewer = token; else operator = token;
    }
  });
  afterAll(async () => { await ctx.close(); });
  it('六个种子全部关闭，内部权益需批准；用户仅见 key/enabled；双向鉴权隔离', async () => {
    expect((await call('GET', '/api/features')).statusCode).toBe(401);
    expect((await call('GET', '/api/features', admin)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/features', user.token)).statusCode).toBe(401);
    const res = await call('GET', '/api/features', user.token);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json().items).toEqual([
      ...['achievements', 'cosmetics', 'hash_color', 'hash_flip', 'lucky_wheel', 'rewards'].map(k => ({ key: `v04.${k}`, enabled: false })),
      ...['analytics', 'campaigns', 'crm', 'feedback', 'growth_attribution', 'growth_funnel', 'growth_rewards'].map(k => ({ key: `v05.${k}`, enabled: false })),
      ...['ads', 'dsh_status', 'explore_chest', 'factory', 'games.duel', 'games.puzzle', 'games.racing', 'hash_stages', 'membership', 'risk', 'subscription', 'support', 'team_challenge', 'third_party'].map(k => ({ key: `v10.${k}`, enabled: false })),
      ...['collection', 'featured', 'leaderboard', 'notify_prefs', 'seasons', 'streak'].map(k => ({ key: `v11.${k}`, enabled: false })),
    ]);
    for (const token of [admin, viewer, operator]) {
      const res = await call('GET', '/api/admin/features', token);
      expect(res.statusCode).toBe(200);
      expect(res.json().items).toHaveLength(33);
      expect(res.json().items.find((f: { key: string }) => f.key === 'v04.rewards')).toMatchObject({ enabled: false, requiresApproval: true, approvedAt: null, approvedBy: null });
      expect(res.json().items.find((f: { key: string }) => f.key === 'v10.third_party')).toMatchObject({ enabled: false, requiresApproval: true, approvedAt: null, approvedBy: null });
    }
  });
  it.each(newGames)('%s 默认 play 403 FEATURE_DISABLED，独立模块开关不能绕过', async (code, _flag, option) => {
    const res = await call('POST', `/api/games/${code}/play`, user.token, { option });
    expect(res.statusCode).toBe(403); expect(res.json().code).toBe('FEATURE_DISABLED');
    await call('PATCH', `/api/admin/games/${code}`, admin, { enabled: true });
    expect((await call('POST', `/api/games/${code}/play`, user.token, { option })).json().code).toBe('FEATURE_DISABLED');
    await call('PATCH', `/api/admin/games/${code}`, admin, { enabled: false });
  });
  it('不存在/关闭/无批准的守卫均拒绝；可用作路由 preHandler', async () => {
    await expect(assertFeatureEnabled(ctx.bundle.db, 'missing')).rejects.toMatchObject({ statusCode: 403, code: 'FEATURE_DISABLED' });
    const guard = makeFeatureFlagGuard(ctx.bundle.db)('v04.achievements');
    await expect((guard as () => Promise<void>)()).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
    // 模拟旧脚本产生不一致配置，守卫仍禁止使用，用户视图也视为关闭。
    await ctx.bundle.db.update(featureFlags).set({ enabled: true }).where(eq(featureFlags.key, 'v04.rewards'));
    await expect(assertFeatureEnabled(ctx.bundle.db, 'v04.rewards')).rejects.toMatchObject({ code: 'FEATURE_APPROVAL_REQUIRED' });
    expect((await call('GET', '/api/features', user.token)).json().items.find((f: { key: string }) => f.key === 'v04.rewards').enabled).toBe(false);
    await ctx.bundle.db.update(featureFlags).set({ enabled: false }).where(eq(featureFlags.key, 'v04.rewards'));
  });
  it('未批准开启返回 403 且审计持久化；批准不自动开启，之后可开关', async () => {
    const denied = await call('PATCH', '/api/admin/features/v04.rewards', admin, { enabled: true });
    expect(denied.statusCode).toBe(403); expect(denied.json().code).toBe('FEATURE_APPROVAL_REQUIRED');
    const logs = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.feature.write_denied'));
    expect(logs.some(l => l.meta?.reason === 'FEATURE_APPROVAL_REQUIRED' && l.targetId === 'v04.rewards')).toBe(true);
    const approval = await call('POST', '/api/admin/features/v04.rewards/approve', admin, {});
    expect(approval.statusCode).toBe(200);
    expect(approval.json().feature).toMatchObject({ enabled: false, approvedAt: expect.any(String), approvedBy: expect.any(String) });
    expect((await call('PATCH', '/api/admin/features/v04.rewards', admin, { enabled: true })).json().feature.enabled).toBe(true);
    expect((await call('PATCH', '/api/admin/features/v04.rewards', admin, { enabled: false })).json().feature.enabled).toBe(false);
    const updates = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.feature.updated'));
    expect(updates[0].meta).toMatchObject({ before: { enabled: false }, after: { enabled: true } });
    expect(await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.feature.approved'))).toHaveLength(1);
  });
  it('operator/viewer 写与批准均 403 并审计，用户无法写；严格校验与未知 flag 404', async () => {
    for (const [token, role] of [[operator, 'operator'], [viewer, 'viewer']]) {
      for (const method of ['PATCH', 'POST'] as const) {
        const res = await call(method, `/api/admin/features/v04.achievements${method === 'POST' ? '/approve' : ''}`, token, method === 'PATCH' ? { enabled: true } : {});
        expect(res.statusCode).toBe(403); expect(res.json().code).toBe('ADMIN_FORBIDDEN');
      }
      const logs = await ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, 'admin.feature.write_denied'));
      expect(logs.filter(l => l.meta?.role === role)).toHaveLength(2);
    }
    expect((await call('PATCH', '/api/admin/features/v04.achievements', user.token, { enabled: true })).statusCode).toBe(401);
    for (const payload of [{ enabled: 'true' }, { enabled: true, approvedBy: 'fake' }, {}]) expect((await call('PATCH', '/api/admin/features/v04.achievements', admin, payload)).statusCode).toBe(400);
    expect((await call('POST', '/api/admin/features/v04.rewards/approve', admin, { approvedBy: 'fake' })).statusCode).toBe(400);
    for (const method of ['PATCH', 'POST'] as const) {
      const res = await call(method, `/api/admin/features/missing${method === 'POST' ? '/approve' : ''}`, admin, method === 'PATCH' ? { enabled: false } : {});
      expect(res.statusCode).toBe(404); expect(res.json().code).toBe('FEATURE_FLAG_NOT_FOUND');
    }
  });
  it.each(newGames)('%s 双开关、承诺揭示、独立复算、验证及关闭后拦截重试', async (code, flag, option) => {
    expect((await call('PATCH', `/api/admin/features/${flag}`, admin, { enabled: true })).statusCode).toBe(200);
    expect((await call('POST', `/api/games/${code}/play`, user.token, { option })).json().code).toBe('GAME_DISABLED');
    await call('PATCH', `/api/admin/games/${code}`, admin, { enabled: true });
    const pending = (await call('GET', '/api/games/commitment', user.token)).json();
    const body = { option, clientSeed: 'm4:客户端', commitmentHash: pending.serverSeedHash, idempotencyKey: `m4:${code}` };
    const res = await call('POST', `/api/games/${code}/play`, user.token, body);
    expect(res.statusCode, res.body).toBe(200);
    const { round } = res.json();
    expect(round.rulesVersion).toBe(1); expect(round.nonce).toBe(0);
    expect(createHash('sha256').update(round.serverSeed).digest('hex')).toBe(pending.serverSeedHash);
    const roll = parseInt(createHmac('sha256', round.serverSeed).update(`${round.clientSeed}:${round.nonce}`).digest('hex').slice(0, 8), 16) % 10000;
    const outcome = code === 'hash-color' ? ['red', 'blue', 'green', 'yellow'][roll % 4] : code === 'lucky-wheel' ? `s${roll % 8}` : roll < 5000 ? 'heads' : 'tails';
    expect(round).toMatchObject({ roll, outcome, hit: option === outcome });
    expect((await call('GET', `/api/games/rounds/${round.id}/verify`, user.token)).json().valid).toBe(true);
    expect((await call('POST', `/api/games/${code}/play`, user.token, body)).json().round.id).toBe(round.id);
    await call('PATCH', `/api/admin/features/${flag}`, admin, { enabled: false });
    expect((await call('POST', `/api/games/${code}/play`, user.token, body)).json().code).toBe('FEATURE_DISABLED');
  });
  it('旧新游戏共享每日五次固定积分；第六轮可玩但不增发', async () => {
    // 上述三轮已计入真实账本，再玩四轮旧游戏，共七轮仅前五轮发放。
    for (let i = 0; i < 4; i++) expect((await call('POST', '/api/games/parity/play', user.token, { option: 'even', idempotencyKey: `old:${i}` })).statusCode).toBe(200);
    const rows = await ctx.bundle.db.select().from(pointLedger).where(eq(pointLedger.userId, user.userId));
    expect(rows.filter(r => r.reason === 'game_complete' && r.currency === 'HP').map(r => r.delta)).toEqual([1, 1, 1, 1, 1]);
    expect(rows.filter(r => r.reason === 'game_complete' && r.currency === 'XP').map(r => r.delta)).toEqual([2, 2, 2, 2, 2]);
  });
  it('八种通知真实落库、列表原样透传、已读兼容且隔离用户', async () => {
    for (const type of NOTIFICATION_TYPES) await ctx.bundle.db.insert(notifications).values({ userId: user.userId, type, data: { marker: type } });
    const list = await call('GET', '/api/notifications', user.token);
    expect(list.statusCode).toBe(200);
    expect(list.json().items.map((n: { type: string }) => n.type).sort()).toEqual([...NOTIFICATION_TYPES].sort());
    for (const item of list.json().items) expect(item.data.marker).toBe(item.type);
    const other = await loginTelegram(ctx, { id: 940002 });
    expect((await call('GET', '/api/notifications', other.token)).json().items).toEqual([]);
    const read = await call('POST', '/api/notifications/read', user.token, {});
    expect(read.statusCode, read.body).toBe(200); expect(read.json().updated).toBe(8);
    await expect(ctx.bundle.db.insert(notifications).values({ userId: user.userId, type: 'unknown', data: {} })).rejects.toThrow();
  });
});

describe('M4 迁移原 SQL 重复执行', () => {
  it('0003/0004 幂等，保留配置与批准、规则种子与引擎一致', async () => {
    const handle = await connectDb();
    try {
      const first = await migrateHandle(handle);
      expect(first.applied).toHaveLength(28);
      await handle.db.update(featureFlags).set({ enabled: true, approvedBy: 'test-approval', approvedAt: new Date() }).where(eq(featureFlags.key, 'v04.rewards'));
      await handle.db.update(gameModules).set({ enabled: true }).where(eq(gameModules.code, 'hash-color'));
      for (let i = 0; i < 2; i++) for (const file of ['0003_feature_flags.sql', '0004_v04_games.sql', '0005_v05_growth.sql', '0006_v05_growth_events.sql', '0007_v05_growth_rewards.sql', '0008_v05_growth_funnel.sql', '0009_v04_achievements.sql', '0010_v04_cosmetics.sql', '0011_v04_rewards.sql', '0012_v05_crm_ops.sql', '0013_v10_social_factory.sql', '0014_v10_duel.sql', '0015_v10_team_stages_chest.sql', '0016_v10_support_tickets.sql', '0017_v10_risk_audit.sql', '0018_v10_dsh_status.sql', '0019_perf_indexes.sql', '0020_v10_game_factory.sql', '0021_v11_retention.sql', '0022_v11_factory_template.sql', '0023_v10_third_party.sql', '0024_v10_membership.sql', '0025_v10_member_cosmetics.sql', '0026_v10_ads.sql', '0027_user_language_manual.sql']) {
        const sqlText = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
        await (handle.raw as { exec(sql: string): Promise<unknown> }).exec(sqlText);
      }
      expect((await migrateHandle(handle)).applied).toEqual([]);
      expect(await handle.db.select().from(featureFlags)).toHaveLength(33);
      const [flag] = await handle.db.select().from(featureFlags).where(eq(featureFlags.key, 'v04.rewards'));
      expect(flag).toMatchObject({ enabled: true, approvedBy: 'test-approval', approvedAt: expect.any(Date) });
      expect((await handle.db.select().from(gameModules).where(eq(gameModules.code, 'hash-color')))[0].enabled).toBe(true);
      for (const [code] of newGames) {
        const [rule] = await handle.db.select().from(gameRuleVersions).where(eq(gameRuleVersions.gameCode, code));
        expect(rule.version).toBe(1); expect(rule.rulesJson).toEqual(ruleDefinition(code));
      }
      expect((await queryRows(handle.db, sql`SELECT count(*)::int AS n FROM game_rule_versions`))[0].n).toBe(7);
    } finally { await handle.close(); }
  });
});
