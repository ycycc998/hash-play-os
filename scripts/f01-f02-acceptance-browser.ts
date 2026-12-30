/**
 * M4-F01 / M4-F02 真实浏览器复核（隔离环境）：4010 端口 + artifacts/tmp-pglite-f01-f02 + /tmp 内临时构建产物。
 * 不触碰线上 4000 / .pglite / .env / dist / 线上功能开关。
 * 运行前先构建临时前端：
 *   pnpm --filter web exec vite build --outDir /tmp/hash-f01-f02-web-dist --emptyOutDir
 *   pnpm --filter admin exec vite build --outDir /tmp/hash-f01-f02-admin-dist --emptyOutDir
 * 运行：pnpm exec tsx scripts/f01-f02-acceptance-browser.ts
 */
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { admins } from '@hash-play/database';
import { createTestApp, makeInitData, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME } from '../tests/helpers';

const PORT = 4010;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_DIR = 'artifacts/tmp-pglite-f01-f02';
const SHOTS = 'docs/evidence/m4-f01-f02';
const WEB_DIST = '/tmp/hash-f01-f02-web-dist';
const ADMIN_DIST = '/tmp/hash-f01-f02-admin-dist';
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const VIEWPORT = { width: 390, height: 844 };
const BANNED_RE = /提现|兑换现金|兑现金|充值|下注|投注|赔率|奖金|返佣/;

const NEW_GAMES = [
  { code: 'hash-color', flag: 'v04.hash_color', name: '哈希猜色', enName: 'Hash color', options: ['红', '蓝', '绿', '黄'] },
  { code: 'lucky-wheel', flag: 'v04.lucky_wheel', name: '幸运转盘', enName: 'Lucky wheel', options: ['扇区 1', '扇区 8'] },
  { code: 'hash-flip', flag: 'v04.hash_flip', name: '哈希翻牌', enName: 'Hash flip', options: ['正面', '反面'] },
] as const;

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
  alice: { id: 971001, first_name: 'Alice', username: 'f01alice', language_code: 'zh' },
  english: { id: 971002, first_name: 'Eve', username: 'f01eve', language_code: 'en' },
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
  await context.addInitScript({
    content: `window.Telegram = { WebApp: {
      initData: ${JSON.stringify(initData)},
      initDataUnsafe: { user: ${JSON.stringify(profile)} },
      colorScheme: ${JSON.stringify(colorScheme)},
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

async function newAdminContext(
  browser: Browser,
  opts: { colorScheme: 'light' | 'dark'; token: string; admin: { id: string; username: string; role: string } },
): Promise<{ context: BrowserContext; page: Page; requests: string[] }> {
  const context = await browser.newContext({ viewport: VIEWPORT, colorScheme: opts.colorScheme });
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
  check(diff <= 1, `${label}: 390×844 无横向溢出（scrollWidth-clientWidth=${diff}）`);
}

async function assertBannedClean(page: Page, label: string) {
  const text = await bodyText(page);
  check(!BANNED_RE.test(text), `${label}: 页面可见文本无禁词`);
}

/**
 * 管理端功能开关页会原样展示后端 feature_flags.description。
 * 当前 V1.0 种子（database/migrations/0013_v10_social_factory.sql，非本次 F01/F02 改动）
 * 的 v10.games.racing 描述含否定式表述「无投注/赔率/奖池」，此处如实记录并只豁免该行，
 * 其余行与页面框架仍要求零禁词。
 */
async function assertBannedCleanAdmin(page: Page, label: string) {
  const rows = await page.locator('[data-testid^="feature-row-"]').evaluateAll((els) =>
    els.map((el) => ({
      testid: el.getAttribute('data-testid') ?? '',
      text: (el as HTMLElement).innerText,
    })),
  );
  const flaggedRows = rows.filter((row) => BANNED_RE.test(row.text)).map((row) => row.testid);
  check(
    flaggedRows.every((testid) => testid === 'feature-row-v10.games.racing'),
    `${label}: 仅允许 V1.0 种子描述行命中（实际 ${flaggedRows.join(',') || '无'}）`,
  );
  if (flaggedRows.length > 0) {
    bannedExemptions.add(flaggedRows.join(','));
  }
  const restText = await page.evaluate(() => {
    const main = document.querySelector('main');
    const clone = main?.cloneNode(true) as HTMLElement | undefined;
    clone?.querySelector('[data-testid="feature-row-v10.games.racing"]')?.remove();
    return `${clone?.textContent ?? ''} ${document.querySelector('header')?.textContent ?? ''}`;
  });
  check(!BANNED_RE.test(restText), `${label}: 除 V1.0 种子描述行外页面可见文本无禁词`);
}

async function openGameAndAssert(page: Page, code: string, name: string) {
  await page.goto(`${BASE}/games/${code}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('h2', { timeout: 15000 });
  await page.waitForFunction(
    (expected) => [...document.querySelectorAll('h2')].some((el) => el.textContent?.includes(expected)),
    name,
    { timeout: 15000 },
  );
  await page.waitForFunction(
    () => document.querySelector('p.font-mono')?.textContent?.includes('…') === true,
    undefined,
    { timeout: 15000 },
  );
}

let browser: Browser | null = null;
const bannedExemptions = new Set<string>();

try {
  await ctx.bundle.app.listen({ host: '127.0.0.1', port: PORT });
  check((await call('GET', '/api/health')).status === 200, 'health 200');

  // ---------- 准备管理员（super_admin + viewer）与用户 ----------
  const rootLogin = await call('POST', '/api/admin/login', undefined, {
    username: TEST_ADMIN_USERNAME,
    password: TEST_ADMIN_PASSWORD,
  });
  check(rootLogin.status === 200, 'root admin login');
  const adminToken = rootLogin.body.token as string;
  const adminInfo = rootLogin.body.admin as { id: string; username: string; role: string };
  const [rootRow] = await ctx.bundle.db.select().from(admins).limit(1);
  await ctx.bundle.db.insert(admins).values({
    username: 'f01_viewer',
    passwordHash: rootRow!.passwordHash,
    role: 'viewer',
  });
  const viewerLogin = await call('POST', '/api/admin/login', undefined, {
    username: 'f01_viewer',
    password: TEST_ADMIN_PASSWORD,
  });
  check(viewerLogin.status === 200, 'viewer admin login');
  const viewerToken = viewerLogin.body.token as string;
  const viewerInfo = viewerLogin.body.admin as { id: string; username: string; role: string };
  check(adminInfo.role === 'super_admin', 'root admin role is super_admin');
  check(viewerInfo.role === 'viewer', 'viewer admin role is viewer');

  const alice = await login(profiles.alice);
  await login(profiles.english);

  // ---------- 1. 默认关闭态（API 事实） ----------
  const flagsOffRes = await call('GET', '/api/features', alice.token);
  check(flagsOffRes.status === 200, 'GET /api/features 200');
  for (const game of NEW_GAMES) {
    eq(
      flagsOffRes.body.items.find((item: any) => item.key === game.flag)?.enabled,
      false,
      `默认 ${game.flag} 关闭`,
    );
  }
  const gamesOff = await call('GET', '/api/games', alice.token);
  for (const game of NEW_GAMES) {
    eq(
      gamesOff.body.items.find((item: any) => item.code === game.code)?.enabled,
      false,
      `默认模块 ${game.code} 关闭`,
    );
  }

  browser = await chromium.launch({ executablePath: CHROME, headless: true });

  // ---------- 2. Flag 关闭态：大厅不显示新游戏，直链显示不可用且零承诺请求 ----------
  const offCtx = await newWebContext(browser, profiles.alice, 'light');
  const offErrors = attachErrorTrackers(offCtx.page);
  await offCtx.page.goto(`${BASE}/games`, { waitUntil: 'networkidle' });
  await offCtx.page.waitForSelector('[data-testid="game-card-parity"]', { timeout: 15000 });
  for (const game of NEW_GAMES) {
    check(
      (await offCtx.page.locator(`[data-testid="game-card-${game.code}"]`).count()) === 0,
      `flag 关闭大厅不显示 ${game.code}`,
    );
  }
  await offCtx.page.goto(`${BASE}/games/hash-color`, { waitUntil: 'networkidle' });
  await offCtx.page.waitForFunction(
    () => document.body.innerText.includes('该功能暂未开放'),
    undefined,
    { timeout: 15000 },
  );
  check(
    !offCtx.requests.includes('/api/games/commitment'),
    'flag 关闭直链 /games/hash-color 不请求承诺接口',
  );
  await assertNoOverflow(offCtx.page, 'flag 关闭 hash-color 直链');
  await offCtx.page.screenshot({ path: `${SHOTS}/web-hash-color-flag-off-390-light.png`, fullPage: true });
  assertNoUnexpectedErrors('web flag off', offErrors.consoleErrors, offErrors.failedResponses);
  await offCtx.context.close();

  // ---------- 3. 仅在隔离库开启三款新游戏 flag 与模块 ----------
  for (const game of NEW_GAMES) {
    const flagRes = await call('PATCH', `/api/admin/features/${game.flag}`, adminToken, { enabled: true });
    check(
      flagRes.status === 200 && flagRes.body.feature.enabled === true,
      `隔离库启用 ${game.flag}（${flagRes.status} ${JSON.stringify(flagRes.body)}）`,
    );
    const moduleRes = await call('PATCH', `/api/admin/games/${game.code}`, adminToken, { enabled: true });
    check(
      moduleRes.status === 200 && moduleRes.body.game.enabled === true,
      `隔离库启用模块 ${game.code}（${moduleRes.status}）`,
    );
  }

  // ---------- 4. Web 390×844 浅/深色：大厅 + 三款新游戏页 ----------
  const webLight = await newWebContext(browser, profiles.alice, 'light');
  const webLightErrors = attachErrorTrackers(webLight.page);
  await webLight.page.goto(`${BASE}/games`, { waitUntil: 'networkidle' });
  await webLight.page.waitForSelector('[data-testid="game-card-hash-color"]', { timeout: 15000 });
  for (const game of NEW_GAMES) {
    const card = webLight.page.locator(`[data-testid="game-card-${game.code}"]`);
    check((await card.count()) === 1, `flag+模块开启大厅显示 ${game.code}`);
    check((await card.innerText()).includes(game.name), `大厅卡片显示 ${game.name}`);
    check((await card.locator('a').count()) === 1, `大厅卡片 ${game.code} 可点击进入`);
  }
  check(
    !(await webLight.page.evaluate(() => document.documentElement.classList.contains('dark'))),
    '浅色上下文 html 不含 dark',
  );
  await assertNoOverflow(webLight.page, '浅色大厅 /games');
  await assertBannedClean(webLight.page, '浅色大厅 /games');
  await webLight.page.screenshot({ path: `${SHOTS}/web-games-lobby-390-light.png`, fullPage: true });

  for (const game of NEW_GAMES) {
    await openGameAndAssert(webLight.page, game.code, game.name);
    for (const option of game.options) {
      check(
        (await webLight.page.getByRole('button', { name: option, exact: true }).count()) === 1,
        `浅色 ${game.code} 渲染选项「${option}」`,
      );
    }
    check(
      webLight.requests.includes('/api/games/commitment'),
      `浅色 ${game.code} 已请求承诺接口`,
    );
    await assertNoOverflow(webLight.page, `浅色 /games/${game.code}`);
    await assertBannedClean(webLight.page, `浅色 /games/${game.code}`);
    await webLight.page.screenshot({ path: `${SHOTS}/web-${game.code}-390-light.png`, fullPage: true });
  }
  assertNoUnexpectedErrors('web light', webLightErrors.consoleErrors, webLightErrors.failedResponses);
  await webLight.context.close();

  const webDark = await newWebContext(browser, profiles.alice, 'dark');
  const webDarkErrors = attachErrorTrackers(webDark.page);
  await webDark.page.goto(`${BASE}/games`, { waitUntil: 'networkidle' });
  await webDark.page.waitForSelector('[data-testid="game-card-hash-color"]', { timeout: 15000 });
  check(
    await webDark.page.evaluate(() => document.documentElement.classList.contains('dark')),
    '深色上下文大厅 html.dark 生效',
  );
  await assertNoOverflow(webDark.page, '深色大厅 /games');
  await assertBannedClean(webDark.page, '深色大厅 /games');
  await webDark.page.screenshot({ path: `${SHOTS}/web-games-lobby-390-dark.png`, fullPage: true });

  for (const game of NEW_GAMES) {
    await openGameAndAssert(webDark.page, game.code, game.name);
    for (const option of game.options) {
      check(
        (await webDark.page.getByRole('button', { name: option, exact: true }).count()) === 1,
        `深色 ${game.code} 渲染选项「${option}」`,
      );
    }
    check(
      await webDark.page.evaluate(() => document.documentElement.classList.contains('dark')),
      `深色 /games/${game.code} html.dark 生效`,
    );
    await assertNoOverflow(webDark.page, `深色 /games/${game.code}`);
    await assertBannedClean(webDark.page, `深色 /games/${game.code}`);
    await webDark.page.screenshot({ path: `${SHOTS}/web-${game.code}-390-dark.png`, fullPage: true });
  }
  assertNoUnexpectedErrors('web dark', webDarkErrors.consoleErrors, webDarkErrors.failedResponses);
  await webDark.context.close();

  // ---------- 5. Web 英文界面（i18n 抽查） ----------
  const webEn = await newWebContext(browser, profiles.english, 'light');
  const webEnErrors = attachErrorTrackers(webEn.page);
  await webEn.page.goto(`${BASE}/games/lucky-wheel`, { waitUntil: 'networkidle' });
  await webEn.page.waitForFunction(
    () => document.documentElement.lang === 'en' && document.body.innerText.includes('Lucky wheel'),
    undefined,
    { timeout: 15000 },
  );
  check(
    (await webEn.page.getByRole('button', { name: 'Sector 8', exact: true }).count()) === 1,
    '英文 lucky-wheel 渲染英文扇区选项',
  );
  await assertNoOverflow(webEn.page, '英文 /games/lucky-wheel');
  await assertBannedClean(webEn.page, '英文 /games/lucky-wheel');
  assertNoUnexpectedErrors('web en', webEnErrors.consoleErrors, webEnErrors.failedResponses);
  await webEn.context.close();

  // ---------- 6. Admin 功能开关页：super_admin 真实登录 + 390×844 浅/深色 ----------
  const adminLoginCtx = await browser.newContext({ viewport: VIEWPORT, colorScheme: 'light' });
  const adminLoginPage = await adminLoginCtx.newPage();
  const adminLoginErrors = attachErrorTrackers(adminLoginPage);
  await adminLoginPage.goto(`${BASE}/admin/login`, { waitUntil: 'networkidle' });
  await adminLoginPage.fill('#admin-username', TEST_ADMIN_USERNAME);
  await adminLoginPage.fill('#admin-password', TEST_ADMIN_PASSWORD);
  await adminLoginPage.click('button[type="submit"]');
  await adminLoginPage.waitForFunction(() => !location.pathname.endsWith('/login'), undefined, { timeout: 15000 });
  await adminLoginPage.goto(`${BASE}/admin/features`, { waitUntil: 'networkidle' });
  await adminLoginPage.waitForSelector('[data-testid="features-list"]', { timeout: 15000 });
  await adminLoginPage.waitForSelector('[data-testid="feature-row-v04.hash_color"]', { timeout: 15000 });

  const adminFeatures = await call('GET', '/api/admin/features', adminToken);
  check(adminFeatures.status === 200, 'GET /api/admin/features 200');
  const expectedRows = adminFeatures.body.items.length as number;
  eq(
    await adminLoginPage.locator('[data-testid^="feature-row-"]').count(),
    expectedRows,
    'super_admin 功能开关行数与 API 一致',
  );
  check(expectedRows >= 6, `功能开关行数 >= 6（实际 ${expectedRows}）`);
  const hashColorText = await adminLoginPage.locator('[data-testid="feature-row-v04.hash_color"]').innerText();
  check(hashColorText.includes('哈希猜色') && hashColorText.includes('v04.hash_color'), '行内显示名称与 key');
  check(hashColorText.includes('已启用'), '开启后 hash_color 行显示已启用');
  check(hashColorText.includes('无需批准'), 'hash_color 行显示无需批准');
  check((await adminLoginPage.locator('[data-testid="features-readonly-notice"]').count()) === 0, 'super_admin 无只读提示');
  check((await adminLoginPage.getByRole('button', { name: '启用' }).count()) >= 1, 'super_admin 可见写操作按钮');
  await assertNoOverflow(adminLoginPage, 'admin 功能开关 super_admin 浅色');
  await assertBannedCleanAdmin(adminLoginPage, 'admin 功能开关 super_admin 浅色');
  const rowRects = await adminLoginPage.locator('[data-testid^="feature-row-"]').evaluateAll((els) =>
    els.map((el) => {
      const rect = el.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    }),
  );
  check(
    rowRects.every((rect) => rect.left >= -0.5 && rect.right <= VIEWPORT.width + 0.5),
    'admin 功能开关 390 宽所有开关卡片位于视口内',
  );
  const adminLightBg = await adminLoginPage.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--background').trim(),
  );
  await adminLoginPage.screenshot({ path: `${SHOTS}/admin-features-super-390-light.png`, fullPage: true });

  // 中文 → English 切换，确认文案与布局
  await adminLoginPage.selectOption('select[aria-label="Language"]', 'en');
  await adminLoginPage.waitForFunction(
    () => document.body.innerText.includes('Feature switches') && document.body.innerText.includes('Hash color'),
    undefined,
    { timeout: 15000 },
  );
  await assertNoOverflow(adminLoginPage, 'admin 功能开关 super_admin 英文');
  await assertBannedCleanAdmin(adminLoginPage, 'admin 功能开关 super_admin 英文');
  await adminLoginPage.selectOption('select[aria-label="Language"]', 'zh');
  await adminLoginPage.waitForFunction(
    () => document.body.innerText.includes('功能开关') && document.body.innerText.includes('哈希猜色'),
    undefined,
    { timeout: 15000 },
  );

  // 交互：v04.rewards 批准（二次确认、取消零写）→ 仍关闭 → 再启用 → 停用
  const rewardsRow = adminLoginPage.locator('[data-testid="feature-row-v04.rewards"]');
  const beforeWrites = await call('GET', '/api/admin/features', adminToken);
  check(
    beforeWrites.body.items.find((item: any) => item.key === 'v04.rewards').approvedAt === null,
    'v04.rewards 初始未批准',
  );
  await rewardsRow.getByRole('button', { name: '批准' }).click();
  await adminLoginPage.getByRole('dialog').waitFor({ timeout: 15000 });
  check(
    (await adminLoginPage.getByRole('dialog').innerText()).includes('确认记录批准'),
    '批准弹出二次确认框',
  );
  await assertNoOverflow(adminLoginPage, 'admin 批准确认框 390 宽');
  await adminLoginPage.screenshot({ path: `${SHOTS}/admin-features-approve-dialog-390-light.png`, fullPage: false });
  await adminLoginPage.getByRole('dialog').getByRole('button', { name: '取消' }).click();
  await adminLoginPage.getByRole('dialog').waitFor({ state: 'detached', timeout: 15000 });
  const afterCancel = await call('GET', '/api/admin/features', adminToken);
  check(
    afterCancel.body.items.find((item: any) => item.key === 'v04.rewards').approvedAt === null,
    '取消批准不写批准记录',
  );
  await rewardsRow.getByRole('button', { name: '批准' }).click();
  await adminLoginPage.getByRole('dialog').getByRole('button', { name: '确认批准' }).click();
  await adminLoginPage.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="feature-row-v04.rewards"]')
        ?.textContent?.includes('已批准') === true,
    undefined,
    { timeout: 15000 },
  );
  check((await rewardsRow.innerText()).includes('已关闭'), '批准后 rewards 仍保持已关闭');
  check(
    (await rewardsRow.getByRole('button', { name: '启用' }).count()) === 1,
    '批准后 rewards 出现启用按钮',
  );
  await rewardsRow.getByRole('button', { name: '启用' }).click();
  await adminLoginPage.getByRole('dialog').getByRole('button', { name: '确认启用' }).click();
  await adminLoginPage.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="feature-row-v04.rewards"]')
        ?.textContent?.includes('已启用') === true,
    undefined,
    { timeout: 15000 },
  );
  const afterEnable = await call('GET', '/api/features', alice.token);
  eq(
    afterEnable.body.items.find((item: any) => item.key === 'v04.rewards')?.enabled,
    true,
    '确认启用后用户态开关为开启',
  );
  await rewardsRow.getByRole('button', { name: '停用' }).click();
  await adminLoginPage.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="feature-row-v04.rewards"]')
        ?.textContent?.includes('已关闭') === true,
    undefined,
    { timeout: 15000 },
  );
  const afterDisable = await call('GET', '/api/features', alice.token);
  eq(
    afterDisable.body.items.find((item: any) => item.key === 'v04.rewards')?.enabled,
    false,
    '停用后用户态开关为关闭',
  );
  assertNoUnexpectedErrors('admin super_admin', adminLoginErrors.consoleErrors, adminLoginErrors.failedResponses);
  await adminLoginCtx.close();

  // 深色 super_admin（sessionStorage 注入会话；admin 仅通过 .dark class 提供深色变量）
  const adminDark = await newAdminContext(browser, { colorScheme: 'dark', token: adminToken, admin: adminInfo });
  const adminDarkErrors = attachErrorTrackers(adminDark.page);
  await adminDark.page.goto(`${BASE}/admin/features`, { waitUntil: 'networkidle' });
  await adminDark.page.waitForSelector('[data-testid="feature-row-v04.hash_color"]', { timeout: 15000 });
  await adminDark.page.evaluate(() => document.documentElement.classList.add('dark'));
  await adminDark.page.waitForFunction(
    () => document.documentElement.classList.contains('dark'),
    undefined,
    { timeout: 5000 },
  );
  const adminDarkBg = await adminDark.page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--background').trim(),
  );
  check(adminDarkBg !== adminLightBg, `admin 深色变量生效（${adminLightBg} → ${adminDarkBg}）`);
  check(adminDarkBg.toLowerCase() === '#0a0d16', `admin 深色背景为 #0a0d16（实际 ${adminDarkBg}）`);
  await assertNoOverflow(adminDark.page, 'admin 功能开关 super_admin 深色');
  await assertBannedCleanAdmin(adminDark.page, 'admin 功能开关 super_admin 深色');
  check(
    (await adminDark.page.locator('[data-testid="feature-row-v04.hash_color"]').innerText()).includes('已启用'),
    '深色 admin 行状态正常',
  );
  await adminDark.page.screenshot({ path: `${SHOTS}/admin-features-super-390-dark.png`, fullPage: true });
  assertNoUnexpectedErrors('admin dark', adminDarkErrors.consoleErrors, adminDarkErrors.failedResponses);
  await adminDark.context.close();

  // ---------- 7. Admin 功能开关页：viewer 只读（浅/深色） ----------
  for (const scheme of ['light', 'dark'] as const) {
    const viewer = await newAdminContext(browser, { colorScheme: scheme, token: viewerToken, admin: viewerInfo });
    const viewerErrors = attachErrorTrackers(viewer.page);
    await viewer.page.goto(`${BASE}/admin/features`, { waitUntil: 'networkidle' });
    await viewer.page.waitForSelector('[data-testid="features-readonly-notice"]', { timeout: 15000 });
    await viewer.page.waitForSelector('[data-testid="feature-row-v04.hash_color"]', { timeout: 15000 });
    if (scheme === 'dark') {
      await viewer.page.evaluate(() => document.documentElement.classList.add('dark'));
      check(
        await viewer.page.evaluate(() => document.documentElement.classList.contains('dark')),
        'viewer 深色 admin html.dark 生效',
      );
    }
    check(
      (await viewer.page.locator('[data-testid="features-readonly-notice"]').innerText()).includes('只读'),
      `viewer ${scheme} 显示只读提示`,
    );
    eq(
      await viewer.page.locator('[data-testid^="feature-row-"] button').count(),
      0,
      `viewer ${scheme} 无行内写按钮`,
    );
    check(
      (await viewer.page.locator('[data-testid="feature-row-v04.hash_color"]').innerText()).includes('只读'),
      `viewer ${scheme} 行内操作显示只读`,
    );
    eq(
      viewer.requests.filter((entry) => !entry.startsWith('GET ')),
      [],
      `viewer ${scheme} 全程零写请求`,
    );
    await assertNoOverflow(viewer.page, `admin 功能开关 viewer ${scheme}`);
    await assertBannedCleanAdmin(viewer.page, `admin 功能开关 viewer ${scheme}`);
    await viewer.page.screenshot({ path: `${SHOTS}/admin-features-viewer-390-${scheme}.png`, fullPage: true });
    assertNoUnexpectedErrors(`admin viewer ${scheme}`, viewerErrors.consoleErrors, viewerErrors.failedResponses);
    await viewer.context.close();
  }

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
        bannedWordExemptionsFromBackendSeed: [...bannedExemptions],
        screenshots: [
          'web-hash-color-flag-off-390-light.png',
          'web-games-lobby-390-light.png',
          'web-hash-color-390-light.png',
          'web-lucky-wheel-390-light.png',
          'web-hash-flip-390-light.png',
          'web-games-lobby-390-dark.png',
          'web-hash-color-390-dark.png',
          'web-lucky-wheel-390-dark.png',
          'web-hash-flip-390-dark.png',
          'admin-features-super-390-light.png',
          'admin-features-approve-dialog-390-light.png',
          'admin-features-super-390-dark.png',
          'admin-features-viewer-390-light.png',
          'admin-features-viewer-390-dark.png',
        ],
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
