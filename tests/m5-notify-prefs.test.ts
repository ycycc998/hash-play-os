import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  admins,
  auditLogs,
  featureFlags,
  notifications,
  userNotificationPrefs,
} from '@hash-play/database';
import { NOTIFICATION_TYPES, type NotificationPrefsResponse } from '@hash-play/shared-types';
import {
  NOTIFICATION_TYPE_CATEGORY,
  isNotificationAllowed,
  notificationCategoryForType,
} from '../apps/api/src/services/notification-prefs';
import {
  assertErrorShape,
  authHeader,
  createTestApp,
  loginTelegram,
  TEST_ADMIN_PASSWORD,
  TEST_ADMIN_USERNAME,
  type AuthedUser,
  type TestContext,
} from './helpers';

const FORBIDDEN_TEXT = /提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/;
const FORBIDDEN_KEYS = [
  'telegramid',
  'telegram_id',
  'username',
  'userid',
  'user_id',
  'bet',
  'odds',
  'payout',
  'stake',
  'wager',
  'deposit',
  'withdraw',
  'transfer',
];

function collectKeys(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, out);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      out.push(key);
      collectKeys(child, out);
    }
  }
  return out;
}

function expectCleanPayload(body: unknown, bannedSubstrings: string[] = []) {
  const keys = new Set(collectKeys(body).map((k) => k.toLowerCase()));
  for (const key of FORBIDDEN_KEYS) {
    expect(keys.has(key), `unexpected key ${key}`).toBe(false);
  }
  const text = JSON.stringify(body);
  expect(text).not.toMatch(FORBIDDEN_TEXT);
  for (const banned of bannedSubstrings) {
    expect(text.includes(banned), `response must not include ${banned}`).toBe(false);
  }
}

describe('V1.1 M5.3 通知分类偏好 API（M5-B09，v11.notify_prefs）', () => {
  let ctx: TestContext;
  let alice: AuthedUser;
  let bob: AuthedUser;
  let carol: AuthedUser;
  let dave: AuthedUser;
  let erin: AuthedUser;
  let adminToken: string;
  let viewerToken: string;
  let nextTelegramId = 1560100;

  const newProfile = (name: string) => {
    const id = nextTelegramId++;
    return { id, username: `np_${name}${id}`, first_name: `Np${name}${id}` };
  };

  const call = (
    method: 'GET' | 'PATCH' | 'POST',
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

  async function setFlag(key: string, enabled: boolean) {
    await ctx.bundle.db
      .update(featureFlags)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(featureFlags.key, key));
  }

  async function getPrefs(token: string) {
    const res = await call('GET', '/api/me/notification-prefs', token);
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as NotificationPrefsResponse;
  }

  async function patchPrefs(token: string, payload: object) {
    return call('PATCH', '/api/me/notification-prefs', token, payload);
  }

  async function notificationsOf(userId: string, type?: string) {
    const rows = await ctx.bundle.db.select().from(notifications).where(eq(notifications.userId, userId));
    return type ? rows.filter((row) => row.type === type) : rows;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    alice = await loginTelegram(ctx, newProfile('alice'));
    bob = await loginTelegram(ctx, newProfile('bob'), { ref: alice.inviteCode });
    carol = await loginTelegram(ctx, newProfile('carol'));
    dave = await loginTelegram(ctx, newProfile('dave'));
    erin = await loginTelegram(ctx, newProfile('erin'));

    const login = await call('POST', '/api/admin/login', undefined, {
      username: TEST_ADMIN_USERNAME,
      password: TEST_ADMIN_PASSWORD,
    });
    adminToken = login.json().token;
    const [root] = await ctx.bundle.db.select().from(admins).where(eq(admins.username, TEST_ADMIN_USERNAME));
    await ctx.bundle.db
      .insert(admins)
      .values({ username: 'np_viewer', role: 'viewer', passwordHash: root!.passwordHash });
    viewerToken = (
      await call('POST', '/api/admin/login', undefined, { username: 'np_viewer', password: TEST_ADMIN_PASSWORD })
    ).json().token;
  });

  afterAll(async () => {
    await ctx.close();
  });

  it('默认关闭：未登录 401、管理员/viewer token 401、flag 关 403 FEATURE_DISABLED；既有通知创建行为不变（不按偏好过滤）', async () => {
    for (const [method, url, payload] of [
      ['GET', '/api/me/notification-prefs', undefined],
      ['PATCH', '/api/me/notification-prefs', { taskEnabled: false }],
    ] as const) {
      const unauth = await call(method, url, undefined, payload);
      expect(unauth.statusCode, `${method} ${url}`).toBe(401);
      assertErrorShape(unauth.json(), 'UNAUTHORIZED');
      for (const token of [adminToken, viewerToken]) {
        const res = await call(method, url, token, payload);
        expect(res.statusCode, `${method} ${url} admin token`).toBe(401);
        assertErrorShape(res.json(), 'UNAUTHORIZED');
      }
      const disabled = await call(method, url, alice.token, payload);
      expect(disabled.statusCode, `${method} ${url}`).toBe(403);
      assertErrorShape(disabled.json(), 'FEATURE_DISABLED');
    }
    expect(await ctx.bundle.db.select().from(userNotificationPrefs)).toEqual([]);

    // flag 关闭：新好友绑定仍按 V1.0 行为给邀请人写 friend_joined 通知
    expect(await notificationsOf(alice.userId, 'friend_joined')).toHaveLength(1); // bob 绑定 alice
    const daveBound = await loginTelegram(ctx, newProfile('df'), { ref: alice.inviteCode });
    expect(daveBound.body.inviteBinding.status).toBe('bound');
    expect(await notificationsOf(alice.userId, 'friend_joined')).toHaveLength(2);
    dave = daveBound;
  });

  it('开启后：GET 默认全开（system 固定 true）；不写库；零敏感字段；缓存 no-store', async () => {
    await setFlag('v11.notify_prefs', true);
    const res = await call('GET', '/api/me/notification-prefs', bob.token);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toEqual({
      taskEnabled: true,
      socialEnabled: true,
      seasonEnabled: true,
      systemEnabled: true,
    });
    expect(Object.keys(res.json()).sort()).toEqual([
      'seasonEnabled',
      'socialEnabled',
      'systemEnabled',
      'taskEnabled',
    ]);
    expectCleanPayload(res.json(), ['np_bob', String(bob.userId)]);
    // GET 不落库
    expect(await ctx.bundle.db.select().from(userNotificationPrefs)).toEqual([]);
  });

  it('PATCH 严格校验：空 body/多余字段/systemEnabled/非布尔 400 VALIDATION_ERROR；system 不可关且保持 true', async () => {
    expect((await patchPrefs(bob.token, {})).statusCode).toBe(400);
    for (const payload of [
      { systemEnabled: false },
      { systemEnabled: true },
      { taskEnabled: false, systemEnabled: false },
      { taskEnabled: false, systemEnabled: true },
      { taskEnabled: 'false' },
      { socialEnabled: 1 },
      { seasonEnabled: null },
      { foo: true },
      { taskEnabled: false, extra: 1 },
    ]) {
      const res = await patchPrefs(bob.token, payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
      assertErrorShape(res.json(), 'VALIDATION_ERROR');
    }
    const noBody = await call('PATCH', '/api/me/notification-prefs', bob.token);
    expect(noBody.statusCode).toBe(400);
    assertErrorShape(noBody.json(), 'VALIDATION_ERROR');
    expect(await ctx.bundle.db.select().from(userNotificationPrefs)).toEqual([]);
    expect((await ctx.bundle.db.select().from(auditLogs)).filter((r) => r.action === 'notification_prefs_updated')).toEqual([]);
    expect((await getPrefs(bob.token)).systemEnabled).toBe(true);

    // 合法 PATCH：部分更新 + 缺失字段保留默认 true；写审计（不含敏感信息）
    const first = await patchPrefs(bob.token, { taskEnabled: false });
    expect(first.statusCode, first.body).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.json()).toEqual({
      taskEnabled: false,
      socialEnabled: true,
      seasonEnabled: true,
      systemEnabled: true,
    });
    const [row] = await ctx.bundle.db
      .select()
      .from(userNotificationPrefs)
      .where(eq(userNotificationPrefs.userId, bob.userId));
    expect(row).toMatchObject({ taskEnabled: false, socialEnabled: true, seasonEnabled: true, systemEnabled: true });
    expect(await getPrefs(bob.token)).toEqual(first.json());

    const second = await patchPrefs(bob.token, { socialEnabled: false, seasonEnabled: false });
    expect(second.statusCode, second.body).toBe(200);
    expect(second.json()).toEqual({
      taskEnabled: false,
      socialEnabled: false,
      seasonEnabled: false,
      systemEnabled: true,
    });

    const audits = (await ctx.bundle.db.select().from(auditLogs)).filter(
      (r) => r.action === 'notification_prefs_updated',
    );
    expect(audits).toHaveLength(2);
    expect(audits[0]).toMatchObject({
      actorType: 'user',
      actorId: bob.userId,
      targetType: 'user_notification_prefs',
      meta: { taskEnabled: false, socialEnabled: true, seasonEnabled: true, systemEnabled: true },
    });
    expect(audits[1]).toMatchObject({
      actorType: 'user',
      actorId: bob.userId,
      meta: { taskEnabled: false, socialEnabled: false, seasonEnabled: false, systemEnabled: true },
    });
    for (const audit of audits) {
      const text = JSON.stringify(audit);
      expect(text).not.toContain('np_bob');
      expect(text).not.toMatch(FORBIDDEN_TEXT);
    }

    // 尝试显式给 systemEnabled=false 被 400 拒绝且偏好不变
    const denied = await patchPrefs(bob.token, { systemEnabled: false });
    expect(denied.statusCode).toBe(400);
    expect((await getPrefs(bob.token)).systemEnabled).toBe(true);
    // 数据库 CHECK 兜底：system_enabled 不可写为 false
    await expect(
      ctx.bundle.db
        .update(userNotificationPrefs)
        .set({ systemEnabled: false })
        .where(eq(userNotificationPrefs.userId, bob.userId)),
    ).rejects.toThrow();
    const [still] = await ctx.bundle.db
      .select()
      .from(userNotificationPrefs)
      .where(eq(userNotificationPrefs.userId, bob.userId));
    expect(still?.systemEnabled).toBe(true);

    // 恢复 bob 全开
    const restored = await patchPrefs(bob.token, {
      taskEnabled: true,
      socialEnabled: true,
      seasonEnabled: true,
    });
    expect(restored.json()).toEqual({
      taskEnabled: true,
      socialEnabled: true,
      seasonEnabled: true,
      systemEnabled: true,
    });
  });

  it('通知类型 → 分类映射完整覆盖 NOTIFICATION_TYPES；season 前缀归入 season；未知类型回退 system', () => {
    expect(Object.keys(NOTIFICATION_TYPE_CATEGORY).sort()).toEqual([...NOTIFICATION_TYPES].sort());
    expect(notificationCategoryForType('friend_joined')).toBe('social');
    expect(notificationCategoryForType('duel_invite')).toBe('social');
    expect(notificationCategoryForType('achievement_unlocked')).toBe('task');
    expect(notificationCategoryForType('reward_redeemed')).toBe('task');
    expect(notificationCategoryForType('campaign_notice')).toBe('system');
    expect(notificationCategoryForType('support_reply')).toBe('system');
    expect(notificationCategoryForType('system')).toBe('system');
    expect(notificationCategoryForType('risk_notice')).toBe('system');
    expect(notificationCategoryForType('season_milestone')).toBe('season');
    expect(notificationCategoryForType('featured_completed')).toBe('season');
    expect(notificationCategoryForType('team_event')).toBe('social');
    expect(notificationCategoryForType('task_reward')).toBe('task');
    expect(notificationCategoryForType('mystery_type')).toBe('system');
  });

  it('过滤生效（social）：关闭 social 后不创建 friend_joined / duel_invite 通知，重开后恢复；绑定/建房本身不受影响', async () => {
    await setFlag('v11.notify_prefs', true);
    await setFlag('v10.games.duel', true);

    // bob 关闭 social
    const off = await patchPrefs(bob.token, { socialEnabled: false });
    expect(off.statusCode, off.body).toBe(200);

    // friend_joined（social）被过滤，但邀请绑定仍成功
    const beforeFriend = (await notificationsOf(bob.userId, 'friend_joined')).length;
    const newFriend = await loginTelegram(ctx, newProfile('friend'), { ref: bob.inviteCode });
    expect(newFriend.body.inviteBinding.status).toBe('bound');
    expect(await notificationsOf(bob.userId, 'friend_joined')).toHaveLength(beforeFriend);

    // duel_invite（social）被过滤，但建房/加入仍正常
    const duel1 = await call('POST', '/api/duels', bob.token, {});
    expect(duel1.statusCode, duel1.body).toBe(201);
    const code1 = duel1.json().duel.code as string;
    const join1 = await call('POST', `/api/duels/${code1}/join`, carol.token, {});
    expect(join1.statusCode, join1.body).toBe(200);
    expect(await notificationsOf(bob.userId, 'duel_invite')).toHaveLength(0);

    // 重新开启 social：friend_joined 与 duel_invite 恢复创建
    expect((await patchPrefs(bob.token, { socialEnabled: true })).statusCode).toBe(200);
    const newFriend2 = await loginTelegram(ctx, newProfile('friend2'), { ref: bob.inviteCode });
    expect(newFriend2.body.inviteBinding.status).toBe('bound');
    expect(await notificationsOf(bob.userId, 'friend_joined')).toHaveLength(beforeFriend + 1);

    const duel2 = await call('POST', '/api/duels', bob.token, {});
    expect(duel2.statusCode, duel2.body).toBe(201);
    const code2 = duel2.json().duel.code as string;
    expect((await call('POST', `/api/duels/${code2}/join`, carol.token, {})).statusCode).toBe(200);
    expect(await notificationsOf(bob.userId, 'duel_invite')).toHaveLength(1);
  });

  it('过滤生效（task）：关闭 task 后成就领取仍成功发奖但不创建 achievement_unlocked 通知；重开后恢复创建', async () => {
    await setFlag('v11.notify_prefs', true);
    await setFlag('v04.achievements', true);
    // alice 已邀请 bob（inviteCount = 1）→ invite_1 可领取
    await patchPrefs(alice.token, { taskEnabled: false });
    const beforeAchievement = (await notificationsOf(alice.userId, 'achievement_unlocked')).length;
    const claim1 = await call('POST', '/api/achievements/invite_1/claim', alice.token);
    expect(claim1.statusCode, claim1.body).toBe(200);
    expect(claim1.json().granted).toMatchObject({ hp: 10, xp: 20 });
    expect(await notificationsOf(alice.userId, 'achievement_unlocked')).toHaveLength(beforeAchievement);

    // 重开 task：玩一局解锁 first_round 并领取 → 创建 achievement_unlocked 通知
    await patchPrefs(alice.token, { taskEnabled: true });
    const commitment = await call('GET', '/api/games/commitment', alice.token);
    const play = await call('POST', '/api/games/parity/play', alice.token, {
      option: 'even',
      idempotencyKey: 'notify-prefs-play-1',
      commitmentHash: commitment.json().serverSeedHash,
    });
    expect(play.statusCode, play.body).toBe(200);
    const claim2 = await call('POST', '/api/achievements/first_round/claim', alice.token);
    expect(claim2.statusCode, claim2.body).toBe(200);
    const afterAchievement = await notificationsOf(alice.userId, 'achievement_unlocked');
    expect(afterAchievement).toHaveLength(beforeAchievement + 1);
    expect(afterAchievement.at(-1)?.type).toBe('achievement_unlocked');
  });

  it('过滤生效（season / 服务层谓词）与 system 固定开启：system 类通知不受偏好影响；flag 关时不过滤', async () => {
    await setFlag('v11.notify_prefs', true);
    // bob 关闭全部可关分类
    const allOff = await patchPrefs(bob.token, {
      taskEnabled: false,
      socialEnabled: false,
      seasonEnabled: false,
    });
    expect(allOff.json()).toEqual({
      taskEnabled: false,
      socialEnabled: false,
      seasonEnabled: false,
      systemEnabled: true,
    });

    // 服务层谓词：season 前缀类型按 season 偏好过滤
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'season_milestone')).toBe(false);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'featured_completed')).toBe(false);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'achievement_unlocked')).toBe(false);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'reward_redeemed')).toBe(false);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'friend_joined')).toBe(false);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'duel_invite')).toBe(false);
    // system 类固定开启：不受任何偏好影响
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'system')).toBe(true);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'support_reply')).toBe(true);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'campaign_notice')).toBe(true);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'risk_notice')).toBe(true);

    // 只开 season：season/featured 放行，其余分类仍拦截
    await patchPrefs(bob.token, { seasonEnabled: true });
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'season_milestone')).toBe(true);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'featured_completed')).toBe(true);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'achievement_unlocked')).toBe(false);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'friend_joined')).toBe(false);

    // 真实创建点 system 类：管理员解封写入 system 通知，不受 bob 全部可关分类关闭影响
    const beforeSystem = (await notificationsOf(bob.userId, 'system')).length;
    const ban = await call('PATCH', `/api/admin/users/${bob.userId}/status`, adminToken, {
      status: 'banned',
      reason: 'notify-prefs test',
    });
    expect(ban.statusCode, ban.body).toBe(200);
    const unban = await call('PATCH', `/api/admin/users/${bob.userId}/status`, adminToken, { status: 'active' });
    expect(unban.statusCode, unban.body).toBe(200);
    expect(await notificationsOf(bob.userId, 'system')).toHaveLength(beforeSystem + 1);

    // flag 关闭：即使偏好为关也不过滤（返回 true，既有行为不变）
    await setFlag('v11.notify_prefs', false);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'achievement_unlocked')).toBe(true);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'season_milestone')).toBe(true);
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'friend_joined')).toBe(true);
    await setFlag('v11.notify_prefs', true);
  });

  it('既有总开关 notify_opt_in 语义不变：关闭后即使分类偏好全开也不创建通知；偏好接口仍可读可改', async () => {
    await setFlag('v11.notify_prefs', true);
    await patchPrefs(erin.token, { taskEnabled: true, socialEnabled: true, seasonEnabled: true });
    const optOut = await call('PATCH', '/api/me/settings', erin.token, { notifyOptIn: false });
    expect(optOut.statusCode, optOut.body).toBe(200);
    expect(optOut.json().user.notifyOptIn).toBe(false);

    const bound = await loginTelegram(ctx, newProfile('erininv'), { ref: erin.inviteCode });
    expect(bound.body.inviteBinding.status).toBe('bound');
    expect(await notificationsOf(erin.userId, 'friend_joined')).toHaveLength(0);

    // notify_opt_in 关闭不影响偏好接口本身
    expect(await getPrefs(erin.token)).toEqual({
      taskEnabled: true,
      socialEnabled: true,
      seasonEnabled: true,
      systemEnabled: true,
    });
    expect((await patchPrefs(erin.token, { taskEnabled: false })).json().taskEnabled).toBe(false);

    // 重新打开 notify_opt_in 且分类偏好开 → 恢复创建
    expect((await call('PATCH', '/api/me/settings', erin.token, { notifyOptIn: true })).statusCode).toBe(200);
    await patchPrefs(erin.token, { taskEnabled: true });
    const bound2 = await loginTelegram(ctx, newProfile('erininv2'), { ref: erin.inviteCode });
    expect(bound2.body.inviteBinding.status).toBe('bound');
    expect(await notificationsOf(erin.userId, 'friend_joined')).toHaveLength(1);
  });

  it('再次关闭 flag：GET/PATCH 恢复 403 FEATURE_DISABLED', async () => {
    await setFlag('v11.notify_prefs', false);
    // bob 在封禁/解封后会话已吊销，此处用 carol 的有效会话验证 flag 门禁
    const get = await call('GET', '/api/me/notification-prefs', carol.token);
    expect(get.statusCode).toBe(403);
    assertErrorShape(get.json(), 'FEATURE_DISABLED');
    const patch = await patchPrefs(carol.token, { taskEnabled: true });
    expect(patch.statusCode).toBe(403);
    assertErrorShape(patch.json(), 'FEATURE_DISABLED');
    // 通知过滤也回到不生效
    expect(await isNotificationAllowed(ctx.bundle.db, bob.userId, 'achievement_unlocked')).toBe(true);
  });
});
