/**
 * V0.4 页面独立验收（M4-A02，隔离环境）：4010 端口 + artifacts/tmp-pglite-v04b + /tmp 内构建产物。
 * 不触碰线上 4000 / .pglite / dist / 功能开关。
 * 运行前先构建临时前端：
 *   pnpm --filter web exec vite build --outDir /tmp/v04-web-dist --emptyOutDir
 *   pnpm --filter admin exec vite build --outDir /tmp/v04-admin-dist --emptyOutDir
 * 运行：pnpm exec tsx scripts/v04-acceptance-browser.ts
 */
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { admins } from '@hash-play/database';
import { COSMETIC_ASSET_KEYS } from '@hash-play/shared-types';
import { createTestApp, makeInitData, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME } from '../tests/helpers';

const PORT = 4010;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_DIR = 'artifacts/tmp-pglite-v04b';
const OUT_DIR = 'docs/evidence/m4-a02';
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BANNED_RE = /提现|兑换现金|充值|下注|赔率|返佣/;

rmSync(DB_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });

const ctx = await createTestApp({
  PORT: String(PORT),
  HOST: '127.0.0.1',
  PGLITE_DIR: DB_DIR,
  WEB_DIST_DIR: '/tmp/v04-web-dist',
  ADMIN_DIST_DIR: '/tmp/v04-admin-dist',
});

let checks = 0;
const check = (cond: unknown, label: string) => {
  assert.ok(cond, `FAILED: ${label}`);
  checks += 1;
};
const eq = (actual: unknown, expected: unknown, label: string) => {
  assert.deepEqual(actual, expected, `FAILED: ${label} — got ${JSON.stringify(actual)}`);
  checks += 1;
};

interface CallResult {
  status: number;
  body: any;
}

async function call(method: string, path: string, token?: string, body?: object): Promise<CallResult> {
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

const profiles = {
  alice: { id: 970001, first_name: 'Alice', username: 'v04alice', language_code: 'zh' },
  bob: { id: 970002, first_name: 'Bob', username: 'v04bob', language_code: 'zh' },
};

async function login(profile: typeof profiles.alice, ref?: string) {
  const res = await call('POST', '/api/auth/telegram', undefined, {
    initData: makeInitData(profile),
    ...(ref ? { ref } : {}),
  });
  assert.equal(res.status, 200, `login failed: ${JSON.stringify(res.body)}`);
  return res.body as { token: string; user: { id: string; inviteCode: string } };
}

async function playOnce(token: string) {
  const commitment = await call('GET', '/api/games/commitment', token);
  assert.equal(commitment.status, 200, `commitment: ${JSON.stringify(commitment.body)}`);
  const res = await call('POST', '/api/games/parity/play', token, { option: 'even' });
  assert.equal(res.status, 200, `play: ${JSON.stringify(res.body)}`);
}

async function newWebContext(
  browser: Browser,
  profile: typeof profiles.alice,
  opts: { colorScheme: 'light' | 'dark'; viewport?: { width: number; height: number } },
): Promise<{ context: BrowserContext; page: Page; requests: string[] }> {
  const context = await browser.newContext({
    viewport: opts.viewport ?? { width: 390, height: 844 },
    colorScheme: opts.colorScheme,
  });
  await context.route('https://telegram.org/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }),
  );
  const initData = makeInitData(profile);
  await context.addInitScript({
    content: `window.Telegram = { WebApp: {
      initData: ${JSON.stringify(initData)},
      initDataUnsafe: { user: ${JSON.stringify(profile)} },
      colorScheme: ${JSON.stringify(opts.colorScheme)},
      version: '7.0',
      platform: 'web',
      ready: function () {},
      expand: function () {},
      setHeaderColor: function () {},
      setBackgroundColor: function () {},
      HapticFeedback: { impactOccurred: function () {}, notificationOccurred: function () {} }
    } };`,
  });
  const page = await context.newPage();
  const requests: string[] = [];
  page.on('request', (req) => requests.push(new URL(req.url()).pathname));
  return { context, page, requests };
}

function attachErrorTrackers(page: Page) {
  const consoleErrors: string[] = [];
  const failedResponses: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(String(error)));
  page.on('response', (res) => {
    if (res.status() >= 400) failedResponses.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  return { consoleErrors, failedResponses };
}

function assertNoUnexpectedErrors(
  label: string,
  consoleErrors: string[],
  failedResponses: string[],
) {
  const realConsole = consoleErrors.filter((text) => !/Failed to load resource/.test(text));
  check(realConsole.length === 0, `${label}: 控制台无页面错误（${realConsole.join(' | ')}）`);
  const allowed = (entry: string) =>
    entry.endsWith('/favicon.ico') || entry.startsWith('404 /api/auth/dev');
  check(
    failedResponses.every(allowed),
    `${label}: 无意外失败请求（${failedResponses.join(' | ')}）`,
  );
}

let browser: Browser | null = null;

try {
  await ctx.bundle.app.listen({ host: '127.0.0.1', port: PORT });
  check((await call('GET', '/api/health')).status === 200, 'health 200');

  // ---------- 准备管理员与测试用户 ----------
  const rootLogin = await call('POST', '/api/admin/login', undefined, {
    username: TEST_ADMIN_USERNAME,
    password: TEST_ADMIN_PASSWORD,
  });
  check(rootLogin.status === 200, 'root admin login');
  const adminToken = rootLogin.body.token as string;
  const adminInfo = rootLogin.body.admin as { id: string; username: string; role: string };
  const [rootRow] = await ctx.bundle.db.select().from(admins).limit(1);
  await ctx.bundle.db.insert(admins).values({
    username: 'v04_viewer',
    passwordHash: rootRow!.passwordHash,
    role: 'viewer',
  });
  const viewerLogin = await call('POST', '/api/admin/login', undefined, {
    username: 'v04_viewer',
    password: TEST_ADMIN_PASSWORD,
  });
  check(viewerLogin.status === 200, 'viewer admin login');
  const viewerToken = viewerLogin.body.token as string;
  const viewerInfo = viewerLogin.body.admin as { id: string; username: string; role: string };

  const alice = await login(profiles.alice);
  const bob = await login(profiles.bob, alice.user.inviteCode);
  await playOnce(alice.token);
  const adjust = await call('POST', '/api/admin/points/adjust', adminToken, {
    userId: alice.user.id,
    currency: 'HP',
    delta: 120,
    reason: 'admin_adjust',
  });
  check(adjust.status === 200, 'admin grant 120 HP to Alice');

  // ---------- 1. Flag 关闭态安全隔离（API） ----------
  for (const path of ['/api/achievements', '/api/cosmetics', '/api/rewards', '/api/rewards/history']) {
    const res = await call('GET', path, alice.token);
    check(res.status === 403 && res.body.code === 'FEATURE_DISABLED', `flag off ${path} 403 FEATURE_DISABLED`);
  }
  const meOff = await call('GET', '/api/me', alice.token);
  check(meOff.status === 200, 'flag off /api/me 200');
  eq(meOff.body.cosmetics, { avatar: null, frame: null, badge: null }, 'flag off /api/me cosmetics null');

  // 管理端列表不受业务 flag 门禁
  eq((await call('GET', '/api/admin/achievements', adminToken)).body.items.length, 7, 'admin achievements 7');
  eq((await call('GET', '/api/admin/cosmetics', adminToken)).body.items.length, 14, 'admin cosmetics 14');
  eq((await call('GET', '/api/admin/rewards', adminToken)).body.items.length, 4, 'admin rewards 4');
  const adminRedemptionsOff = await call(
    'GET',
    '/api/admin/rewards/redemptions?page=1&pageSize=20',
    adminToken,
  );
  check(adminRedemptionsOff.status === 200, 'admin redemptions list 200 with flags off');
  check(!JSON.stringify(adminRedemptionsOff.body).includes('telegramId'), 'admin redemptions no telegramId');

  const viewerDeny = await call('PATCH', '/api/admin/achievements/first_round', viewerToken, { enabled: false });
  check(viewerDeny.status === 403 && viewerDeny.body.code === 'ADMIN_FORBIDDEN', 'viewer write 403 ADMIN_FORBIDDEN');

  // rewards 未批准时开启被拒绝
  const unapproved = await call('PATCH', '/api/admin/features/v04.rewards', adminToken, { enabled: true });
  check(
    unapproved.status === 403 && unapproved.body.code === 'FEATURE_APPROVAL_REQUIRED',
    'rewards unapproved enable -> 403 FEATURE_APPROVAL_REQUIRED',
  );

  browser = await chromium.launch({ executablePath: CHROME, headless: true });

  // ---------- 2. Flag 关闭态浏览器隔离 ----------
  const light = await newWebContext(browser, profiles.alice, { colorScheme: 'light' });
  const lightErrors = attachErrorTrackers(light.page);
  await light.page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await light.page.waitForSelector('[data-testid="platform-user-id"]', { timeout: 15000 });
  const navOff = await light.page.locator('nav[aria-label="首页"] a').allInnerTexts();
  check(
    navOff.map((t) => t.trim()).join(',') === '首页,分享,好友,我的',
    `flag off 导航仅 4 项（实际 ${navOff.map((t) => t.trim()).join(',')}）`,
  );
  await light.page.goto(`${BASE}/achievements`, { waitUntil: 'networkidle' });
  await light.page.waitForSelector('text=该功能暂未开放', { timeout: 15000 });
  await light.page.goto(`${BASE}/rewards`, { waitUntil: 'networkidle' });
  await light.page.waitForSelector('text=该功能暂未开放', { timeout: 15000 });
  await light.page.goto(`${BASE}/me`, { waitUntil: 'networkidle' });
  await light.page.waitForSelector('text=个人设置', { timeout: 15000 });
  check((await light.page.locator('[data-testid="me-cosmetics"]').count()) === 0, 'flag off /me 不渲染装饰区');
  const flagOffRequests = light.requests.filter((p) =>
    ['/api/achievements', '/api/cosmetics', '/api/rewards'].some((prefix) => p.startsWith(prefix)),
  );
  eq(flagOffRequests, [], 'flag off 浏览器零业务请求');
  await light.page.screenshot({ path: `${OUT_DIR}/web-me-flag-off-390.png`, fullPage: true });

  // ---------- 3. 开启 V0.4 开关（仅隔离库） ----------
  for (const key of ['v04.achievements', 'v04.cosmetics']) {
    const res = await call('PATCH', `/api/admin/features/${key}`, adminToken, { enabled: true });
    check(res.status === 200 && res.body.feature.enabled === true, `enable ${key}`);
  }
  const approve = await call('POST', '/api/admin/features/v04.rewards/approve', adminToken, {});
  check(approve.status === 200, 'approve v04.rewards');
  const enableRewards = await call('PATCH', '/api/admin/features/v04.rewards', adminToken, { enabled: true });
  check(enableRewards.status === 200 && enableRewards.body.feature.enabled === true, 'enable v04.rewards');

  // 准备装饰拥有数据：Alice 发默认头像/青铜框，Bob 发新星头像并佩戴
  for (const [userId, cosmeticCode] of [
    [alice.user.id, 'avatar_default'],
    [alice.user.id, 'frame_bronze'],
    [bob.user.id, 'avatar_nova'],
  ] as const) {
    const res = await call('POST', `/api/admin/users/${userId}/cosmetics`, adminToken, { cosmeticCode });
    check(res.status === 200, `grant ${cosmeticCode}`);
  }
  const bobEquip = await call('PATCH', '/api/me/cosmetics', bob.token, { avatar: 'avatar_nova' });
  check(bobEquip.status === 200 && bobEquip.body.equipped.avatar === 'avatar_nova', 'Bob equip avatar_nova');

  // ---------- 4. 成就页（真实浏览器） ----------
  await light.page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await light.page.waitForSelector('[data-testid="platform-user-id"]', { timeout: 15000 });
  const navOn = await light.page.locator('nav[aria-label="首页"] a').allInnerTexts();
  check(
    navOn.map((t) => t.trim()).join(',') === '首页,分享,好友,成就,权益,我的',
    `flag on 导航含成就/权益（实际 ${navOn.map((t) => t.trim()).join(',')}）`,
  );
  await light.page.goto(`${BASE}/achievements`, { waitUntil: 'networkidle' });
  await light.page.waitForSelector('[data-testid="achievement-first_round"]', { timeout: 15000 });
  const pointsBefore = await call('GET', '/api/points/me', alice.token);
  const hpBefore = pointsBefore.body.hp as number;
  const achievementRow = light.page.locator('[data-testid="achievement-first_round"]');
  check((await achievementRow.innerText()).includes('首次挑战'), '成就页显示首次挑战');
  check((await achievementRow.innerText()).includes('+5 HP · +10 XP'), '成就页显示奖励 HP/XP');
  check((await achievementRow.innerText()).includes('进度 1/1'), '成就页显示真实进度 1/1');
  await achievementRow.getByRole('button', { name: '领取' }).click();
  await light.page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="achievement-status-first_round"]')
        ?.textContent?.includes('已领取') === true,
    undefined,
    { timeout: 15000 },
  );
  await light.page.waitForFunction(
    (before) => {
      const section = [...document.querySelectorAll('section')].find((s) =>
        s.textContent?.includes('成长等级'),
      );
      const match = section?.textContent?.match(/(\d+)\s*HP/);
      return Boolean(match && Number(match[1]) > before);
    },
    hpBefore,
    { timeout: 15000 },
  );
  const pointsAfterClaim = await call('GET', '/api/points/me', alice.token);
  eq(pointsAfterClaim.body.hp, hpBefore + 5, '领取成就后 HP +5');
  const achievementsApi = await call('GET', '/api/achievements', alice.token);
  check(
    achievementsApi.body.items.find((i: any) => i.code === 'first_round').claimed === true,
    'API 成就已领取',
  );
  await light.page.screenshot({ path: `${OUT_DIR}/web-achievements-390.png`, fullPage: true });

  // ---------- 5. 装饰展示/佩戴 + 好友脱敏装饰 ----------
  await light.page.goto(`${BASE}/me`, { waitUntil: 'networkidle' });
  await light.page.waitForSelector('[data-testid="me-cosmetics"]', { timeout: 15000 });
  await light.page.waitForSelector('[data-testid="cosmetic-option-avatar-avatar_default"]', { timeout: 15000 });
  const cosmeticsHtml = await light.page.locator('[data-testid="me-cosmetics"]').innerHTML();
  check(!cosmeticsHtml.includes('<img'), '装饰区无 img 标签');
  check(!/https?:\/\//.test(cosmeticsHtml), '装饰区无外部 URL');
  check(
    (await light.page.locator('[data-testid="cosmetic-option-avatar-avatar_pixel"]').isDisabled()) === true,
    '未拥有 avatar_pixel 不可选',
  );
  await light.page.locator('[data-testid="cosmetic-option-avatar-avatar_default"]').click();
  await light.page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="cosmetic-equipped-avatar"]')
        ?.textContent?.includes('默认头像') === true,
    undefined,
    { timeout: 15000 },
  );
  await light.page.locator('[data-testid="cosmetic-option-frame-frame_bronze"]').click();
  await light.page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="cosmetic-equipped-frame"]')
        ?.textContent?.includes('青铜头像框') === true,
    undefined,
    { timeout: 15000 },
  );
  await light.page.locator('[data-testid="cosmetic-option-badge-badge_first_challenge"]').click();
  await light.page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="cosmetic-equipped-badge"]')
        ?.textContent?.includes('初次挑战徽章') === true,
    undefined,
    { timeout: 15000 },
  );
  const aliceCosmetics = await call('GET', '/api/cosmetics', alice.token);
  eq(
    aliceCosmetics.body.equipped,
    { avatar: 'avatar_default', frame: 'frame_bronze', badge: 'badge_first_challenge' },
    '佩戴写入 /api/cosmetics',
  );
  const badAsset = await call('PATCH', '/api/me/cosmetics', alice.token, {
    avatar: 'https://evil.example/a.png',
  });
  check(badAsset.status === 400 && badAsset.body.code === 'VALIDATION_ERROR', '外部 URL 佩戴被拒绝');
  const unowned = await call('PATCH', '/api/me/cosmetics', alice.token, { avatar: 'avatar_nova' });
  check(unowned.status === 403 && unowned.body.code === 'COSMETIC_NOT_OWNED', '未拥有佩戴 403 COSMETIC_NOT_OWNED');
  await light.page.screenshot({ path: `${OUT_DIR}/web-me-cosmetics-390.png`, fullPage: true });

  await light.page.goto(`${BASE}/friends`, { waitUntil: 'networkidle' });
  await light.page.waitForSelector('[data-testid="friend-cosmetics"]', { timeout: 15000 });
  const friendCosmeticsText = await light.page.locator('[data-testid="friend-cosmetics"]').innerText();
  check(friendCosmeticsText.includes('avatar_nova'), '好友列表展示脱敏装饰键 avatar_nova');
  const invitesApi = await call('GET', '/api/invites?page=1&pageSize=20', alice.token);
  const invitesJson = JSON.stringify(invitesApi.body);
  check(!/telegramId|telegram_id/.test(invitesJson), '/api/invites 不含 telegramId');
  check(!/telegramId|telegram_id/.test(await light.page.locator('body').innerText()), '好友页文本不含 telegramId');

  // ---------- 6. 内部权益商城与记录 ----------
  await light.page.goto(`${BASE}/rewards`, { waitUntil: 'networkidle' });
  await light.page.waitForSelector('[data-testid="rewards-list"]', { timeout: 15000 });
  const nonCashText = await light.page.locator('[data-testid="rewards-noncash-notice"]').innerText();
  eq(nonCashText.trim(), '平台内非现金虚拟权益，不可交易/不可退换现金', '非现金声明原文');
  check(!BANNED_RE.test(await light.page.locator('body').innerText()), '商城页无禁词');
  const pointsBeforeRedeem = await call('GET', '/api/points/me', alice.token);
  const rewardRow = light.page.locator('[data-testid="reward-reward_avatar_nova"]');
  await rewardRow.getByRole('button', { name: '兑换' }).click();
  const dialog = light.page.getByRole('dialog');
  await dialog.waitFor({ timeout: 15000 });
  check((await dialog.innerText()).includes('确认兑换该权益？'), '兑换二次确认弹窗');
  const redeemCallsBefore = light.requests.filter((p) => p === '/api/rewards/reward_avatar_nova/redeem').length;
  await dialog.getByRole('button', { name: '取消' }).click();
  await dialog.waitFor({ state: 'detached', timeout: 15000 });
  await light.page.waitForTimeout(300);
  eq(
    light.requests.filter((p) => p === '/api/rewards/reward_avatar_nova/redeem').length,
    redeemCallsBefore,
    '取消兑换不发 POST',
  );
  await rewardRow.getByRole('button', { name: '兑换' }).click();
  const dialog2 = light.page.getByRole('dialog');
  await dialog2.waitFor({ timeout: 15000 });
  await dialog2.getByRole('button', { name: '确认兑换' }).click();
  await light.page.waitForSelector('[data-testid="rewards-notice"]', { timeout: 15000 });
  check(
    (await light.page.locator('[data-testid="rewards-notice"]').innerText()).includes('兑换成功'),
    '兑换成功提示',
  );
  await light.page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="reward-reward_avatar_nova"]')
        ?.textContent?.includes('已兑 1 次') === true,
    undefined,
    { timeout: 15000 },
  );
  const pointsAfterRedeem = await call('GET', '/api/points/me', alice.token);
  eq(pointsAfterRedeem.body.hp, pointsBeforeRedeem.body.hp - 20, '兑换扣 20 HP');
  const cosmeticsAfterRedeem = await call('GET', '/api/cosmetics', alice.token);
  check(
    cosmeticsAfterRedeem.body.owned.some((item: any) => item.code === 'avatar_nova'),
    '兑换后拥有 avatar_nova',
  );

  // 幂等重试：同 key 重放不重复扣 HP
  const firstRedeem = await call('POST', '/api/rewards/reward_frame_bronze/redeem', alice.token, {
    idempotencyKey: 'accept-reward-retry-1',
  });
  check(firstRedeem.status === 200 && firstRedeem.body.replayed === false, '首次兑换 frame_bronze');
  const hpAfterFirst = firstRedeem.body.points.hp as number;
  const retryRedeem = await call('POST', '/api/rewards/reward_frame_bronze/redeem', alice.token, {
    idempotencyKey: 'accept-reward-retry-1',
  });
  check(retryRedeem.status === 200 && retryRedeem.body.replayed === true, '同 key 重试 replayed=true');
  eq(retryRedeem.body.points.hp, hpAfterFirst, 'replayed 不重复扣 HP');
  eq(retryRedeem.body.redemption.id, firstRedeem.body.redemption.id, 'replayed 返回同一条记录');

  await light.page.getByRole('link', { name: '兑换记录' }).click();
  await light.page.waitForURL('**/rewards/history', { timeout: 15000 });
  await light.page.waitForSelector('[data-testid="rewards-history-list"]', { timeout: 15000 });
  const historyText = await light.page.locator('[data-testid="rewards-history-list"]').innerText();
  check(historyText.includes('reward_avatar_nova') && historyText.includes('20 HP'), '兑换记录展示真实记录');
  const historyApi = await call('GET', '/api/rewards/history?page=1&pageSize=20', alice.token);
  check(historyApi.status === 200 && historyApi.body.total >= 2, 'history 接口总数 >= 2');
  await light.page.screenshot({ path: `${OUT_DIR}/web-rewards-history-390.png`, fullPage: true });
  await light.page.goto(`${BASE}/rewards`, { waitUntil: 'networkidle' });
  await light.page.waitForSelector('[data-testid="rewards-list"]', { timeout: 15000 });
  await light.page.screenshot({ path: `${OUT_DIR}/web-rewards-390.png`, fullPage: true });
  assertNoUnexpectedErrors('web light', lightErrors.consoleErrors, lightErrors.failedResponses);

  // ---------- 7. 管理后台页面（super_admin + viewer 只读） ----------
  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await adminContext.addInitScript({
    content: `window.sessionStorage.setItem('hp_admin_token', ${JSON.stringify(adminToken)});
      window.sessionStorage.setItem('hp_admin_info', ${JSON.stringify(JSON.stringify(adminInfo))});`,
  });
  const adminPage = await adminContext.newPage();
  const adminErrors = attachErrorTrackers(adminPage);
  await adminPage.goto(`${BASE}/admin/achievements`, { waitUntil: 'networkidle' });
  await adminPage.waitForSelector('[data-testid="achievement-row-first_round"]', { timeout: 15000 });
  await adminPage
    .locator('[data-testid="achievement-row-first_round"]')
    .getByRole('button', { name: '停用' })
    .click();
  const achDialog = adminPage.getByRole('dialog');
  await achDialog.waitFor({ timeout: 15000 });
  await achDialog.getByRole('button', { name: '取消' }).click();
  await achDialog.waitFor({ state: 'detached', timeout: 15000 });
  check(
    (await adminPage.locator('[data-testid="achievement-row-first_round"]').innerText()).includes('已启用'),
    '取消停用不改变状态',
  );
  await adminPage
    .locator('[data-testid="achievement-row-first_round"]')
    .getByRole('button', { name: '停用' })
    .click();
  await adminPage.getByRole('dialog').getByRole('button', { name: '确认停用' }).click();
  await adminPage.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="achievement-row-first_round"]')
        ?.textContent?.includes('已停用') === true,
    undefined,
    { timeout: 15000 },
  );
  await adminPage
    .locator('[data-testid="achievement-row-first_round"]')
    .getByRole('button', { name: '启用' })
    .click();
  await adminPage.getByRole('dialog').getByRole('button', { name: '确认启用' }).click();
  await adminPage.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="achievement-row-first_round"]')
        ?.textContent?.includes('已启用') === true,
    undefined,
    { timeout: 15000 },
  );

  await adminPage.goto(`${BASE}/admin/cosmetics`, { waitUntil: 'networkidle' });
  await adminPage.waitForSelector('[data-testid="cosmetic-row-avatar_default"]', { timeout: 15000 });
  const assetOptions = await adminPage.locator('#cosmetic-asset-key option').evaluateAll((options) =>
    options.map((option) => (option as HTMLOptionElement).value),
  );
  eq(assetOptions, [...COSMETIC_ASSET_KEYS.avatar], '后台装饰 assetKey 下拉仅白名单');

  await adminPage.goto(`${BASE}/admin/rewards`, { waitUntil: 'networkidle' });
  await adminPage.waitForSelector('[data-testid="reward-row-reward_avatar_nova"]', { timeout: 15000 });
  await adminPage.waitForSelector('[data-testid^="redemption-row-"]', { timeout: 15000 });
  const adminRewardsText = await adminPage.locator('body').innerText();
  check(adminRewardsText.includes('reward_avatar_nova'), '后台权益页展示兑换记录');
  check(!/telegramId|telegram_id/.test(adminRewardsText), '后台权益页不含 telegramId');
  check(!BANNED_RE.test(adminRewardsText), '后台权益页无禁词');
  await adminPage.screenshot({ path: `${OUT_DIR}/admin-rewards.png`, fullPage: true });
  assertNoUnexpectedErrors('admin super_admin', adminErrors.consoleErrors, adminErrors.failedResponses);

  // viewer 只读：零写请求、无写控件
  const viewerContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await viewerContext.addInitScript({
    content: `window.sessionStorage.setItem('hp_admin_token', ${JSON.stringify(viewerToken)});
      window.sessionStorage.setItem('hp_admin_info', ${JSON.stringify(JSON.stringify(viewerInfo))});`,
  });
  const viewerPage = await viewerContext.newPage();
  const viewerWrites: string[] = [];
  viewerPage.on('request', (req) => {
    if (req.method() !== 'GET') viewerWrites.push(`${req.method()} ${new URL(req.url()).pathname}`);
  });
  const viewerErrors = attachErrorTrackers(viewerPage);
  await viewerPage.goto(`${BASE}/admin/achievements`, { waitUntil: 'networkidle' });
  await viewerPage.waitForSelector('[data-testid="achievements-readonly-notice"]', { timeout: 15000 });
  check(
    (await viewerPage.locator('[data-testid="achievement-row-first_round"] button').count()) === 0,
    'viewer 成就页无写控件',
  );
  await viewerPage.goto(`${BASE}/admin/cosmetics`, { waitUntil: 'networkidle' });
  await viewerPage.waitForSelector('[data-testid="cosmetics-readonly-notice"]', { timeout: 15000 });
  check((await viewerPage.getByRole('button', { name: '创建装饰' }).count()) === 0, 'viewer 装饰页无创建按钮');
  await viewerPage.goto(`${BASE}/admin/rewards`, { waitUntil: 'networkidle' });
  await viewerPage.waitForSelector('[data-testid="rewards-readonly-notice"]', { timeout: 15000 });
  check(
    (await viewerPage.getByRole('button', { name: '创建内部权益' }).count()) === 0,
    'viewer 权益页无创建按钮',
  );
  eq(viewerWrites, [], 'viewer 全程零写请求');
  assertNoUnexpectedErrors('admin viewer', viewerErrors.consoleErrors, viewerErrors.failedResponses);

  // ---------- 8. 深色窄屏（390×844）无横向溢出 ----------
  const dark = await newWebContext(browser, profiles.alice, { colorScheme: 'dark' });
  const darkErrors = attachErrorTrackers(dark.page);
  await dark.page.goto(`${BASE}/achievements`, { waitUntil: 'networkidle' });
  await dark.page.waitForSelector('[data-testid="achievements-list"]', { timeout: 15000 });
  check(
    await dark.page.evaluate(() => document.documentElement.classList.contains('dark')),
    '深色模式生效（achievements）',
  );
  check(
    (await dark.page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )) <= 1,
    '深色 achievements 390 宽无横向溢出',
  );
  await dark.page.screenshot({ path: `${OUT_DIR}/web-achievements-dark-390.png`, fullPage: true });
  await dark.page.goto(`${BASE}/me`, { waitUntil: 'networkidle' });
  await dark.page.waitForSelector('[data-testid="me-cosmetics"]', { timeout: 15000 });
  await dark.page.waitForSelector('[data-testid="cosmetic-option-avatar-avatar_default"]', { timeout: 15000 });
  check(
    (await dark.page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )) <= 1,
    '深色 /me 390 宽无横向溢出',
  );
  await dark.page.screenshot({ path: `${OUT_DIR}/web-me-cosmetics-dark-390.png`, fullPage: true });
  await dark.page.goto(`${BASE}/rewards`, { waitUntil: 'networkidle' });
  await dark.page.waitForSelector('[data-testid="rewards-list"]', { timeout: 15000 });
  check(
    (await dark.page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )) <= 1,
    '深色 rewards 390 宽无横向溢出',
  );
  check(
    (await dark.page.locator('[data-testid="rewards-noncash-notice"]').innerText()).includes(
      '不可退换现金',
    ),
    '深色 rewards 仍显示非现金声明',
  );
  await dark.page.screenshot({ path: `${OUT_DIR}/web-rewards-dark-390.png`, fullPage: true });
  assertNoUnexpectedErrors('web dark', darkErrors.consoleErrors, darkErrors.failedResponses);

  console.log(
    JSON.stringify(
      {
        result: 'PASS',
        checks,
        port: PORT,
        dbDir: DB_DIR,
        screenshots: [
          'web-me-flag-off-390.png',
          'web-achievements-390.png',
          'web-me-cosmetics-390.png',
          'web-rewards-390.png',
          'web-rewards-history-390.png',
          'admin-rewards.png',
          'web-achievements-dark-390.png',
          'web-me-cosmetics-dark-390.png',
          'web-rewards-dark-390.png',
        ],
      },
      null,
      2,
    ),
  );
} finally {
  await browser?.close();
  await ctx.close();
  console.log('Temporary browser, API and isolated PGlite closed.');
}
