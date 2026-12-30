import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admins,
  auditLogs,
  featureFlags,
  inviteEvents,
  puzzleDefinitions,
  riskAlerts,
  riskRules,
  userPuzzleAttempts,
  users,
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

describe('V1.0 M4-B18 风控审计（v10.risk）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let operatorId: string;
  let viewerId: string;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let carol: AuthedUser;
  let dave: AuthedUser;
  let nextTelegramId = 600000;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `rk${id}`, first_name: `Rk${id}` };
  };

  const call = (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    token?: string,
    payload?: object,
  ) =>
    ctx.bundle.app.inject({
      method,
      url,
      headers: token ? authHeader(token) : {},
      ...(payload === undefined ? {} : { payload }),
    });

  async function setFlag(enabled: boolean): Promise<void> {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v10.risk'));
  }

  async function auditActions(action: string) {
    return ctx.bundle.db.select().from(auditLogs).where(eq(auditLogs.action, action));
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    const login = await ctx.bundle.app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    adminToken = login.json().token;

    const [root] = await ctx.bundle.db.select().from(admins);
    expect(root).toBeTruthy();
    for (const role of ['operator', 'viewer'] as const) {
      const username = `rk_${role}`;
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
      const [row] = await ctx.bundle.db.select().from(admins).where(eq(admins.username, username));
      if (role === 'operator') {
        operatorToken = res.json().token;
        operatorId = row!.id;
      } else {
        viewerToken = res.json().token;
        viewerId = row!.id;
      }
    }

    alice = await loginTelegram(ctx, newUser());
    bob = await loginTelegram(ctx, newUser());
    carol = await loginTelegram(ctx, newUser());
    dave = await loginTelegram(ctx, newUser());
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('flag 默认关闭：全部风控接口 403 FEATURE_DISABLED；未登录 401', async () => {
    await setFlag(false);
    const fakeId = '00000000-0000-4000-8000-000000000000';
    for (const [method, url, payload] of [
      ['GET', '/api/admin/risk/rules', undefined],
      ['PATCH', '/api/admin/risk/rules/high_frequency_invite', { enabled: false }],
      ['GET', '/api/admin/risk/alerts', undefined],
      ['PATCH', `/api/admin/risk/alerts/${fakeId}`, { status: 'confirmed' }],
      ['POST', '/api/admin/risk/scan', {}],
    ] as const) {
      const res = await call(method, url, adminToken, payload as object | undefined);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(res.json(), 'FEATURE_DISABLED');
      expect((await call(method, url, undefined, payload as object | undefined)).statusCode).toBe(401);
      expect((await call(method, url, alice.token, payload as object | undefined)).statusCode).toBe(401);
    }
  });

  it('规则列表与超级管理员修改：4 条种子规则仅告警、写审计；operator/viewer 拒绝并审计', async () => {
    await setFlag(true);
    const rules = await call('GET', '/api/admin/risk/rules', viewerToken);
    expect(rules.statusCode).toBe(200);
    expect(rules.json().items.map((r: { code: string }) => r.code).sort()).toEqual([
      'admin_write_denied_burst',
      'high_frequency_invite',
      'invite_rejected_burst',
      'puzzle_abuse',
    ]);
    for (const rule of rules.json().items) {
      expect(rule).toMatchObject({
        severity: expect.stringMatching(/^(low|medium|high)$/),
        action: 'alert_only',
        enabled: true,
        threshold: expect.any(Object),
        updatedAt: expect.any(String),
      });
    }

    // operator 与 viewer 修改规则均 403 并写拒绝审计
    for (const [token, role] of [
      [operatorToken, 'operator'],
      [viewerToken, 'viewer'],
    ] as const) {
      const denied = await call('PATCH', '/api/admin/risk/rules/high_frequency_invite', token, {
        enabled: false,
      });
      expect(denied.statusCode).toBe(403);
      assertErrorShape(denied.json(), 'ADMIN_FORBIDDEN');
    }
    const deniedAudits = await auditActions('admin.risk.write_denied');
    expect(deniedAudits.filter((a) => a.targetType === 'risk_rule')).toHaveLength(2);

    // super_admin 启停并写审计
    const updated = await call('PATCH', '/api/admin/risk/rules/puzzle_abuse', adminToken, {
      enabled: false,
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().rule).toMatchObject({ code: 'puzzle_abuse', enabled: false });
    const ruleAudits = await auditActions('admin.risk.rule_updated');
    expect(ruleAudits.length).toBe(1);
    expect(ruleAudits[0]!.meta).toMatchObject({
      before: { enabled: true },
      after: { enabled: false },
    });
    await call('PATCH', '/api/admin/risk/rules/puzzle_abuse', adminToken, { enabled: true });

    // 校验与未知规则
    expect(
      (await call('PATCH', '/api/admin/risk/rules/high_frequency_invite', adminToken, {})).statusCode,
    ).toBe(400);
    expect(
      (
        await call('PATCH', '/api/admin/risk/rules/high_frequency_invite', adminToken, {
          enabled: 'false',
        })
      ).statusCode,
    ).toBe(400);
    const missing = await call('PATCH', '/api/admin/risk/rules/no_such_rule', adminToken, {
      enabled: false,
    });
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'RISK_RULE_NOT_FOUND');
    expect((await call('PATCH', '/api/admin/risk/rules/BAD CODE', adminToken, { enabled: false })).statusCode).toBe(400);
  });

  it('真实事实表触发告警：高频邀请 / 邀请被拒突发 / 解谜异常 / 后台越权写拒绝；重复扫描不重复插入', async () => {
    const now = new Date();
    // 1) 高频邀请：alice 作为邀请人 60 分钟内 10 次 invite_bound（阈值 10）
    await ctx.bundle.db.insert(inviteEvents).values(
      Array.from({ length: 10 }, () => ({
        type: 'invite_bound',
        inviteCode: alice.inviteCode,
        userId: bob.userId,
        inviterId: alice.userId,
        channel: 'telegram',
        createdAt: now,
      })),
    );
    // 2) 邀请被拒突发：bob 10 分钟内 5 次 bind_rejected（阈值 5）
    await ctx.bundle.db.insert(inviteEvents).values(
      Array.from({ length: 5 }, () => ({
        type: 'bind_rejected',
        inviteCode: 'ABCD2345',
        userId: bob.userId,
        inviterId: null,
        channel: 'telegram',
        meta: { reason: 'INVITE_ALREADY_BOUND' },
        createdAt: now,
      })),
    );
    // 3) 解谜异常：carol 60 分钟内 10 次失败尝试（阈值 10）
    const [puzzle] = await ctx.bundle.db
      .insert(puzzleDefinitions)
      .values({
        periodKey: '2026-12-30',
        difficulty: 'normal',
        promptKey: 'puzzles.hash_prefix.prompt',
        paramsJson: {},
        answerHash: 'a'.repeat(64),
        rewardHp: 0,
        rewardXp: 0,
        enabled: true,
      })
      .returning();
    await ctx.bundle.db.insert(userPuzzleAttempts).values(
      Array.from({ length: 10 }, (_, index) => ({
        userId: carol.userId,
        puzzleId: puzzle!.id,
        submittedAnswer: 'b'.repeat(64),
        solved: false,
        attemptNo: index + 1,
        createdAt: now,
      })),
    );
    // 4) 后台越权写拒绝：operator 10 分钟内 5 次 write_denied（阈值 5）
    await ctx.bundle.db.insert(auditLogs).values(
      Array.from({ length: 5 }, () => ({
        actorType: 'admin' as const,
        actorId: operatorId,
        actorLabel: 'rk_operator',
        action: 'admin.test.write_denied',
        targetType: 'test',
        targetId: null,
        meta: { role: 'operator' },
        createdAt: now,
      })),
    );

    // viewer 只读列表触发惰性扫描（真实告警行落库）
    const list = await call('GET', '/api/admin/risk/alerts?pageSize=100', viewerToken);
    expect(list.statusCode).toBe(200);
    expect(list.json().page).toBe(1);
    const items = list.json().items as Array<{
      id: string;
      userId: string | null;
      ruleCode: string;
      severity: string;
      evidence: Record<string, unknown>;
      status: string;
      handledBy: string | null;
      handledAt: string | null;
      createdAt: string;
    }>;
    const byRule = new Map(items.map((item) => [item.ruleCode, item]));
    expect(byRule.get('high_frequency_invite')).toMatchObject({
      userId: alice.userId,
      severity: 'high',
      status: 'open',
      handledBy: null,
      handledAt: null,
    });
    expect(byRule.get('high_frequency_invite')!.evidence).toMatchObject({
      eventType: 'invite_bound',
      count: 10,
      maxEvents: 10,
    });
    expect(byRule.get('invite_rejected_burst')).toMatchObject({
      userId: bob.userId,
      severity: 'medium',
      status: 'open',
    });
    expect(byRule.get('invite_rejected_burst')!.evidence).toMatchObject({ count: 5 });
    expect(byRule.get('puzzle_abuse')).toMatchObject({
      userId: carol.userId,
      severity: 'medium',
    });
    expect(byRule.get('puzzle_abuse')!.evidence).toMatchObject({ failedAttempts: 10 });
    expect(byRule.get('admin_write_denied_burst')).toMatchObject({
      userId: null,
      severity: 'low',
    });
    expect(byRule.get('admin_write_denied_burst')!.evidence).toMatchObject({
      adminId: operatorId,
      maxDenied: 5,
    });
    expect(
      Number(byRule.get('admin_write_denied_burst')!.evidence.denials),
    ).toBeGreaterThanOrEqual(5);
    // 响应不含 telegramId，evidence 不含 IP
    expect(JSON.stringify(list.json())).not.toContain('telegramId');
    expect(JSON.stringify(list.json())).not.toContain('"ip"');

    // 再次读取/显式扫描不重复插入（时间窗去重）
    const scan = await call('POST', '/api/admin/risk/scan', adminToken, {});
    expect(scan.statusCode).toBe(200);
    expect(scan.json()).toEqual({ scannedRules: 4, createdAlerts: 0 });
    const scanAudits = await auditActions('admin.risk.scanned');
    expect(scanAudits.length).toBe(1);
    const all = await ctx.bundle.db.select().from(riskAlerts);
    expect(all.length).toBe(4);

    // 过滤与分页
    const high = await call('GET', '/api/admin/risk/alerts?severity=high', viewerToken);
    expect(high.statusCode).toBe(200);
    expect(high.json().items.every((a: { severity: string }) => a.severity === 'high')).toBe(true);
    expect(high.json().total).toBe(1);
    const paged = await call('GET', '/api/admin/risk/alerts?page=1&pageSize=2', viewerToken);
    expect(paged.json().items.length).toBe(2);
    expect(paged.json().pageSize).toBe(2);
    expect(paged.json().total).toBe(4);
    expect((await call('GET', '/api/admin/risk/alerts?status=bogus', viewerToken)).statusCode).toBe(400);
    expect((await call('GET', '/api/admin/risk/alerts?pageSize=999', viewerToken)).statusCode).toBe(400);
  });

  it('告警处置：确认/误报留原因与审计；viewer 拒绝并审计；未知/非法入参 400/404', async () => {
    const list = await call('GET', '/api/admin/risk/alerts?status=open', adminToken);
    const target = list.json().items.find((a: { ruleCode: string }) => a.ruleCode === 'high_frequency_invite');
    expect(target).toBeTruthy();

    // viewer 写拒绝并审计
    const denied = await call('PATCH', `/api/admin/risk/alerts/${target.id}`, viewerToken, {
      status: 'confirmed',
    });
    expect(denied.statusCode).toBe(403);
    assertErrorShape(denied.json(), 'ADMIN_FORBIDDEN');
    const deniedAudits = await auditActions('admin.risk.write_denied');
    expect(deniedAudits.filter((a) => a.targetType === 'risk_alert' && a.targetId === target.id)).toHaveLength(1);
    // viewer 扫描也拒绝
    expect((await call('POST', '/api/admin/risk/scan', viewerToken, {})).statusCode).toBe(403);

    const confirmed = await call('PATCH', `/api/admin/risk/alerts/${target.id}`, operatorToken, {
      status: 'confirmed',
      note: 'reviewed with ops',
    });
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json().alert).toMatchObject({
      id: target.id,
      status: 'confirmed',
      handledBy: operatorId,
      handledAt: expect.any(String),
    });
    const audits = await auditActions('admin.risk.alert_updated');
    expect(audits.length).toBe(1);
    expect(audits[0]!.meta).toMatchObject({
      ruleCode: 'high_frequency_invite',
      before: { status: 'open' },
      after: { status: 'confirmed' },
      note: 'reviewed with ops',
    });

    const dismissed = await call('PATCH', `/api/admin/risk/alerts/${target.id}`, adminToken, {
      status: 'dismissed',
    });
    expect(dismissed.statusCode).toBe(200);
    expect(dismissed.json().alert).toMatchObject({ status: 'dismissed', handledBy: expect.any(String) });

    // 过滤状态
    const openList = await call('GET', '/api/admin/risk/alerts?status=open', viewerToken);
    expect(openList.json().items.every((a: { status: string }) => a.status === 'open')).toBe(true);

    // 入参/未知告警
    for (const payload of [
      { status: 'open' },
      { status: 'confirmed', note: 'x'.repeat(201) },
      { status: 'confirmed', extra: 1 },
      {},
    ]) {
      const res = await call('PATCH', `/api/admin/risk/alerts/${target.id}`, operatorToken, payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
    const missing = await call(
      'PATCH',
      '/api/admin/risk/alerts/00000000-0000-4000-8000-000000000000',
      operatorToken,
      { status: 'confirmed' },
    );
    expect(missing.statusCode).toBe(404);
    assertErrorShape(missing.json(), 'RISK_ALERT_NOT_FOUND');
    expect((await call('PATCH', '/api/admin/risk/alerts/not-a-uuid', operatorToken, { status: 'confirmed' })).statusCode).toBe(400);
  });

  it('停用规则后不再生成该规则新告警；重新启用后恢复', async () => {
    const off = await call('PATCH', '/api/admin/risk/rules/high_frequency_invite', adminToken, {
      enabled: false,
    });
    expect(off.statusCode).toBe(200);
    // dave 作为邀请人 10 次 invite_bound
    const now = new Date();
    await ctx.bundle.db.insert(inviteEvents).values(
      Array.from({ length: 10 }, () => ({
        type: 'invite_bound',
        inviteCode: dave.inviteCode,
        userId: carol.userId,
        inviterId: dave.userId,
        channel: 'telegram',
        createdAt: now,
      })),
    );
    const scanOff = await call('POST', '/api/admin/risk/scan', adminToken, {});
    expect(scanOff.statusCode).toBe(200);
    expect(scanOff.json().scannedRules).toBe(3);
    const daveAlertsOff = await ctx.bundle.db
      .select()
      .from(riskAlerts)
      .where(eq(riskAlerts.userId, dave.userId));
    expect(daveAlertsOff).toHaveLength(0);

    await call('PATCH', '/api/admin/risk/rules/high_frequency_invite', adminToken, { enabled: true });
    const scanOn = await call('POST', '/api/admin/risk/scan', adminToken, {});
    expect(scanOn.statusCode).toBe(200);
    expect(scanOn.json()).toEqual({ scannedRules: 4, createdAlerts: 1 });
    const daveAlertsOn = await ctx.bundle.db
      .select()
      .from(riskAlerts)
      .where(eq(riskAlerts.userId, dave.userId));
    expect(daveAlertsOn).toHaveLength(1);
    expect(daveAlertsOn[0]!.ruleCode).toBe('high_frequency_invite');

    // 规则仅存内部配置；各规则 action 均为 alert_only（不自动封禁）
    const rules = await ctx.bundle.db.select().from(riskRules);
    expect(rules.every((r) => r.action === 'alert_only')).toBe(true);
    expect((await ctx.bundle.db.select().from(users)).every((u) => u.status === 'active')).toBe(true);
  });
});
