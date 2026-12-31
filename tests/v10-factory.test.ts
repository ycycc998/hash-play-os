import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admins,
  auditLogs,
  featureFlags,
  gameFactoryDrafts,
  gameModules,
  gameRuleVersions,
} from '@hash-play/database';
import {
  TEST_ADMIN_PASSWORD,
  TEST_ADMIN_USERNAME,
  assertErrorShape,
  authHeader,
  createTestApp,
  loginTelegram,
  type AuthedUser,
  type TestContext,
} from './helpers';

describe('V1.0 M4-B16 游戏工厂配置器（v10.factory）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let operatorId: string;
  let adminId: string;
  let player: AuthedUser;

  const call = (
    method: 'GET' | 'POST' | 'PATCH',
    url: string,
    token?: string,
    payload?: unknown,
  ) =>
    ctx.bundle.app.inject({
      method,
      url,
      headers: token ? authHeader(token) : {},
      ...(payload === undefined ? {} : { payload: payload as object }),
    });

  async function setFlag(enabled: boolean): Promise<void> {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v10.factory'));
  }

  async function auditActions(action: string) {
    return ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, action));
  }

  async function createDraft(
    token: string,
    body: Record<string, unknown>,
  ) {
    return call('POST', '/api/admin/factory/drafts', token, body);
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    const login = await call('POST', '/api/admin/login', undefined, {
      username: TEST_ADMIN_USERNAME,
      password: TEST_ADMIN_PASSWORD,
    });
    expect(login.statusCode).toBe(200);
    adminToken = login.json().token;
    const [root] = await ctx.bundle.db.select().from(admins).where(eq(admins.username, TEST_ADMIN_USERNAME));
    adminId = root!.id;
    for (const role of ['operator', 'viewer'] as const) {
      const username = `factory_${role}`;
      await ctx.bundle.db
        .insert(admins)
        .values({ username, role, passwordHash: root!.passwordHash })
        .onConflictDoNothing();
      const res = await ctx.bundle.app.inject({
        method: 'POST',
        url: '/api/admin/login',
        payload: { username, password: TEST_ADMIN_PASSWORD },
      });
      expect(res.statusCode).toBe(200);
      if (role === 'operator') {
        operatorToken = res.json().token;
        const [row] = await ctx.bundle.db.select().from(admins).where(eq(admins.username, username));
        operatorId = row!.id;
      } else {
        viewerToken = res.json().token;
      }
    }
    player = await loginTelegram(ctx, { id: 640001, username: 'factoryplayer', first_name: 'Factory' });
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('flag 默认关闭：全部工厂接口 403 FEATURE_DISABLED；未登录/用户 token 401', async () => {
    await setFlag(false);
    const fakeId = '00000000-0000-4000-8000-000000000000';
    for (const [method, url, payload] of [
      ['GET', '/api/admin/factory/drafts', undefined],
      ['POST', '/api/admin/factory/drafts', { gameCode: 'fab_x', templateType: 'coin_flip', params: { options: ['a', 'b'] } }],
      ['POST', `/api/admin/factory/drafts/${fakeId}/validate`, {}],
      ['POST', `/api/admin/factory/drafts/${fakeId}/publish`, {}],
    ] as const) {
      const res = await call(method, url, adminToken, payload as object | undefined);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(res.json(), 'FEATURE_DISABLED');
      expect((await call(method, url, undefined, payload as object | undefined)).statusCode).toBe(401);
      expect((await call(method, url, player.token, payload as object | undefined)).statusCode).toBe(401);
    }
  });

  it('非法配置被拒 400 FACTORY_CONFIG_INVALID：脚本/原型污染/非等分/多余字段/坏编码', async () => {
    await setFlag(true);
    const badBodies: Array<[string, unknown]> = [
      ['script 多余字段', { gameCode: 'fab_bad', templateType: 'coin_flip', params: { options: ['a', 'b'], script: 'alert(1)' } }],
      ['脚本字符串', { gameCode: 'fab_bad', templateType: 'coin_flip', params: { options: ['a', '<script>alert(1)</script>'] } }],
      ['javascript 协议', { gameCode: 'fab_bad', templateType: 'coin_flip', params: { options: ['a', 'javascript:alert(1)'] } }],
      ['原型污染键', { gameCode: 'fab_bad', templateType: 'coin_flip', params: JSON.parse('{"options":["a","b"],"__proto__":{"polluted":true}}') }],
      ['constructor 键', { gameCode: 'fab_bad', templateType: 'coin_flip', params: { options: ['a', 'b'], constructor: 'x' } }],
      ['模数 options 不等长', { gameCode: 'fab_bad', templateType: 'mod_bucket', params: { modulus: 4, options: ['a', 'b', 'c'] } }],
      ['模数重复 option', { gameCode: 'fab_bad', templateType: 'mod_bucket', params: { modulus: 2, options: ['a', 'a'] } }],
      ['模数越界', { gameCode: 'fab_bad', templateType: 'mod_bucket', params: { modulus: 99, options: ['a', 'b'] } }],
      ['区间分割非递增', { gameCode: 'fab_bad', templateType: 'range_split', params: { boundaries: [5000, 3000], options: ['a', 'b', 'c'] } }],
      ['区间 options 数量错', { gameCode: 'fab_bad', templateType: 'range_split', params: { boundaries: [5000], options: ['a', 'b', 'c'] } }],
      ['区间边界越界', { gameCode: 'fab_bad', templateType: 'range_split', params: { boundaries: [0], options: ['a', 'b'] } }],
      ['扇区过少', { gameCode: 'fab_bad', templateType: 'wheel_sector', params: { sectors: ['only'] } }],
      ['扇区重复', { gameCode: 'fab_bad', templateType: 'wheel_sector', params: { sectors: ['a', 'a'] } }],
      ['翻牌数量错', { gameCode: 'fab_bad', templateType: 'coin_flip', params: { options: ['a'] } }],
      ['翻牌重复', { gameCode: 'fab_bad', templateType: 'coin_flip', params: { options: ['a', 'a'] } }],
      ['未知模板', { gameCode: 'fab_bad', templateType: 'custom_script', params: {} }],
      ['坏 gameCode', { gameCode: 'Bad-Code!', templateType: 'coin_flip', params: { options: ['a', 'b'] } }],
      ['顶层多余字段', { gameCode: 'fab_bad', templateType: 'coin_flip', params: { options: ['a', 'b'] }, script: 'alert(1)' }],
      ['params 非对象', { gameCode: 'fab_bad', templateType: 'coin_flip', params: ['a', 'b'] }],
      ['nameKey 非法字符', { gameCode: 'fab_bad', templateType: 'coin_flip', params: { options: ['a', 'b'], nameKey: '<b>bad</b>' } }],
    ];
    for (const [label, body] of badBodies) {
      const res = await createDraft(operatorToken, body as Record<string, unknown>);
      expect(res.statusCode, label).toBe(400);
      // Fastify 的 secure-json-parse 会在路由前以 400 BAD_REQUEST 拒绝含 __proto__ 的 JSON；仍在 400 拒绝
      if (label === '原型污染键') {
        expect(['FACTORY_CONFIG_INVALID', 'BAD_REQUEST']).toContain(res.json().code);
      } else {
        assertErrorShape(res.json(), 'FACTORY_CONFIG_INVALID');
      }
    }
    // 原型污染未生效
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect((await ctx.bundle.db.select().from(gameFactoryDrafts)).length).toBe(0);
  });

  it('operator 创建/校验 4 种白名单模板；viewer 只读并拒绝写审计', async () => {
    const validBodies: Array<Record<string, unknown>> = [
      {
        gameCode: 'factory_bucket',
        templateType: 'mod_bucket',
        params: { modulus: 4, options: ['r0', 'r1', 'r2', 'r3'], nameKey: 'games.factory_bucket.name', sortOrder: 50, version: 1 },
      },
      {
        gameCode: 'factory_range',
        templateType: 'range_split',
        params: { boundaries: [3000, 7000], options: ['small', 'mid', 'big'] },
      },
      {
        gameCode: 'factory_wheel',
        templateType: 'wheel_sector',
        params: { sectors: ['s0', 's1', 's2', 's3', 's4'] },
      },
      {
        gameCode: 'factory_flip',
        templateType: 'coin_flip',
        params: { options: ['heads', 'tails'] },
      },
    ];
    const createdIds: string[] = [];
    for (const body of validBodies) {
      const res = await createDraft(operatorToken, body);
      expect(res.statusCode, JSON.stringify(body)).toBe(201);
      expect(res.json().draft).toMatchObject({
        gameCode: body.gameCode,
        templateType: body.templateType,
        status: 'draft',
        createdBy: operatorId,
        approvedBy: null,
      });
      createdIds.push(res.json().draft.id);
      const validated = await call(
        'POST',
        `/api/admin/factory/drafts/${res.json().draft.id}/validate`,
        operatorToken,
        {},
      );
      expect(validated.statusCode, validated.body).toBe(200);
      expect(validated.json().draft.status).toBe('validated');
    }
    const drafts = await call('GET', '/api/admin/factory/drafts', viewerToken);
    expect(drafts.statusCode).toBe(200);
    expect(drafts.json().items.length).toBeGreaterThanOrEqual(4);
    expect(drafts.json().items.some((d: { id: string }) => d.id === createdIds[0])).toBe(true);

    // viewer 写拒绝并持久审计
    const deniedCreate = await createDraft(viewerToken, validBodies[0]!);
    expect(deniedCreate.statusCode).toBe(403);
    assertErrorShape(deniedCreate.json(), 'ADMIN_FORBIDDEN');
    const deniedValidate = await call(
      'POST',
      `/api/admin/factory/drafts/${createdIds[0]}/validate`,
      viewerToken,
      {},
    );
    expect(deniedValidate.statusCode).toBe(403);
    const deniedPublish = await call(
      'POST',
      `/api/admin/factory/drafts/${createdIds[0]}/publish`,
      viewerToken,
      {},
    );
    expect(deniedPublish.statusCode).toBe(403);
    const deniedAudits = await auditActions('admin.factory.write_denied');
    expect(deniedAudits.length).toBeGreaterThanOrEqual(3);
  });

  it('发布仅 super_admin：operator 被拒审计；发布生成不可变规则快照且不破坏历史局复算', async () => {
    // 历史局：先玩一局 parity（发布操作不应影响既有轮次复算）
    await call('GET', '/api/games/commitment', player.token);
    const played = await call('POST', '/api/games/parity/play', player.token, { option: 'even' });
    expect(played.statusCode, played.body).toBe(200);
    const roundId = played.json().round.id as string;
    expect((await call('GET', `/api/games/rounds/${roundId}/verify`, player.token)).json().valid).toBe(true);

    const created = await createDraft(adminToken, {
      gameCode: 'factory_publish',
      templateType: 'mod_bucket',
      params: {
        modulus: 3,
        options: ['low', 'mid', 'high'],
        nameKey: 'games.factory_publish.name',
        summaryKey: 'games.factory_publish.rules',
        sortOrder: 77,
        version: 2,
      },
    });
    expect(created.statusCode).toBe(201);
    const draftId = created.json().draft.id as string;

    // 未校验不可发布
    const early = await call('POST', `/api/admin/factory/drafts/${draftId}/publish`, adminToken, {});
    expect(early.statusCode).toBe(400);
    assertErrorShape(early.json(), 'FACTORY_CONFIG_INVALID');
    expect(await auditActions('admin.factory.published')).toHaveLength(0);

    expect(
      (await call('POST', `/api/admin/factory/drafts/${draftId}/validate`, operatorToken, {})).statusCode,
    ).toBe(200);

    // operator 发布被拒并写拒绝审计
    const opDenied = await call('POST', `/api/admin/factory/drafts/${draftId}/publish`, operatorToken, {});
    expect(opDenied.statusCode).toBe(403);
    assertErrorShape(opDenied.json(), 'ADMIN_FORBIDDEN');
    const deniedAudits = await auditActions('admin.factory.write_denied');
    expect(
      deniedAudits.some(
        (a) => a.targetId === draftId && (a.meta as { action?: string } | null)?.action === 'publish',
      ),
    ).toBe(true);

    const published = await call('POST', `/api/admin/factory/drafts/${draftId}/publish`, adminToken, {});
    expect(published.statusCode, published.body).toBe(200);
    expect(published.json().draft).toMatchObject({
      id: draftId,
      status: 'published',
      approvedBy: adminId,
    });
    expect(published.json().module).toEqual({
      code: 'factory_publish',
      name: 'games.factory_publish.name',
      enabled: false,
      rulesVersion: 2,
      sortOrder: 77,
    });

    const [moduleRow] = await ctx.bundle.db
      .select()
      .from(gameModules)
      .where(eq(gameModules.code, 'factory_publish'));
    expect(moduleRow).toMatchObject({ enabled: false, rulesVersion: 2, sortOrder: 77 });
    const [ruleRow] = await ctx.bundle.db
      .select()
      .from(gameRuleVersions)
      .where(eq(gameRuleVersions.gameCode, 'factory_publish'));
    expect(ruleRow!.version).toBe(2);
    expect(ruleRow!.rulesJson).toMatchObject({
      derivation: 'hmac-sha256-first8-mod10000-v1',
      templateType: 'mod_bucket',
      options: ['low', 'mid', 'high'],
      summaryKey: 'games.factory_publish.rules',
      nameKey: 'games.factory_publish.name',
      templateParams: { modulus: 3, options: ['low', 'mid', 'high'] },
    });

    const publishedAudits = await auditActions('admin.factory.published');
    expect(publishedAudits).toHaveLength(1);
    expect(publishedAudits[0]!.targetId).toBe(draftId);
    expect(publishedAudits[0]!.meta).toMatchObject({
      gameCode: 'factory_publish',
      templateType: 'mod_bucket',
      version: 2,
      options: ['low', 'mid', 'high'],
      enabled: false,
    });

    // 规则快照不可变（触发器 game_history_immutable）
    await expect(
      ctx.bundle.db
        .update(gameRuleVersions)
        .set({ rulesJson: { tampered: true } })
        .where(eq(gameRuleVersions.gameCode, 'factory_publish')),
    ).rejects.toThrow();
    await expect(
      ctx.bundle.db.delete(gameRuleVersions).where(eq(gameRuleVersions.gameCode, 'factory_publish')),
    ).rejects.toThrow();

    // 历史局复算仍有效；新模块默认停用，不影响现有 /api/games 前三款可玩
    expect((await call('GET', `/api/games/rounds/${roundId}/verify`, player.token)).json().valid).toBe(true);
    expect((await call('GET', '/api/games', player.token)).statusCode).toBe(200);

    // 同 gameCode 再次发布：409 FACTORY_MODULE_EXISTS
    const dup = await createDraft(adminToken, {
      gameCode: 'factory_publish',
      templateType: 'coin_flip',
      params: { options: ['heads', 'tails'] },
    });
    const dupId = dup.json().draft.id as string;
    expect((await call('POST', `/api/admin/factory/drafts/${dupId}/validate`, adminToken, {})).statusCode).toBe(200);
    const conflict = await call('POST', `/api/admin/factory/drafts/${dupId}/publish`, adminToken, {});
    expect(conflict.statusCode).toBe(409);
    assertErrorShape(conflict.json(), 'FACTORY_MODULE_EXISTS');

    // 已发布草稿不允许再次校验/发布
    const revalidate = await call('POST', `/api/admin/factory/drafts/${draftId}/validate`, adminToken, {});
    expect(revalidate.statusCode).toBe(409);
    assertErrorShape(revalidate.json(), 'FACTORY_CONFIG_INVALID');
  });

  it('校验/发布边界：篡改库内草稿参数 400；未知草稿 404；非法 uuid 400', async () => {
    const created = await createDraft(operatorToken, {
      gameCode: 'factory_tamper',
      templateType: 'coin_flip',
      params: { options: ['a', 'b'] },
    });
    const draftId = created.json().draft.id as string;
    await ctx.bundle.db
      .update(gameFactoryDrafts)
      .set({ paramsJson: { options: ['a', 'a'] } })
      .where(eq(gameFactoryDrafts.id, draftId));
    const badValidate = await call('POST', `/api/admin/factory/drafts/${draftId}/validate`, operatorToken, {});
    expect(badValidate.statusCode).toBe(400);
    assertErrorShape(badValidate.json(), 'FACTORY_CONFIG_INVALID');
    const [still] = await ctx.bundle.db
      .select()
      .from(gameFactoryDrafts)
      .where(eq(gameFactoryDrafts.id, draftId));
    expect(still!.status).toBe('draft');

    expect((await call('POST', '/api/admin/factory/drafts/not-a-uuid/validate', operatorToken, {})).statusCode).toBe(400);
    const missing = await call(
      'POST',
      '/api/admin/factory/drafts/00000000-0000-4000-8000-000000000000/validate',
      operatorToken,
      {},
    );
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'NOT_FOUND');
    const missingPub = await call(
      'POST',
      '/api/admin/factory/drafts/00000000-0000-4000-8000-000000000000/publish',
      adminToken,
      {},
    );
    expect(missingPub.statusCode).toBe(404);
  });
});
