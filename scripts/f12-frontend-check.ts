/**
 * M4-F12 前端性能与视觉回归检查（隔离环境）：
 * 4010 端口 + artifacts/tmp-pglite-f12 + /tmp 构建产物，不触碰线上 4000/.pglite/dist。
 * 运行前构建：
 *   pnpm --filter web exec vite build --outDir /tmp/hash-f12-web --emptyOutDir
 *   pnpm --filter admin exec vite build --outDir /tmp/hash-f12-admin --emptyOutDir
 * 运行：pnpm exec tsx scripts/f12-frontend-check.ts
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { createTestApp, makeInitData, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME } from '../tests/helpers';

const PORT = 4010;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_DIR = 'artifacts/tmp-pglite-f12';
const WEB_DIST = '/tmp/hash-f12-web';
const ADMIN_DIST = '/tmp/hash-f12-admin';
const OUT_DIR = 'docs/evidence/m4-f12';
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

rmSync(DB_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });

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

const profile = { id: 980001, first_name: 'Alice', username: 'f12alice', language_code: 'zh' };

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
  check(realConsole.length === 0, `${label}: console error 0（${realConsole.join(' | ')}）`);
  const allowed = (entry: string) =>
    entry.endsWith('/favicon.ico') || entry.startsWith('404 /api/auth/dev') || entry === '403 /api/events';
  check(
    failedResponses.every(allowed),
    `${label}: no unexpected failed request（${failedResponses.join(' | ')}）`,
  );
}

async function overflowOf(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

function bundleSummary(distDir: string) {
  const assets = join(distDir, 'assets');
  const files = readdirSync(assets)
    .filter((name) => name.endsWith('.js'))
    .map((name) => ({ name, bytes: statSync(join(assets, name)).size }))
    .sort((a, b) => b.bytes - a.bytes);
  const indexHtml = readFileSync(join(distDir, 'index.html'), 'utf8');
  const entryMatch = indexHtml.match(/assets\/(index-[^"]+\.js)/);
  const entry = entryMatch ? files.find((file) => file.name === entryMatch[1]) : files[0];
  return { entry, totalJs: files.length, largest: files.slice(0, 3) };
}

async function newWebContext(
  browser: Browser,
  colorScheme: 'light' | 'dark',
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme,
  });
  // 应用自托管 /telegram-web-app.js，真实 SDK 会覆盖下面注入的 mock window.Telegram，这里一并置空。
  for (const url of ['https://telegram.org/**', `${BASE}/telegram-web-app.js`]) {
    await context.route(url, (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }),
    );
  }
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
  return { context, page };
}

const webRoutes: Array<{ path: string; ready: string }> = [
  { path: '/', ready: '[data-testid="platform-user-id"]' },
  { path: '/games', ready: '[data-testid="game-card-parity"]' },
  { path: '/games/hash-racing', ready: 'text=本轮承诺哈希' },
  { path: '/puzzles', ready: '[data-testid="puzzle-card"]' },
  { path: '/achievements', ready: '[data-testid="achievements-list"]' },
  { path: '/rewards', ready: '[data-testid="rewards-list"]' },
  { path: '/me', ready: 'text=个人设置' },
  { path: '/share', ready: 'main' },
  { path: '/friends', ready: 'main' },
  { path: '/notifications', ready: 'main' },
];

const adminRoutes: Array<{ path: string; ready: string }> = [
  { path: '/admin/', ready: 'text=仪表盘' },
  { path: '/admin/features', ready: '[data-testid="features-list"]' },
  { path: '/admin/games', ready: '[data-testid="game-card"], main' },
  { path: '/admin/users', ready: 'main' },
  { path: '/admin/audit-logs', ready: 'main' },
];

let browser: Browser | null = null;
const report: string[] = [];

try {
  await ctx.bundle.app.listen({ host: '127.0.0.1', port: PORT });
  check((await call('GET', '/api/health')).status === 200, 'health 200');

  const rootLogin = await call('POST', '/api/admin/login', undefined, {
    username: TEST_ADMIN_USERNAME,
    password: TEST_ADMIN_PASSWORD,
  });
  check(rootLogin.status === 200, 'root admin login');
  const adminToken = rootLogin.body.token as string;
  const adminInfo = rootLogin.body.admin as { id: string; username: string; role: string };

  const loginRes = await call('POST', '/api/auth/telegram', undefined, {
    initData: makeInitData(profile),
  });
  check(loginRes.status === 200, 'alice telegram login');

  // 仅隔离库开启检查所需开关；线上开关不变
  for (const key of [
    'v04.achievements',
    'v04.cosmetics',
    'v10.games.racing',
    'v10.games.puzzle',
  ]) {
    const res = await call('PATCH', `/api/admin/features/${key}`, adminToken, { enabled: true });
    check(res.status === 200, `enable ${key}`);
  }
  const approve = await call('POST', '/api/admin/features/v04.rewards/approve', adminToken, {});
  check(approve.status === 200, 'approve v04.rewards');
  const enableRewards = await call('PATCH', '/api/admin/features/v04.rewards', adminToken, {
    enabled: true,
  });
  check(enableRewards.status === 200, 'enable v04.rewards');
  const enableRacingModule = await call('PATCH', '/api/admin/games/hash-racing', adminToken, {
    enabled: true,
  });
  check(enableRacingModule.status === 200, 'enable hash-racing module');

  // 首屏体积
  const webBundle = bundleSummary(WEB_DIST);
  const adminBundle = bundleSummary(ADMIN_DIST);
  check(webBundle.entry && webBundle.entry.bytes < 500 * 1000, `web entry < 500kB (${webBundle.entry?.bytes})`);
  check(adminBundle.entry && adminBundle.entry.bytes < 500 * 1000, `admin entry < 500kB (${adminBundle.entry?.bytes})`);
  report.push(`web entry: ${webBundle.entry?.name} ${webBundle.entry?.bytes} bytes · ${webBundle.totalJs} JS chunks`);
  report.push(`admin entry: ${adminBundle.entry?.name} ${adminBundle.entry?.bytes} bytes · ${adminBundle.totalJs} JS chunks`);

  browser = await chromium.launch({ executablePath: CHROME, headless: true });

  for (const colorScheme of ['light', 'dark'] as const) {
    const { context, page } = await newWebContext(browser, colorScheme);
    const errors = attachErrorTrackers(page);
    for (const route of webRoutes) {
      await page.goto(`${BASE}${route.path}`, { waitUntil: 'networkidle' });
      await page.waitForSelector(route.ready, { timeout: 15000 });
      const overflow = await overflowOf(page);
      check(overflow <= 1, `${colorScheme} 390x844 ${route.path} no horizontal overflow (delta ${overflow})`);
      report.push(`${colorScheme} ${route.path}: overflow=${overflow}`);
    }
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="platform-user-id"]', { timeout: 15000 });
    await page.screenshot({ path: `${OUT_DIR}/web-home-${colorScheme}-390.png`, fullPage: true });
    await page.goto(`${BASE}/puzzles`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="puzzle-card"]', { timeout: 15000 });
    await page.screenshot({ path: `${OUT_DIR}/web-puzzles-${colorScheme}-390.png`, fullPage: true });
    assertNoUnexpectedErrors(`web ${colorScheme}`, errors.consoleErrors, errors.failedResponses);
    await context.close();
  }

  const adminContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await adminContext.addInitScript({
    content: `window.sessionStorage.setItem('hp_admin_token', ${JSON.stringify(adminToken)});
      window.sessionStorage.setItem('hp_admin_info', ${JSON.stringify(JSON.stringify(adminInfo))});`,
  });
  const adminPage = await adminContext.newPage();
  const adminErrors = attachErrorTrackers(adminPage);
  for (const route of adminRoutes) {
    await adminPage.goto(`${BASE}${route.path}`, { waitUntil: 'networkidle' });
    await adminPage.waitForSelector(route.ready, { timeout: 15000 });
    const overflow = await overflowOf(adminPage);
    check(overflow <= 1, `admin 1440 ${route.path} no horizontal overflow (delta ${overflow})`);
    report.push(`admin ${route.path}: overflow=${overflow}`);
  }
  assertNoUnexpectedErrors('admin', adminErrors.consoleErrors, adminErrors.failedResponses);
  await adminContext.close();

  console.log(`PASS — ${checks} checks`);
  for (const line of report) console.log(line);
} finally {
  await browser?.close();
  await ctx.close();
  rmSync(DB_DIR, { recursive: true, force: true });
}
