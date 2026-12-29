/**
 * V0.5 增长（G01–G06）独立 HTTP 冒烟验收脚本（G07）。
 * 使用独立的 PGlite 目录与独立端口，真实走 HTTP 路由；不触碰线上 4000 / .pglite / .env。
 * 运行：pnpm exec tsx artifacts/v05-growth-smoke.ts
 */
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { queryRows } from '@hash-play/database';
import { createTestApp, makeInitData, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME } from '../tests/helpers';

const PORT = 4090;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_DIR = 'artifacts/tmp-pglite-v05-growth';

rmSync(DB_DIR, { recursive: true, force: true });

const ctx = await createTestApp({
  PORT: String(PORT),
  HOST: '127.0.0.1',
  PGLITE_DIR: DB_DIR,
  WEB_DIST_DIR: '/tmp/hash-v05-no-web',
  ADMIN_DIST_DIR: '/tmp/hash-v05-no-admin',
});
const db = ctx.bundle.db;

let checks = 0;
const check = (cond: unknown, label: string) => {
  assert.ok(cond, `FAILED: ${label}`);
  checks += 1;
};
const eq = (actual: unknown, expected: unknown, label: string) => {
  assert.deepEqual(actual, expected, `FAILED: ${label} — got ${JSON.stringify(actual)}`);
  checks += 1;
};

async function call(method: string, path: string, token?: string, body?: object) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}

async function login(id: number, ref?: string) {
  const res = await call('POST', '/api/auth/telegram', undefined, {
    initData: makeInitData({ id, first_name: `U${id}`, username: `u${id}` }),
    ...(ref ? { ref } : {}),
  });
  assert.equal(res.status, 200, `login ${id} failed: ${JSON.stringify(res.body)}`);
  return res.body as {
    token: string;
    isNewUser: boolean;
    user: { id: string; inviteCode: string };
    inviteBinding: { status: string; reason?: string };
    inviterPreview?: { nameInitial: string; code: string } | null;
  };
}

async function playOnce(token: string, option = 'even') {
  const commitment = await call('GET', '/api/games/commitment', token);
  assert.equal(commitment.status, 200, 'commitment');
  const res = await call('POST', '/api/games/parity/play', token, { option });
  assert.equal(res.status, 200, `play failed: ${JSON.stringify(res.body)}`);
  return res.body;
}

const today = new Date(new Date().getTime() + 7 * 3600_000).toISOString().slice(0, 10);

try {
  await ctx.bundle.app.listen({ host: '127.0.0.1', port: PORT });

  // ---------- 0. 基础 ----------
  check((await call('GET', '/api/health')).status === 200, 'health 200');

  const flagsOff = await queryRows<{ key: string; enabled: boolean }>(
    db,
    sql`select key, enabled from feature_flags where key like 'v05.growth_%' order by key`,
  );
  eq(flagsOff.map((r) => r.key), ['v05.growth_attribution', 'v05.growth_funnel', 'v05.growth_rewards'], '三个 v05 开关已种子');
  check(flagsOff.every((r) => r.enabled === false), '三个 v05 开关默认关闭');

  const admin = await call('POST', '/api/admin/login', undefined, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD });
  check(admin.status === 200, '管理员登录');
  const adminToken = admin.body.token as string;

  // ---------- 1. 开关关闭时 = 旧行为 ----------
  const pre = await login(950001);
  const preInvitee = await login(950002, `${pre.user.inviteCode}--group`);
  eq(preInvitee.inviteBinding.status, 'ignored', '开关关闭：带 --group 的 ref 被静默忽略');
  eq(preInvitee.inviterPreview ?? null, null, '开关关闭：不返回 inviterPreview');
  const prePlain = await login(950003, pre.user.inviteCode);
  eq(prePlain.inviteBinding.status, 'bound', '开关关闭：旧链接仍正常绑定');
  const preFunnel = await call('GET', '/api/admin/analytics/funnel', adminToken);
  eq([preFunnel.status, preFunnel.body.code], [403, 'FEATURE_DISABLED'], '开关关闭：漏斗 403');
  const preEvents = await call('POST', '/api/events', pre.token, { name: 'share_open' });
  eq([preEvents.status, preEvents.body.code], [403, 'FEATURE_DISABLED'], '开关关闭：前端埋点 403');
  const preRewardBefore = await call('GET', '/api/points/me', pre.token);
  await playOnce(prePlain.token);
  const preRewardAfter = await call('GET', '/api/points/me', pre.token);
  eq([preRewardAfter.body.hp, preRewardAfter.body.xp], [preRewardBefore.body.hp, preRewardBefore.body.xp], '开关关闭：首局不给邀请人发奖');

  // ---------- 2. 超级管理员开启三个开关（写审计） ----------
  for (const key of ['v05.growth_attribution', 'v05.growth_rewards', 'v05.growth_funnel']) {
    const res = await call('PATCH', `/api/admin/features/${key}`, adminToken, { enabled: true });
    check(res.status === 200 && res.body.feature?.enabled === true, `开启 ${key}`);
  }
  const audit = await queryRows<{ n: number }>(
    db,
    sql`select count(*)::int as n from audit_logs where action = 'admin.feature.updated' and target_id like 'v05.growth_%'`,
  );
  eq(Number(audit[0]?.n ?? 0), 3, '开启动作写 3 条 admin.feature.updated 审计');

  // ---------- 3. 清单 1/2/3：渠道解析与旧链接兼容 ----------
  const inviter = await login(951001);
  const code = inviter.user.inviteCode;

  const grouped = await login(951002, `${code}--group`);
  eq(grouped.inviteBinding.status, 'bound', '--group 绑定成功');
  eq(grouped.inviterPreview, { nameInitial: 'U', code }, '返回 inviterPreview（首字 + 邀请码）');
  check(!JSON.stringify(grouped.inviterPreview).includes(String(inviter.user.id)), 'inviterPreview 不含内部 user id');

  const unknown = await login(951003, `${code}--wechat`);
  eq(unknown.inviteBinding.status, 'bound', '未知渠道仍绑定成功');

  const legacy = await login(951004, code);
  eq(legacy.inviteBinding.status, 'bound', '无 -- 的旧链接绑定成功');

  const bindRows = await queryRows<{ invitee_id: string; channel: string; share_channel: string | null }>(
    db,
    sql`select invitee_id, channel, share_channel from invite_bindings where inviter_id = ${inviter.user.id}::uuid`,
  );
  const byInvitee = new Map(bindRows.map((r) => [r.invitee_id, r]));
  eq(byInvitee.get(grouped.user.id)?.share_channel, 'group', 'invite_bindings.share_channel = group');
  eq(byInvitee.get(grouped.user.id)?.channel, 'telegram', '粗渠道 channel 仍为 telegram');
  eq(byInvitee.get(unknown.user.id)?.share_channel, 'other', '非法渠道落 other');
  eq(byInvitee.get(legacy.user.id)?.share_channel, null, '旧链接 share_channel 为 NULL');

  // ---------- 4. 清单 6：未激活不发奖，激活后一条 reward_granted ----------
  const ptsBefore = await call('GET', '/api/points/me', inviter.token);
  const rewardsBefore = await queryRows<{ n: number }>(
    db,
    sql`select count(*)::int as n from growth_rewards where inviter_id = ${inviter.user.id}::uuid`,
  );
  eq(Number(rewardsBefore[0]?.n ?? 0), 0, '未激活时没有任何激励记录');

  await playOnce(unknown.token);
  const ptsAfter1 = await call('GET', '/api/points/me', inviter.token);
  eq([ptsAfter1.body.hp - ptsBefore.body.hp, ptsAfter1.body.xp - ptsBefore.body.xp], [5, 10], '首个被邀请人激活后邀请人 +5HP/+10XP');
  const rewardsAfter1 = await queryRows<{ kind: string; status: string; amount_hp: number; amount_xp: number }>(
    db,
    sql`select kind, status, amount_hp, amount_xp from growth_rewards where inviter_id = ${inviter.user.id}::uuid`,
  );
  eq(rewardsAfter1.length, 1, '只写一条 growth_rewards');
  eq([rewardsAfter1[0]?.kind, rewardsAfter1[0]?.status, rewardsAfter1[0]?.amount_hp, rewardsAfter1[0]?.amount_xp], ['invite_activation', 'granted', 5, 10], '激励行字段');

  // 同一被邀请人再玩一局：幂等不重复发
  await playOnce(unknown.token, 'odd');
  const ptsAfter2 = await call('GET', '/api/points/me', inviter.token);
  eq([ptsAfter2.body.hp, ptsAfter2.body.xp], [ptsAfter1.body.hp, ptsAfter1.body.xp], '同被邀请人第二局不重复发奖');

  // ---------- 5. 清单 4：埋点（前端上报 + 服务端事件） ----------
  const shareOpen = await call('POST', '/api/events', inviter.token, { name: 'share_open', payload: { shareType: 'invite' } });
  eq([shareOpen.status, shareOpen.body.accepted], [202, true], 'share_open 上报 202');
  const shareClick = await call('POST', '/api/events', inviter.token, {
    name: 'share_click',
    payload: { shareType: 'result', channel: 'dm', gameId: 'parity' },
  });
  eq([shareClick.status, shareClick.body.accepted], [202, true], 'share_click 上报 202');
  const landing = await call('POST', '/api/events', inviter.token, { name: 'landing_view', payload: { hasRef: true, channel: 'group' } });
  eq(landing.status, 202, 'landing_view 上报 202');
  const piiRejected = await call('POST', '/api/events', inviter.token, { name: 'share_open', payload: { telegramId: 1 } });
  eq(piiRejected.status, 400, '带身份字段的埋点被 400 拒绝');

  const stored = await queryRows<{ name: string; payload: unknown }>(
    db,
    sql`select name, payload from events where user_id = ${inviter.user.id}::uuid order by created_at, name`,
  );
  const names = stored.map((r) => `${r.name}:${JSON.stringify(r.payload)}`);
  check(names.some((n) => n.startsWith('share_click:') && n.includes('"channel":"dm"')), 'share_click 带渠道落库');
  check(names.some((n) => n.includes('"shareType":"result"') && n.includes('"gameId":"parity"')), 'share_click 带 shareType/gameId');
  check(names.some((n) => n.startsWith('auth_success:') && n.includes('"isNew":true')), 'auth_success 落库');
  const inviteeEvents = await queryRows<{ name: string; payload: unknown }>(
    db,
    sql`select name, payload from events where user_id = ${unknown.user.id}::uuid order by created_at`,
  );
  check(
    inviteeEvents.some((e) => e.name === 'invite_bound' && JSON.stringify(e.payload).includes('"shareChannel":"other"')),
    'invite_bound 事件带 shareChannel',
  );
  check(inviteeEvents.some((e) => e.name === 'activation_first' && JSON.stringify(e.payload).includes('"gameId":"parity"')), 'activation_first 事件落库');
  const rewardEvents = await queryRows<{ payload: unknown }>(
    db,
    sql`select payload from events where name = 'reward_granted' and user_id = ${inviter.user.id}::uuid`,
  );
  eq(rewardEvents.length, 1, '邀请人收到一条 reward_granted 埋点');

  // ---------- 6. 清单 5：漏斗接口与原始 SQL 对账 ----------
  const funnel = await call('GET', `/api/admin/analytics/funnel?from=${today}&to=${today}`, adminToken);
  eq(funnel.status, 200, '漏斗接口 200');
  const funnelBody = funnel.body;
  eq(funnelBody.days, 1, '单日区间 days=1');
  eq(funnelBody.timezone, 'Asia/Phnom_Penh', '时区口径');

  const windowSql = await queryRows<{ name: string; n: number }>(
    db,
    sql`select name, count(*)::int as n from events
        where name in ('landing_view','auth_success','invite_bound','activation_first','share_click')
        group by name`,
  );
  const expectedWindows = new Map(windowSql.map((r) => [r.name, Number(r.n)]));
  for (const w of funnelBody.windows as Array<{ name: string; count: number }>) {
    eq(w.count, expectedWindows.get(w.name) ?? 0, `窗口 ${w.name} 与 SQL 一致`);
  }
  check(funnelBody.windows.some((w: any) => w.count > 0), '窗口有真实非零计数');

  const channelSql = await queryRows<{ share_channel: string | null; n: number }>(
    db,
    sql`select share_channel, count(*)::int as n from invite_bindings where share_channel is not null group by share_channel`,
  );
  for (const row of channelSql) {
    const match = (funnelBody.byChannel as Array<{ shareChannel: string; signups: number }>).find(
      (c) => c.shareChannel === row.share_channel,
    );
    check((match?.signups ?? 0) >= Number(row.n), `渠道 ${row.share_channel} 绑定数与 SQL 一致`);
  }
  check(
    (funnelBody.byChannel as Array<{ shareChannel: string; activations: number }>).every((c) => c.activations >= 0 && c.activationRate >= 0),
    '渠道行字段为非负数',
  );
  eq(funnelBody.rewards.granted >= 1, true, '漏斗 rewards.granted 反映真实激励');

  const tooLong = await call('GET', '/api/admin/analytics/funnel?from=2026-01-01&to=2026-12-31', adminToken);
  eq([tooLong.status, tooLong.body.code], [400, 'VALIDATION_ERROR'], '超过 90 天返回 400');
  const anon = await call('GET', '/api/admin/analytics/funnel');
  eq(anon.status, 401, '匿名访问漏斗 401');

  // ---------- 7. 清单 7：1 小时内绑定满 6 个 → 第 6 个待审 ----------
  const inviter2 = await login(952001);
  let pendingFound = false;
  for (let i = 0; i < 6; i++) {
    const invitee = await login(952010 + i, `${inviter2.user.inviteCode}--dm`);
    eq(invitee.inviteBinding.status, 'bound', `inviter2 第 ${i + 1} 个好友绑定成功`);
    await playOnce(invitee.token);
  }
  const inviter2Rewards = await queryRows<{ status: string; reason: string | null }>(
    db,
    sql`select status, reason from growth_rewards where inviter_id = ${inviter2.user.id}::uuid order by created_at`,
  );
  eq(inviter2Rewards.filter((r) => r.status === 'granted').length, 5, '前 5 个发放');
  eq(inviter2Rewards.filter((r) => r.status === 'pending_review').length, 1, '第 6 个待审');
  eq(inviter2Rewards.find((r) => r.status === 'pending_review')?.reason, 'HOURLY_BINDING_REVIEW', '待审原因');
  pendingFound = true;
  check(pendingFound, '待审规则生效');
  const inviter2Bindings = await queryRows<{ n: number }>(
    db,
    sql`select count(*)::int as n from invite_bindings where inviter_id = ${inviter2.user.id}::uuid`,
  );
  eq(Number(inviter2Bindings[0]?.n ?? 0), 6, '6 个好友关系全部成立');
  const inviter2Points = await call('GET', '/api/points/me', inviter2.token);
  eq([inviter2Points.body.hp, inviter2Points.body.xp], [25, 50], '待审那份不计入账本（5×5 HP / 5×10 XP）');

  // ---------- 8. 封禁冲正 ----------
  const beforeBan = await call('GET', '/api/points/me', inviter.token);
  const ban = await call('PATCH', `/api/admin/users/${unknown.user.id}/status`, adminToken, { status: 'banned', reason: 'v05 smoke' });
  eq(ban.status, 200, '封禁成功');
  const afterBan = await call('GET', '/api/points/me', inviter.token);
  // 该被邀请人贡献的激励是 5 HP；扣回上限就是这一份，XP 只增不减
  eq([afterBan.body.hp, afterBan.body.xp], [beforeBan.body.hp - 5, beforeBan.body.xp], '封禁后扣回被邀请人带来的 HP，XP 不变');
  eq(afterBan.body.hp, 0, '扣回到账本实际剩余的 HP 为止（不为负）');
  const reversals = await queryRows<{ n: number }>(
    db,
    sql`select count(*)::int as n from growth_rewards where inviter_id = ${inviter.user.id}::uuid and kind = 'invite_activation_reversal'`,
  );
  eq(Number(reversals[0]?.n ?? 0), 1, '写一条 reversal 流水');

  // ---------- 9. 清单 8 之外的账本口径 ----------
  const summary = await queryRows<{ n: number }>(db, sql`select count(*)::int as n from point_ledger`);
  check(Number(summary[0]?.n ?? 0) > 0, '账本有真实流水');

  console.log(
    JSON.stringify(
      {
        result: 'PASS',
        checks,
        port: PORT,
        database: DB_DIR,
        funnel: {
          from: funnelBody.from,
          to: funnelBody.to,
          windows: funnelBody.windows,
          rewards: funnelBody.rewards,
        },
      },
      null,
      2,
    ),
  );
} finally {
  await ctx.close();
  console.log('Temporary API and PGlite closed.');
}
