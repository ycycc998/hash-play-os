import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  admins,
  auditLogs,
  connectDb,
  featureFlags,
  migrateHandle,
  pointAccounts,
  queryRows,
  userNotes,
  userTagLinks,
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

const MIGRATION_0012 = join(process.cwd(), 'database', 'migrations', '0012_v05_crm_ops.sql');
const NEW_FLAGS = ['v05.crm', 'v05.analytics', 'v05.campaigns', 'v05.feedback'];
const NEW_TABLES = [
  'user_tags',
  'user_tag_links',
  'user_notes',
  'campaigns',
  'campaign_participations',
  'message_templates',
  'message_dispatches',
  'feedback_tickets',
  'feedback_replies',
  'daily_metrics_snapshots',
];
const FORBIDDEN_COLUMN_RE = /(phone|mobile|passport|id_card|national|address|bank|card_no|payment|wallet|withdraw|deposit|telegram_id|secret)/i;

describe('V0.5 M4-B08 迁移 0012_v05_crm_ops.sql', () => {
  it('幂等重复执行；表/索引存在；新 flag 默认关闭；无敏感隐私/支付列', async () => {
    const handle = await connectDb();
    try {
      const first = await migrateHandle(handle);
      expect(first.applied).toContain('0012_v05_crm_ops.sql');
      const sqlText = readFileSync(MIGRATION_0012, 'utf8');
      const raw = handle.raw as { exec(sql: string): Promise<unknown> };
      for (let i = 0; i < 2; i++) await raw.exec(sqlText);
      expect((await migrateHandle(handle)).applied).toEqual([]);

      const allTables = await queryRows<{ table_name: string }>(
        handle.db,
        sql`select table_name from information_schema.tables where table_schema = 'public'`,
      );
      const newTableSet = new Set(NEW_TABLES);
      const tables = allTables.filter((t) => newTableSet.has(t.table_name));
      expect(tables.map((t) => t.table_name).sort()).toEqual([...NEW_TABLES].sort());

      const allColumns = await queryRows<{ table_name: string; column_name: string }>(
        handle.db,
        sql`select table_name, column_name from information_schema.columns where table_schema = 'public'`,
      );
      const columns = allColumns.filter((c) => newTableSet.has(c.table_name));
      expect(columns.length).toBeGreaterThan(0);
      const leaked = columns.filter((c) => FORBIDDEN_COLUMN_RE.test(c.column_name));
      expect(leaked).toEqual([]);

      // 备注表只存纯文本列：id/user_id/author_admin_id/body/created_at
      const noteCols = columns
        .filter((c) => c.table_name === 'user_notes')
        .map((c) => c.column_name)
        .sort();
      expect(noteCols).toEqual(['author_admin_id', 'body', 'created_at', 'id', 'user_id']);

      const flags = await handle.db.select().from(featureFlags);
      for (const key of NEW_FLAGS) {
        const flag = flags.find((f) => f.key === key);
        expect(flag, `flag ${key} should be seeded`).toBeDefined();
        expect(flag).toMatchObject({ enabled: false, requiresApproval: false });
      }

      // 关键复合索引覆盖时间与用户筛选
      const indexes = await queryRows<{ indexname: string }>(
        handle.db,
        sql`select indexname from pg_indexes where schemaname = 'public'
            and tablename in ('user_tag_links', 'user_notes', 'campaign_participations', 'feedback_tickets', 'message_dispatches')`,
      );
      const names = indexes.map((i) => i.indexname);
      expect(names).toEqual(
        expect.arrayContaining([
          'user_tag_links_tag_created_idx',
          'user_tag_links_user_created_idx',
          'user_notes_user_created_idx',
          'feedback_tickets_user_created_idx',
          'feedback_tickets_status_created_idx',
          'campaign_participations_campaign_joined_idx',
          'message_dispatches_idempotency_uq',
        ]),
      );

      // 备注正文长度约束（只存纯文本，超长被 DB 拒绝）
      const [u] = await handle.db
        .insert(users)
        .values({ telegramId: 990001, firstName: 'M', inviteCode: 'MIG00001' })
        .returning();
      const [a] = await handle.db.select().from(admins).limit(1);
      // 无管理员时先建一个仅用于 FK 的最小行
      const adminRow =
        a ??
        (
          await handle.db
            .insert(admins)
            .values({ username: 'mig_admin', passwordHash: 'x', role: 'super_admin', status: 'active' })
            .returning()
        )[0]!;
      await expect(
        handle.db.insert(userNotes).values({ userId: u!.id, authorAdminId: adminRow.id, body: 'x'.repeat(2001) }),
      ).rejects.toThrow();
    } finally {
      await handle.close();
    }
  });
});

describe('V0.5 M4-B09 轻量 CRM API（v05.crm）', () => {
  let ctx: TestContext;
  let adminToken: string;
  let operatorToken: string;
  let viewerToken: string;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let carol: AuthedUser;
  let nextTelegramId = 360000;

  const newUser = () => {
    const id = nextTelegramId++;
    return { id, username: `crm${id}`, first_name: `Crm${id}` };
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

  async function setCrmFlag(enabled: boolean): Promise<void> {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, 'v05.crm'));
  }

  async function auditActions(action: string) {
    return ctx.bundle.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, action));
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
      const username = `crm_${role}`;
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
      if (role === 'operator') operatorToken = res.json().token;
      else viewerToken = res.json().token;
    }

    alice = await loginTelegram(ctx, newUser());
    bob = await loginTelegram(ctx, newUser());
    carol = await loginTelegram(ctx, newUser());
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('flag 默认关闭：CRM 新接口与 CRM 筛选均 403 FEATURE_DISABLED；既有用户列表/详情仍 200 兼容', async () => {
    await setCrmFlag(false);
    for (const [method, url, payload] of [
      ['GET', '/api/admin/tags', undefined],
      ['POST', '/api/admin/tags', { name: 'x' }],
      ['DELETE', '/api/admin/tags/seed_user', undefined],
      ['PUT', `/api/admin/users/${alice.userId}/tags`, { tags: [] }],
      ['GET', `/api/admin/users/${alice.userId}/notes`, undefined],
      ['POST', `/api/admin/users/${alice.userId}/notes`, { body: 'hi' }],
      ['GET', '/api/admin/users?tag=seed_user', undefined],
      ['GET', '/api/admin/users?level=1', undefined],
    ] as const) {
      const res = await call(method, url, adminToken, payload as object | undefined);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(res.json(), 'FEATURE_DISABLED');
    }

    const list = await call('GET', '/api/admin/users', adminToken);
    expect(list.statusCode).toBe(200);
    const item = list.json().items.find((i: { id: string }) => i.id === alice.userId);
    expect(item).toMatchObject({ level: 1, tags: [] });
    expect('telegramId' in item).toBe(false);

    const detail = await call('GET', `/api/admin/users/${alice.userId}`, adminToken);
    expect(detail.statusCode).toBe(200);
    expect(detail.json().user).toMatchObject({ tags: [], notes: [], level: 1 });
    expect('telegramId' in detail.json().user).toBe(false);
  });

  it('未登录 / 普通用户访问 CRM 接口 → 401', async () => {
    await setCrmFlag(true);
    for (const url of ['/api/admin/tags', `/api/admin/users/${alice.userId}/notes`]) {
      expect((await call('GET', url)).statusCode).toBe(401);
      expect((await call('GET', url, alice.token)).statusCode).toBe(401);
    }
    expect((await call('PUT', `/api/admin/users/${alice.userId}/tags`, undefined, { tags: [] })).statusCode).toBe(401);
    expect((await call('PUT', `/api/admin/users/${alice.userId}/tags`, alice.token, { tags: [] })).statusCode).toBe(401);
  });

  it('标签 CRUD：创建/重复 409/中文名回退 code/非法输入 400/写审计', async () => {
    const created = await call('POST', '/api/admin/tags', adminToken, { name: 'Seed User' });
    expect(created.statusCode).toBe(201);
    const tag = created.json().tag;
    expect(tag).toMatchObject({ code: 'seed_user', name: 'Seed User', color: null, userCount: 0 });
    expect(typeof tag.createdAt).toBe('string');
    const createdAudit = await auditActions('admin.tag.created');
    expect(createdAudit.some((a) => a.targetId === 'seed_user' && a.actorType === 'admin')).toBe(true);

    const dup = await call('POST', '/api/admin/tags', adminToken, { name: 'Seed User' });
    expect(dup.statusCode).toBe(409);
    assertErrorShape(dup.json(), 'TAG_ALREADY_EXISTS');

    const zh = await call('POST', '/api/admin/tags', adminToken, { name: '活跃玩家' });
    expect(zh.statusCode).toBe(201);
    expect(zh.json().tag.code).toMatch(/^tag_[a-f0-9]{8}$/);
    expect(zh.json().tag.name).toBe('活跃玩家');

    const vip = await call('POST', '/api/admin/tags', adminToken, { name: 'vip' });
    expect(vip.statusCode).toBe(201);
    expect(vip.json().tag.code).toBe('vip');

    for (const payload of [
      { name: '' },
      { name: '   ' },
      { name: 'a'.repeat(33) },
      { name: 'bad\u0000name' },
      { name: 'ok', extra: 1 },
      {},
    ]) {
      const res = await call('POST', '/api/admin/tags', adminToken, payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }

    const list = await call('GET', '/api/admin/tags', viewerToken);
    expect(list.statusCode).toBe(200);
    const codes = list.json().items.map((t: { code: string }) => t.code);
    expect(codes).toEqual(expect.arrayContaining(['seed_user', 'vip']));
    expect(list.json().items.find((t: { code: string }) => t.code === 'seed_user').userCount).toBe(0);
  });

  it('viewer 可读不可写：写返回 403 ADMIN_FORBIDDEN 并持久化审计 admin.crm.write_denied', async () => {
    const deniedBefore = (await auditActions('admin.crm.write_denied')).length;

    const create = await call('POST', '/api/admin/tags', viewerToken, { name: 'viewer_tag' });
    expect(create.statusCode).toBe(403);
    assertErrorShape(create.json(), 'ADMIN_FORBIDDEN');

    const put = await call('PUT', `/api/admin/users/${alice.userId}/tags`, viewerToken, { tags: ['vip'] });
    expect(put.statusCode).toBe(403);
    assertErrorShape(put.json(), 'ADMIN_FORBIDDEN');

    const note = await call('POST', `/api/admin/users/${alice.userId}/notes`, viewerToken, { body: 'nope' });
    expect(note.statusCode).toBe(403);

    const del = await call('DELETE', '/api/admin/tags/vip', viewerToken);
    expect(del.statusCode).toBe(403);

    const denied = await auditActions('admin.crm.write_denied');
    expect(denied.length).toBe(deniedBefore + 4);
    expect(denied.every((a) => a.actorType === 'admin')).toBe(true);

    // viewer 只读正常
    expect((await call('GET', '/api/admin/tags', viewerToken)).statusCode).toBe(200);
    expect((await call('GET', `/api/admin/users/${alice.userId}/notes`, viewerToken)).statusCode).toBe(200);
    expect((await call('GET', `/api/admin/users?tag=vip`, viewerToken)).statusCode).toBe(200);

    // 未产生任何标签/关联/备注写入
    const tags = await call('GET', '/api/admin/tags', adminToken);
    expect(tags.json().items.some((t: { name: string }) => t.name === 'viewer_tag')).toBe(false);
  });

  it('operator 可写：覆盖式分配标签并写审计 admin.user.tags_updated；不泄露完整 telegramId', async () => {
    const put1 = await call('PUT', `/api/admin/users/${bob.userId}/tags`, operatorToken, {
      tags: ['seed_user', 'vip', 'vip'],
    });
    expect(put1.statusCode).toBe(200);
    expect(put1.json()).toEqual({ userId: bob.userId, tags: ['seed_user', 'vip'] });

    const audit = await auditActions('admin.user.tags_updated');
    const latest = audit.filter((a) => a.targetId === bob.userId).at(-1);
    expect(latest?.actorType).toBe('admin');
    expect(latest?.meta).toMatchObject({ before: [], after: ['seed_user', 'vip'] });

    const put2 = await call('PUT', `/api/admin/users/${bob.userId}/tags`, adminToken, { tags: ['vip'] });
    expect(put2.statusCode).toBe(200);
    expect(put2.json().tags).toEqual(['vip']);
    const links = await ctx.bundle.db
      .select()
      .from(userTagLinks)
      .where(eq(userTagLinks.userId, bob.userId));
    expect(links.map((l) => l.tagCode)).toEqual(['vip']);
    expect(links[0]!.assignedBy).toBeTruthy();

    const detail = await call('GET', `/api/admin/users/${bob.userId}`, adminToken);
    expect(detail.statusCode).toBe(200);
    expect(detail.json().user.tags).toEqual(['vip']);
    expect(detail.json().user.telegramIdMasked).toBe('36****01');
    expect('telegramId' in detail.json().user).toBe(false);
    expect(JSON.stringify(detail.json())).not.toContain('"telegramId"');

    const unknownTag = await call('PUT', `/api/admin/users/${bob.userId}/tags`, adminToken, { tags: ['ghost_tag'] });
    expect(unknownTag.statusCode).toBe(404);
    assertErrorShape(unknownTag.json(), 'TAG_NOT_FOUND');

    const unknownUser = await call(
      'PUT',
      '/api/admin/users/00000000-0000-4000-8000-000000000000/tags',
      adminToken,
      { tags: ['vip'] },
    );
    expect(unknownUser.statusCode).toBe(404);
    assertErrorShape(unknownUser.json(), 'USER_NOT_FOUND');

    for (const payload of [{ tags: 'vip' }, { tags: ['BAD CODE'] }, { tags: ['vip'], extra: 1 }, {}]) {
      const res = await call('PUT', `/api/admin/users/${bob.userId}/tags`, adminToken, payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
    expect((await call('PUT', '/api/admin/users/not-a-uuid/tags', adminToken, { tags: [] })).statusCode).toBe(400);
  });

  it('备注只存纯文本：创建/读取/长度与字段校验/审计不含正文/用户不存在 404', async () => {
    const created = await call('POST', `/api/admin/users/${alice.userId}/notes`, operatorToken, {
      body: '  Prefers English. 不含手机号/证件号。\n<script>alert(1)</script>  ',
    });
    expect(created.statusCode).toBe(201);
    const note = created.json().note;
    expect(note).toMatchObject({
      userId: alice.userId,
      authorLabel: 'crm_operator',
      body: 'Prefers English. 不含手机号/证件号。\n<script>alert(1)</script>',
    });
    expect(typeof note.id).toBe('string');
    expect(typeof note.authorAdminId).toBe('string');

    // 纯文本原样入库，不做 HTML 解释；审计只记 id/length 不复制正文
    const [row] = await ctx.bundle.db.select().from(userNotes).where(eq(userNotes.id, note.id));
    expect(row?.body).toContain('<script>');
    const audit = await auditActions('admin.user.note_added');
    const entry = audit.find((a) => a.targetId === alice.userId);
    expect(entry?.meta).toMatchObject({ noteId: note.id });
    expect(JSON.stringify(entry?.meta)).not.toContain('Prefers English');
    expect(JSON.stringify(entry?.meta)).not.toContain('<script>');

    const second = await call('POST', `/api/admin/users/${alice.userId}/notes`, adminToken, { body: 'Second note' });
    expect(second.statusCode).toBe(201);

    const list = await call('GET', `/api/admin/users/${alice.userId}/notes`, viewerToken);
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(2);
    expect(list.json().items[0].body).toBe('Second note');
    expect(list.json().items[1].body).toBe(note.body);

    const detail = await call('GET', `/api/admin/users/${alice.userId}`, adminToken);
    expect(detail.json().user.notes).toHaveLength(2);
    expect(detail.json().user.notes[0].body).toBe('Second note');

    for (const payload of [
      { body: '' },
      { body: '   ' },
      { body: 'x'.repeat(2001) },
      { body: 'bad\u0007bell' },
      { body: 123 },
      { body: 'ok', extra: true },
      {},
    ]) {
      const res = await call('POST', `/api/admin/users/${alice.userId}/notes`, adminToken, payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }

    const missingUser = await call(
      'GET',
      '/api/admin/users/00000000-0000-4000-8000-000000000000/notes',
      adminToken,
    );
    expect(missingUser.statusCode).toBe(404);
    assertErrorShape(missingUser.json(), 'USER_NOT_FOUND');
    const postMissing = await call(
      'POST',
      '/api/admin/users/00000000-0000-4000-8000-000000000000/notes',
      adminToken,
      { body: 'hello' },
    );
    expect(postMissing.statusCode).toBe(404);
  });

  it('用户列表增强：按标签/等级/状态筛选与分页，字段与结构向后兼容', async () => {
    // 等级：alice=3、bob=1（无账户默认 1）、carol=5
    await ctx.bundle.db.insert(pointAccounts).values([
      { userId: alice.userId, hpBalance: 1, xp: 300, level: 3 },
      { userId: carol.userId, hpBalance: 0, xp: 1000, level: 5 },
    ]);

    // carol 封禁，bob 加 seed_user 标签
    const ban = await call('PATCH', `/api/admin/users/${carol.userId}/status`, adminToken, { status: 'banned' });
    expect(ban.statusCode).toBe(200);
    expect((await call('PUT', `/api/admin/users/${bob.userId}/tags`, adminToken, { tags: ['vip', 'seed_user'] })).statusCode).toBe(200);

    const byTag = await call('GET', '/api/admin/users?tag=seed_user', adminToken);
    expect(byTag.statusCode).toBe(200);
    expect(byTag.json()).toMatchObject({ page: 1, pageSize: 20, total: 1 });
    expect(byTag.json().items[0]).toMatchObject({ id: bob.userId, tags: ['seed_user', 'vip'], level: 1 });
    expect('telegramId' in byTag.json().items[0]).toBe(false);

    const byLevel = await call('GET', '/api/admin/users?level=3', adminToken);
    expect(byLevel.statusCode).toBe(200);
    expect(byLevel.json().items.map((i: { id: string }) => i.id)).toEqual([alice.userId]);

    const range = await call('GET', '/api/admin/users?minLevel=3&maxLevel=5', adminToken);
    expect(range.statusCode).toBe(200);
    const rangeIds = range.json().items.map((i: { id: string }) => i.id).sort();
    expect(rangeIds).toEqual([alice.userId, carol.userId].sort());

    const activeLevel = await call('GET', '/api/admin/users?status=active&minLevel=3', adminToken);
    expect(activeLevel.statusCode).toBe(200);
    expect(activeLevel.json().items.map((i: { id: string }) => i.id)).toEqual([alice.userId]);

    const bannedAndTag = await call('GET', '/api/admin/users?tag=seed_user&status=banned', adminToken);
    expect(bannedAndTag.statusCode).toBe(200);
    expect(bannedAndTag.json().total).toBe(0);
    expect(bannedAndTag.json().items).toEqual([]);

    const page1 = await call('GET', '/api/admin/users?page=1&pageSize=1', adminToken);
    const page2 = await call('GET', '/api/admin/users?page=2&pageSize=1', adminToken);
    expect(page1.statusCode).toBe(200);
    expect(page2.statusCode).toBe(200);
    expect(page1.json()).toMatchObject({ page: 1, pageSize: 1, total: 3 });
    expect(page2.json()).toMatchObject({ page: 2, pageSize: 1, total: 3 });
    expect(page1.json().items[0].id).not.toBe(page2.json().items[0].id);

    for (const qs of ['tag=BAD%20CODE', 'level=0', 'level=abc', 'minLevel=5&maxLevel=2']) {
      // minLevel>maxLevel 是合法查询、结果为空；其余为 400
      const res = await call('GET', `/api/admin/users?${qs}`, adminToken);
      if (qs === 'minLevel=5&maxLevel=2') {
        expect(res.statusCode).toBe(200);
        expect(res.json().total).toBe(0);
      } else {
        expect(res.statusCode, qs).toBe(400);
        assertErrorShape(res.json(), 'VALIDATION_ERROR');
      }
    }

    const audits = await queryRows<{ action: string }>(
      ctx.bundle.db,
      sql`select action from audit_logs where action = 'admin.crm.write_denied'`,
    );
    expect(audits.length).toBeGreaterThanOrEqual(4);
  });

  it('删除标签：级联清理关联并写审计；不存在 404；重复删除 404', async () => {
    const del = await call('DELETE', '/api/admin/tags/seed_user', adminToken);
    expect(del.statusCode).toBe(200);
    expect(del.json()).toEqual({ deleted: true, code: 'seed_user', removedLinks: 1 });

    const audit = await auditActions('admin.tag.deleted');
    expect(audit.some((a) => a.targetId === 'seed_user' && (a.meta as { removedLinks?: number })?.removedLinks === 1)).toBe(true);

    const links = await ctx.bundle.db
      .select()
      .from(userTagLinks)
      .where(eq(userTagLinks.tagCode, 'seed_user'));
    expect(links).toEqual([]);

    const detail = await call('GET', `/api/admin/users/${bob.userId}`, adminToken);
    expect(detail.json().user.tags).toEqual(['vip']);

    const again = await call('DELETE', '/api/admin/tags/seed_user', adminToken);
    expect(again.statusCode).toBe(404);
    assertErrorShape(again.json(), 'TAG_NOT_FOUND');

    const badCode = await call('DELETE', '/api/admin/tags/BAD%20CODE', adminToken);
    expect(badCode.statusCode).toBe(400);
    assertErrorShape(badCode.json(), 'VALIDATION_ERROR');
  });
});
