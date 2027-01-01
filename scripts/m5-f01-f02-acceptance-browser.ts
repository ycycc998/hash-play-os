/**
 * M5-F01 / M5-F02 真实浏览器复核（隔离环境）：4010 端口 + artifacts/tmp-pglite-m5f1 + /tmp 内临时构建产物。
 * 不触碰线上 4000 / .pglite / .env / dist / 线上功能开关。
 * 运行前先构建临时前端：
 *   pnpm --filter web exec vite build --outDir /tmp/hash-m5f1-web-dist --emptyOutDir
 *   pnpm --filter admin exec vite build --outDir /tmp/hash-m5f1-admin-dist --emptyOutDir
 * 运行：pnpm exec tsx scripts/m5-f01-f02-acceptance-browser.ts
 */
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { createTestApp, makeInitData, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME } from '../tests/helpers';

const PORT = 4010;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_DIR = 'artifacts/tmp-pglite-m5f1';
const SHOTS = 'docs/evidence/m5-f01-f02';
const WEB_DIST = '/tmp/hash-m5f1-web-dist';
const ADMIN_DIST = '/tmp/hash-m5f1-admin-dist';
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const VIEWPORT = { width: 390, height: 844 };
const BANNED_RE = /提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/;
const BANNED_EN_RE = /\b(odds|bet|betting|wager|stake|deposit|withdraw|prize|jackpot|bonus)\b/i;

rmSync(DB_DIR, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });

const ctx = await createTestApp({
  PORT: String(PORT),
  HOST: '127.0.0.1',
  PGLITE_DIR: DB_DIR,
  WEB_DIST_DIR: WEB_DIST,
  ADMIN_DIST_DIR: ADMIN_DIST,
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
  alice: { id: 981001, first_name: 'Alice', username: 'm5alice', language_code: 'zh' },
  english: { id: 981002, first_name: 'Eve', username: 'm5eve', language_code: 'en' },
};

async function login(profile: typeof profiles.alice) {
  const res = await call('POST', '/api/auth/telegram', undefined, {
    initData: makeInitData(profile),
  });
  assert.equal(res.status, 200, `login failed: ${JSON.stringify(res.body)}`);
  return res.body as { token: string; user: { id: string; inviteCode: string } };
}

async function newWebContext(
  browser: Browser,
  profile: typeof profiles.alice,
  colorScheme: 'light' | 'dark',
): Promise<{ context: BrowserContext; page: Page; requests: string[] }> {
  const context = await browser.newContext({ viewport: VIEWPORT, colorScheme });
  await context.route('https://telegram.org/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }),
  );
  const initData = makeInitData(profile);
  const telegramStub = `window.Telegram = { WebView: { postEvent: function () {} }, WebApp: {
      initData: ${JSON.stringify(initData)},
      initDataUnsafe: { user: ${JSON.stringify(profile)} },
      colorScheme: ${JSON.stringify(colorScheme)},
      version: '7.0',
      platform: 'web',
      ready: function () {},
      expand: function () {},
      setHeaderColor: function () {},
      setBackgroundColor: function () {},
      onEvent: function () {},
      offEvent: function () {},
      openTelegramLink: function () {},
      openLink: function () {},
      HapticFeedback: { impactOccurred: function () {}, notificationOccurred: function () {} }
    } };`;
  // 用带 initData 的 SDK stub 替换官方 telegram-web-app.js（官方脚本会覆盖 window.Telegram 且不带 initData）
  await context.route('**/telegram-web-app.js', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: telegramStub }),
  );
  await context.addInitScript({ content: telegramStub });
  const page = await context.newPage();
  const requests: string[] = [];
  page.on('request', (req) => requests.push(new URL(req.url()).pathname));
  return { context, page, requests };
}

async function newAdminContext(
  browser: Browser,
  opts: { colorScheme: 'light' | 'dark'; token: string; admin: { id: string; username: string; role: string }; viewport: { width: number; height: number } },
): Promise<{ context: BrowserContext; page: Page; requests: string[] }> {
  const context = await browser.newContext({ viewport: opts.viewport, colorScheme: opts.colorScheme });
  await context.addInitScript({
    content: `window.sessionStorage.setItem('hp_admin_token', ${JSON.stringify(opts.token)});
      window.sessionStorage.setItem('hp_admin_info', ${JSON.stringify(JSON.stringify(opts.admin))});`,
  });
  const page = await context.newPage();
  const requests: string[] = [];
  page.on('request', (req) => requests.push(`${req.method()} ${new URL(req.url()).pathname}`));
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

function assertNoUnexpectedErrors(label: string, consoleErrors: string[], failedResponses: string[]) {
  const realConsole = consoleErrors.filter((text) => !/Failed to load resource/.test(text));
  check(realConsole.length === 0, `${label}: 控制台无页面错误（${realConsole.join(' | ')}）`);
  check(
    failedResponses.every(
      (entry) => entry.endsWith('/favicon.ico') || entry === '404 /api/auth/dev',
    ),
    `${label}: 无意外失败请求（${failedResponses.join(' | ')}）`,
  );
}

async function overflowPx(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function bodyText(page: Page): Promise<string> {
  return page.evaluate(() => document.body.innerText);
}

async function assertNoOverflow(page: Page, label: string) {
  const diff = await overflowPx(page);
  check(diff <= 1, `${label}: 无横向溢出（scrollWidth-clientWidth=${diff}）`);
}

async function assertBannedClean(page: Page, label: string) {
  const text = await bodyText(page);
  check(!BANNED_RE.test(text), `${label}: 页面可见文本无中文禁词`);
  check(!BANNED_EN_RE.test(text), `${label}: 页面可见文本无英文禁词`);
}

let browser: Browser | null = null;
const screenshots: string[] = [];

try {
  await ctx.bundle.app.listen({ host: '127.0.0.1', port: PORT });
  check((await call('GET', '/api/health')).status === 200, 'health 200');

  // ---------- 准备管理员与用户 ----------
  const rootLogin = await call('POST', '/api/admin/login', undefined, {
    username: TEST_ADMIN_USERNAME,
    password: TEST_ADMIN_PASSWORD,
  });
  check(rootLogin.status === 200, 'root admin login');
  const adminToken = rootLogin.body.token as string;
  const adminInfo = rootLogin.body.admin as { id: string; username: string; role: string };
  check(adminInfo.role === 'super_admin', 'root admin role is super_admin');

  const alice = await login(profiles.alice);
  const english = await login(profiles.english);

  // ---------- 1. 默认关闭态（API 事实） ----------
  const flagsOffRes = await call('GET', '/api/features', alice.token);
  for (const key of ['v11.seasons', 'v11.streak']) {
    eq(
      flagsOffRes.body.items.find((item: any) => item.key === key)?.enabled,
      false,
      `默认 ${key} 关闭`,
    );
  }
  eq((await call('GET', '/api/seasons/current', alice.token)).status, 403, 'flag 关 /api/seasons/current 403');
  eq((await call('GET', '/api/seasons/current', alice.token)).body.code, 'FEATURE_DISABLED', 'flag 关错误码 FEATURE_DISABLED');
  eq((await call('GET', '/api/streak', alice.token)).status, 403, 'flag 关 /api/streak 403');

  browser = await chromium.launch({ executablePath: CHROME, headless: true });

  // ---------- 2. Flag 关闭态：零入口零请求 + 直链 /season 未开放说明 ----------
  const offCtx = await newWebContext(browser, profiles.alice, 'light');
  const offErrors = attachErrorTrackers(offCtx.page);
  await offCtx.page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await offCtx.page.waitForSelector('[data-testid="growth-card"]', { timeout: 15000 });
  check((await offCtx.page.locator('[data-testid="home-season-link"]').count()) === 0, 'flag 关首页无赛季入口');
  check((await offCtx.page.locator('[data-testid="streak-capsule"]').count()) === 0, 'flag 关首页无连签胶囊');
  const offHomeRequests = [...offCtx.requests];
  check(!offHomeRequests.includes('/api/seasons/current'), 'flag 关首页不请求赛季接口');
  check(!offHomeRequests.includes('/api/streak'), 'flag 关首页不请求连签接口');
  await assertNoOverflow(offCtx.page, 'flag 关首页');

  await offCtx.page.goto(`${BASE}/season`, { waitUntil: 'networkidle' });
  await offCtx.page.waitForFunction(
    () => document.body.innerText.includes('该功能暂未开放'),
    undefined,
    { timeout: 15000 },
  );
  check((await offCtx.page.locator('[data-testid="season-unavailable"]').count()) === 1, 'flag 关 /season 显示未开放说明');
  check(!offCtx.requests.includes('/api/seasons/current'), 'flag 关直链 /season 零业务请求');
  check(!offCtx.requests.includes('/api/streak'), 'flag 关直链 /season 不请求连签');
  await assertNoOverflow(offCtx.page, 'flag 关 /season');
  await assertBannedClean(offCtx.page, 'flag 关 /season');
  assertNoUnexpectedErrors('web flag off', offErrors.consoleErrors, offErrors.failedResponses);
  await offCtx.context.close();

  // ---------- 3. 仅在隔离库开启 v11 开关并准备进行中赛季 ----------
  for (const key of ['v11.seasons', 'v11.streak']) {
    const flagRes = await call('PATCH', `/api/admin/features/${key}`, adminToken, { enabled: true });
    check(
      flagRes.status === 200 && flagRes.body.feature.enabled === true,
      `隔离库启用 ${key}（${flagRes.status} ${JSON.stringify(flagRes.body)}）`,
    );
  }

  const adminSeasons = await call('GET', '/api/admin/seasons?page=1&pageSize=20', adminToken);
  check(adminSeasons.status === 200, 'GET /api/admin/seasons 200');
  const seeded = adminSeasons.body.items.find((item: any) => item.code === 'v11_s1_free');
  check(Boolean(seeded), '迁移 0021 种子赛季 v11_s1_free 存在');
  const now = Date.now();
  const startsAt = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const endsAt = new Date(now + 13 * 24 * 60 * 60 * 1000).toISOString();
  const patchRes = await call('PATCH', `/api/admin/seasons/${seeded.id}`, adminToken, { startsAt, endsAt });
  check(patchRes.status === 200 && patchRes.body.season.status === 'draft', '隔离库调整种子赛季窗口（草稿）');
  const publishRes = await call('POST', `/api/admin/seasons/${seeded.id}/publish`, adminToken, {});
  check(publishRes.status === 200 && publishRes.body.season.status === 'active', '隔离库发布种子赛季');

  // alice 完成 5 次免费挑战，使 s_play_5（目标 5）达标可领
  for (let i = 0; i < 5; i += 1) {
    const commitment = await call('GET', '/api/games/commitment', alice.token);
    check(commitment.status === 200, `获取承诺 #${i + 1}`);
    const playRes = await call('POST', '/api/games/parity/play', alice.token, {
      option: 'even',
      idempotencyKey: `m5f1-${i}`,
      commitmentHash: commitment.body.serverSeedHash,
    });
    check(
      playRes.status === 200,
      `alice 免费挑战 #${i + 1} 结算成功（${playRes.status} ${JSON.stringify(playRes.body)}）`,
    );
  }
  const currentBefore = await call('GET', '/api/seasons/current', alice.token);
  check(currentBefore.status === 200, 'GET /api/seasons/current 200');
  eq(currentBefore.body.season.code, 'v11_s1_free', '当前赛季为 v11_s1_free');
  eq(currentBefore.body.season.effectiveStatus, 'active', '当前赛季 effectiveStatus=active');
  eq(currentBefore.body.tasks.length, 7, '赛季任务 7 条');
  const playTask = currentBefore.body.tasks.find((task: any) => task.code === 's_play_5');
  eq(playTask.claimable, true, 's_play_5 达标可领');
  eq(playTask.progress, 5, 's_play_5 真实进度 5');

  // ---------- 4. Web 浅色 390×844：首页入口 + 赛季页（领取）+ 连签 Sheet（领取） ----------
  const aliceLight = await newWebContext(browser, profiles.alice, 'light');
  const aliceErrors = attachErrorTrackers(aliceLight.page);
  await aliceLight.page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await aliceLight.page.waitForSelector('[data-testid="streak-capsule"]', { timeout: 15000 });
  check((await aliceLight.page.locator('[data-testid="home-season-link"]').count()) === 1, 'flag 开首页渲染赛季入口');
  check(
    (await aliceLight.page.locator('[data-testid="home-season-link"]').getAttribute('href')) === '/season',
    '首页赛季入口指向 /season',
  );
  const capsuleText = await aliceLight.page.locator('[data-testid="streak-capsule"]').innerText();
  check(capsuleText.includes('已连续签到 0 天'), `首页连签胶囊初始显示真实 0 天（实际：${capsuleText.replace(/\n/g, ' ')}）`);
  await assertNoOverflow(aliceLight.page, '浅色首页');
  await assertBannedClean(aliceLight.page, '浅色首页');

  await aliceLight.page.goto(`${BASE}/season`, { waitUntil: 'networkidle' });
  await aliceLight.page.waitForSelector('[data-testid="season-header"]', { timeout: 15000 });
  const seasonHeader = await aliceLight.page.locator('[data-testid="season-header"]').innerText();
  check(seasonHeader.includes('免费赛季 S1'), '赛季头显示赛季名称「免费赛季 S1」');
  check(seasonHeader.includes('进行中'), '赛季头显示进行中状态');
  check(
    (await aliceLight.page.locator('[data-testid="season-countdown"]').innerText()).includes('距结束'),
    '赛季头显示倒计时',
  );
  check(seasonHeader.includes('UTC+7'), '赛季头展示 UTC+7 时间范围');
  const taskLocator = aliceLight.page.locator('[data-testid^="season-task-"]');
  eq(await taskLocator.count(), 7, '赛季页渲染 7 条任务');
  check(
    (await aliceLight.page.locator('[data-testid="season-task-s_play_5"]').innerText()).includes('完成 5 次免费挑战'),
    '任务显示中文名称（来自 i18n）',
  );
  check(
    (await aliceLight.page.locator('[data-testid="season-task-s_play_5"]').innerText()).includes('+3 HP · +6 XP'),
    '任务显示奖励胶囊 +3 HP · +6 XP',
  );
  check(
    (await aliceLight.page.locator('[data-testid="season-progress-text-s_play_5"]').innerText()) === '5/5',
    '任务进度 5/5 来自真实进度',
  );
  const hpBefore = (await call('GET', '/api/points/me', alice.token)).body.hp as number;
  await assertNoOverflow(aliceLight.page, '浅色 /season');
  await assertBannedClean(aliceLight.page, '浅色 /season');
  await aliceLight.page.waitForTimeout(500);
  await aliceLight.page.screenshot({ path: `${SHOTS}/web-season-390-light.png`, fullPage: true });
  screenshots.push('web-season-390-light.png');

  await aliceLight.page.click('[data-testid="season-claim-s_play_5"]');
  await aliceLight.page.waitForFunction(
    () => document.body.innerText.includes('已领取 +3 HP · +6 XP'),
    undefined,
    { timeout: 15000 },
  );
  await aliceLight.page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="season-status-s_play_5"]')
        ?.textContent?.includes('已领取') === true,
    undefined,
    { timeout: 15000 },
  );
  check(
    (await aliceLight.page.locator('[data-testid="season-claim-s_play_5"]').count()) === 0,
    '领取成功后按钮消失并显示已领取',
  );
  const hpAfter = (await call('GET', '/api/points/me', alice.token)).body.hp as number;
  eq(hpAfter, hpBefore + 3, '领取后真实 HP +3（后端入账）');
  const currentAfterClaim = await call('GET', '/api/seasons/current', alice.token);
  eq(currentAfterClaim.body.season.claimedCount, 1, '领取后赛季已领任务数 1');
  check(
    (await aliceLight.page.locator('[data-testid="season-progress"]').innerText()).includes('已领 +3 HP · +6 XP'),
    '进度卡刷新已领合计 +3 HP · +6 XP',
  );
  await aliceLight.page.waitForFunction(
    (expected) =>
      document.querySelector('[data-testid="season-points"]')?.textContent?.includes(expected) === true,
    `${hpAfter} HP`,
    { timeout: 5000 },
  );
  check(true, `顶部 HP 刷新为真实值 ${hpAfter} HP`);
  await assertNoOverflow(aliceLight.page, '浅色 /season 领取后');
  await assertBannedClean(aliceLight.page, '浅色 /season 领取后');
  await aliceLight.page.waitForTimeout(500);
  await aliceLight.page.screenshot({ path: `${SHOTS}/web-season-claimed-390-light.png`, fullPage: true });
  screenshots.push('web-season-claimed-390-light.png');

  // 首页连签 Sheet（今日可领 → 领取 → 已连续签到 1 天）
  await aliceLight.page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await aliceLight.page.waitForSelector('[data-testid="streak-capsule"]', { timeout: 15000 });
  await aliceLight.page.click('[data-testid="streak-capsule"]');
  await aliceLight.page.waitForSelector('[data-testid="streak-sheet"]', { timeout: 15000 });
  eq(await aliceLight.page.locator('[data-testid="streak-calendar"] li').count(), 7, '连签日历 7 格');
  eq(
    await aliceLight.page.locator('[data-testid="streak-day-1"]').getAttribute('data-state'),
    'today',
    '新用户第 1 日为今日可领',
  );
  eq(
    await aliceLight.page.locator('[data-testid="streak-day-2"]').getAttribute('data-state'),
    'future',
    '新用户第 2 日为未来',
  );
  check(
    (await aliceLight.page.locator('[data-testid="streak-day-7"]').innerText()).includes('额外 +3 HP'),
    '第 7 日标注额外奖励 +3 HP',
  );
  check(
    (await aliceLight.page.locator('[data-testid="streak-bonus-note"]').innerText()).includes('第 7 日额外 +3 HP · +6 XP'),
    '日历下方标注第 7 日额外 +3 HP · +6 XP',
  );
  check(
    (await aliceLight.page.locator('[data-testid="streak-day-1"]').innerText()).includes('+2 HP'),
    '日历格标注基础奖励（来自 /api/tasks）',
  );
  await assertNoOverflow(aliceLight.page, '浅色连签 Sheet');
  await assertBannedClean(aliceLight.page, '浅色连签 Sheet');
  await aliceLight.page.waitForTimeout(700);
  await aliceLight.page.screenshot({ path: `${SHOTS}/web-streak-sheet-390-light.png`, fullPage: false });
  screenshots.push('web-streak-sheet-390-light.png');

  const hpBeforeSignin = (await call('GET', '/api/points/me', alice.token)).body.hp as number;
  await aliceLight.page.click('[data-testid="streak-claim-button"]');
  await aliceLight.page.waitForFunction(
    () => document.body.innerText.includes('已获得 +2 HP +10 XP'),
    undefined,
    { timeout: 15000 },
  );
  await aliceLight.page.waitForFunction(
    () => document.querySelector('[data-testid="streak-claim-button"]')?.textContent?.includes('今日已签到') === true,
    undefined,
    { timeout: 15000 },
  );
  eq(
    await aliceLight.page.locator('[data-testid="streak-sheet-days"]').innerText(),
    '已连续签到 1 天',
    '领取后日历数字刷新为 1 天',
  );
  eq(
    await aliceLight.page.locator('[data-testid="streak-day-1"]').getAttribute('data-state'),
    'claimed',
    '领取后第 1 日变为已领',
  );
  check(
    await aliceLight.page.locator('[data-testid="streak-claim-button"]').isDisabled(),
    '领取后按钮置灰为今日已签到',
  );
  const streakAfter = await call('GET', '/api/streak', alice.token);
  eq(streakAfter.body.currentStreak, 1, '后端连签 currentStreak=1');
  eq(streakAfter.body.claimedToday, true, '后端 claimedToday=true');
  const hpAfterSignin = (await call('GET', '/api/points/me', alice.token)).body.hp as number;
  eq(hpAfterSignin, hpBeforeSignin + 2, '签到后真实 HP +2');
  await assertNoOverflow(aliceLight.page, '浅色连签 Sheet 领取后');
  await assertBannedClean(aliceLight.page, '浅色连签 Sheet 领取后');
  assertNoUnexpectedErrors('web light', aliceErrors.consoleErrors, aliceErrors.failedResponses);
  await aliceLight.context.close();

  // ---------- 5. Web 深色 390×844：/season + 连签 Sheet（english 用户今日可领态） ----------
  const enDark = await newWebContext(browser, profiles.english, 'dark');
  const enErrors = attachErrorTrackers(enDark.page);
  await enDark.page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await enDark.page.waitForSelector('[data-testid="streak-capsule"]', { timeout: 15000 });
  check(
    await enDark.page.evaluate(() => document.documentElement.classList.contains('dark')),
    '深色上下文 html.dark 生效',
  );
  await assertNoOverflow(enDark.page, '深色首页');

  await enDark.page.goto(`${BASE}/season`, { waitUntil: 'networkidle' });
  await enDark.page.waitForSelector('[data-testid="season-header"]', { timeout: 15000 });
  await enDark.page.waitForFunction(
    () => document.documentElement.lang === 'en' && document.body.innerText.includes('Free season'),
    undefined,
    { timeout: 15000 },
  );
  const enHeader = await enDark.page.locator('[data-testid="season-header"]').innerText();
  check(enHeader.includes('In progress'), '英文赛季头显示 In progress');
  check(enHeader.includes('Ends in'), '英文赛季头显示 Ends in 倒计时');
  check(
    (await enDark.page.locator('[data-testid="season-task-s_play_5"]').innerText()).includes(
      'Complete 5 free challenges',
    ),
    '英文任务名称来自 i18n',
  );
  check(
    (await enDark.page.locator('[data-testid="season-task-s_play_5"]').innerText()).includes('0/5'),
    'english 用户真实进度 0/5（无假数据）',
  );
  check(
    (await enDark.page.locator('[data-testid="season-progress"]').innerText()).includes(
      'Completed 0 / 7',
    ),
    '英文进度卡 0/7',
  );
  await assertNoOverflow(enDark.page, '深色 /season');
  await assertBannedClean(enDark.page, '深色 /season');
  await enDark.page.waitForTimeout(500);
  await enDark.page.screenshot({ path: `${SHOTS}/web-season-390-dark.png`, fullPage: true });
  screenshots.push('web-season-390-dark.png');

  await enDark.page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await enDark.page.waitForSelector('[data-testid="streak-capsule"]', { timeout: 15000 });
  await enDark.page.click('[data-testid="streak-capsule"]');
  await enDark.page.waitForSelector('[data-testid="streak-sheet"]', { timeout: 15000 });
  eq(
    await enDark.page.locator('[data-testid="streak-day-1"]').getAttribute('data-state'),
    'today',
    '深色英文连签日历第 1 日今日可领',
  );
  check(
    (await enDark.page.locator('[data-testid="streak-day-1"]').innerText()).includes('Today'),
    '英文连签日历第 1 日显示 Today',
  );
  check(
    (await enDark.page.locator('[data-testid="streak-day-2"]').innerText()).includes('Future'),
    '英文连签日历第 2 日显示 Future',
  );
  check(
    (await enDark.page.locator('[data-testid="streak-bonus-note"]').innerText()).includes(
      'Day 7 extra +3 HP · +6 XP',
    ),
    '英文第 7 日额外奖励文案',
  );
  await assertNoOverflow(enDark.page, '深色连签 Sheet');
  await assertBannedClean(enDark.page, '深色连签 Sheet');
  await enDark.page.waitForTimeout(700);
  await enDark.page.screenshot({ path: `${SHOTS}/web-streak-sheet-390-dark.png`, fullPage: false });
  screenshots.push('web-streak-sheet-390-dark.png');
  assertNoUnexpectedErrors('web dark', enErrors.consoleErrors, enErrors.failedResponses);
  await enDark.context.close();

  // ---------- 6. Admin 赛季管理页（1440 桌面，浅色） ----------
  const adminCtx = await newAdminContext(browser, {
    colorScheme: 'light',
    token: adminToken,
    admin: adminInfo,
    viewport: { width: 1440, height: 900 },
  });
  const adminErrors = attachErrorTrackers(adminCtx.page);
  await adminCtx.page.goto(`${BASE}/admin/seasons`, { waitUntil: 'networkidle' });
  await adminCtx.page.waitForSelector('[data-testid="seasons-table"]', { timeout: 15000 });
  await adminCtx.page.waitForSelector(`[data-testid="season-row-${seeded.id}"]`, { timeout: 15000 });
  const adminRow = await adminCtx.page.locator(`[data-testid="season-row-${seeded.id}"]`).innerText();
  check(adminRow.includes('免费赛季 S1') && adminRow.includes('v11_s1_free'), '后台列表显示赛季名称与编码');
  check(adminRow.includes('进行中'), '后台列表显示进行中状态');
  check(adminRow.includes('参与 1 人') && adminRow.includes('领取 1 次'), '后台展示真实统计（参与 1 人 · 领取 1 次）');
  check(adminRow.includes('+3 HP · +6 XP'), '后台展示真实已发奖励 +3 HP · +6 XP');
  check(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(adminRow), '后台起止时间按 UTC+7 格式化展示');
  check(
    (await adminCtx.page.locator('[data-testid="seasons-readonly-notice"]').count()) === 0,
    'super_admin 无只读提示',
  );
  check(
    (await adminCtx.page.locator(`[data-testid="season-end-${seeded.id}"]`).count()) === 1,
    '进行中赛季显示结束按钮',
  );
  const adminOverflow = await adminCtx.page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  check(adminOverflow <= 1, `后台 /admin/seasons 1440 宽无溢出（${adminOverflow}）`);
  check(!BANNED_RE.test(await bodyText(adminCtx.page)), '后台 /admin/seasons 无中文禁词');
  await adminCtx.page.waitForTimeout(500);
  await adminCtx.page.screenshot({ path: `${SHOTS}/admin-seasons-1440-light.png`, fullPage: true });
  screenshots.push('admin-seasons-1440-light.png');
  assertNoUnexpectedErrors('admin seasons', adminErrors.consoleErrors, adminErrors.failedResponses);
  await adminCtx.context.close();

  // ---------- 7. 隔离库收尾核对：赛季领取/连签真实入账 ----------
  const finalPoints = (await call('GET', '/api/points/me', alice.token)).body;
  eq(finalPoints.hp, hpBeforeSignin + 2, '最终 HP 与签到后一致（无重复发奖）');
  check(english.user.id !== alice.user.id, '两个测试用户独立');

  console.log(
    JSON.stringify(
      {
        result: 'PASS',
        checks,
        port: PORT,
        dbDir: DB_DIR,
        webDist: WEB_DIST,
        adminDist: ADMIN_DIST,
        viewport: VIEWPORT,
        screenshots,
      },
      null,
      2,
    ),
  );
} finally {
  await browser?.close();
  await ctx.close();
  rmSync(DB_DIR, { recursive: true, force: true });
  console.log('Temporary browser, API and isolated PGlite closed.');
}
