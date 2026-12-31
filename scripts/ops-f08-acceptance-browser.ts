/**
 * OPS-F08 内测站 390×844 真实浏览器验收（隔离环境）：
 * 4010 端口 + artifacts/tmp-pglite-opsf08 + /tmp 内最新 main 构建产物 + 真实 Chrome headless。
 * 不触碰线上 4000 / .pglite / dist / .env / 线上开关。
 * 运行前先构建临时前端：
 *   pnpm --filter web exec vite build --outDir /tmp/hash-opsf08-web --emptyOutDir
 *   pnpm --filter admin exec vite build --outDir /tmp/hash-opsf08-admin --emptyOutDir
 * 运行：pnpm exec tsx scripts/ops-f08-acceptance-browser.ts
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { createApp } from '../apps/api/src/app';
import { loadConfig } from '../apps/api/src/config';
import {
  TEST_ADMIN_PASSWORD,
  TEST_ADMIN_USERNAME,
  TEST_BOT_TOKEN,
  makeInitData,
} from '../tests/helpers';

const PORT = 4010;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_DIR = 'artifacts/tmp-pglite-opsf08';
const WEB_DIST = '/tmp/hash-opsf08-web';
const ADMIN_DIST = '/tmp/hash-opsf08-admin';
const OUT_DIR = 'docs/evidence/ops-f08';
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

rmSync(DB_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });

const env = {
  NODE_ENV: 'test',
  PORT: String(PORT),
  HOST: '127.0.0.1',
  PGLITE_DIR: DB_DIR,
  WEB_DIST_DIR: WEB_DIST,
  ADMIN_DIST_DIR: ADMIN_DIST,
  BOT_TOKEN: TEST_BOT_TOKEN,
  BOT_USERNAME: 'hashtoy_bot',
  WEBAPP_URL: 'https://example.test/opsf08',
  TELEGRAM_LIVE: '0',
  RATE_LIMIT_ENABLED: 'false',
  HASH_PLAY_DEV_AUTH: '0',
  DEV_AUTH_SECRET: '',
  ADMIN_USERNAME: TEST_ADMIN_USERNAME,
  ADMIN_PASSWORD: TEST_ADMIN_PASSWORD,
  CORS_ORIGINS: 'http://localhost:7878',
} as unknown as NodeJS.ProcessEnv;

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, text };
}

let assertions = 0;
function check(cond: unknown, label: string): void {
  if (!cond) throw new Error(`FAILED: ${label}`);
  assertions += 1;
}

const results: Array<{ name: string; pass: boolean; detail: string }> = [];
async function runCheck(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    results.push({ name, pass: true, detail: 'ok' });
    console.log(`PASS ${name}`);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    results.push({ name, pass: false, detail });
    console.log(`FAIL ${name}: ${detail}`);
  }
}

const profile = { id: 8850001, first_name: 'OpsF08', username: 'opsf08web', language_code: 'zh' };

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

async function overflowOf(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

async function newWebContext(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  await context.route('https://telegram.org/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }),
  );
  // 页面自托管 /telegram-web-app.js 会覆盖注入的 window.Telegram，这里以空脚本替换以保留测试 initData。
  await context.route('**/telegram-web-app.js', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }),
  );
  const initData = makeInitData(profile);
  await context.addInitScript({
    content: `window.Telegram = { WebApp: {
      initData: ${JSON.stringify(initData)},
      initDataUnsafe: { user: ${JSON.stringify(profile)} },
      colorScheme: 'light',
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

const allowedFailure = (entry: string) =>
  entry.endsWith('/favicon.ico') || entry.startsWith('404 /api/auth/dev') || entry === '403 /api/events';

const ALL_FLAGS = [
  'v04.achievements',
  'v04.cosmetics',
  'v04.hash_color',
  'v04.hash_flip',
  'v04.lucky_wheel',
  'v04.rewards',
  'v05.analytics',
  'v05.campaigns',
  'v05.crm',
  'v05.feedback',
  'v05.growth_attribution',
  'v05.growth_funnel',
  'v05.growth_rewards',
  'v10.dsh_status',
  'v10.explore_chest',
  'v10.factory',
  'v10.games.duel',
  'v10.games.puzzle',
  'v10.games.racing',
  'v10.hash_stages',
  'v10.risk',
  'v10.support',
  'v10.team_challenge',
] as const;

interface RouteSpec {
  path: string;
  ready: string;
  label: string;
  screenshot?: string;
  assert?: (page: Page) => Promise<void>;
}

const routes: RouteSpec[] = [
  {
    path: '/',
    ready: '[data-testid="home-rhinoxcoin-link"]',
    label: '首页（含 rhinoxcoin 外链卡片）',
    screenshot: 'home-light-390.png',
    assert: async (page) => {
      await page.waitForSelector('[data-testid="home-game-lobby-link"]', { timeout: 15000 });
      await page.waitForSelector('[data-testid="platform-user-id"]', { timeout: 15000 });
      const link = page.locator('[data-testid="home-rhinoxcoin-link"]');
      const href = await link.getAttribute('href');
      const target = await link.getAttribute('target');
      const rel = await link.getAttribute('rel');
      check(href === 'https://www.rhinoxcoin.com', `首页外链 href 正确（实际 ${href}）`);
      check(target === '_blank', `首页外链 target=_blank（实际 ${target}）`);
      check((rel ?? '').includes('noopener') && (rel ?? '').includes('noreferrer'), `首页外链 rel 安全（实际 ${rel}）`);
      const order = await page.evaluate(() => {
        const lobby = document.querySelector('[data-testid="home-game-lobby-link"]')!;
        const rhinox = document.querySelector('[data-testid="home-rhinoxcoin-link"]')!;
        return Boolean(lobby.compareDocumentPosition(rhinox) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      check(order, 'rhinoxcoin 外链卡片位于游戏大厅卡片之后');
    },
  },
  {
    path: '/games',
    ready: '[data-testid="game-card-parity"]',
    label: '游戏大厅',
    screenshot: 'games-light-390.png',
    assert: async (page) => {
      for (const testId of ['game-card-hash-racing', 'entry-duel', 'entry-team', 'entry-stages', 'entry-chest']) {
        await page.waitForSelector(`[data-testid="${testId}"]`, { timeout: 15000 });
      }
      const text = await page.locator('body').innerText();
      check(text.includes('哈希赛车'), '游戏大厅展示哈希赛车卡片');
      check(text.includes('V1.0 更多玩法'), '游戏大厅展示 V1.0 更多玩法入口');
    },
  },
  {
    path: '/games/hash-racing',
    ready: 'text=本轮承诺哈希',
    label: '哈希赛车',
    assert: async (page) => {
      const text = await page.locator('body').innerText();
      check(text.includes('哈希赛车'), '哈希赛车页标题/名称存在');
      check(text.includes('本轮承诺哈希'), '哈希赛车页展示承诺哈希');
    },
  },
  {
    path: '/puzzles',
    ready: '[data-testid="puzzle-card"]',
    label: '每日哈希解谜（实际路径 /puzzles；/games/hash-puzzle 非有效游戏码）',
    assert: async (page) => {
      const text = await page.locator('body').innerText();
      check(text.includes('每日哈希解谜'), '解谜页标题存在');
    },
  },
  {
    path: '/duel',
    ready: '[data-testid="duel-create"]',
    label: '好友对战',
    screenshot: 'duel-light-390.png',
    assert: async (page) => {
      await page.waitForSelector('[data-testid="duel-join"]', { timeout: 15000 });
      const text = await page.locator('body').innerText();
      check(text.includes('好友对战'), '好友对战页标题存在');
    },
  },
  {
    path: '/team',
    ready: '#team-name',
    label: '团队挑战',
    assert: async (page) => {
      await page.waitForSelector('#team-join-code', { timeout: 15000 });
      const text = await page.locator('body').innerText();
      check(text.includes('团队挑战'), '团队挑战页标题存在');
    },
  },
  {
    path: '/stages',
    ready: '[data-testid="stages-summary"]',
    label: '哈希闯关',
    assert: async (page) => {
      await page.waitForSelector('[data-testid="stage-card-1"]', { timeout: 15000 });
      const text = await page.locator('body').innerText();
      check(text.includes('哈希闯关'), '哈希闯关页标题存在');
    },
  },
  {
    path: '/chest',
    ready: '[data-testid="chest-card-explore_basic"]',
    label: '探索宝箱',
    screenshot: 'chest-light-390.png',
    assert: async (page) => {
      await page.waitForSelector('[data-testid="chest-card-explore_frame"]', { timeout: 15000 });
      await page.waitForSelector('[data-testid="chest-free-notice"]', { timeout: 15000 });
      const sumBasic = await page.locator('[data-testid="chest-loot-sum-explore_basic"]').innerText();
      const sumFrame = await page.locator('[data-testid="chest-loot-sum-explore_frame"]').innerText();
      check(sumBasic.includes('100'), `explore_basic 公开概率合计显示 100（实际 ${sumBasic}）`);
      check(sumFrame.includes('100'), `explore_frame 公开概率合计显示 100（实际 ${sumFrame}）`);
      const text = await page.locator('body').innerText();
      check(text.includes('探索宝箱'), '探索宝箱页标题存在');
    },
  },
  {
    path: '/points',
    ready: 'h1:has-text("积分中心")',
    label: '积分中心',
    assert: async (page) => {
      const text = await page.locator('body').innerText();
      check(text.includes('成长等级'), '积分页展示成长等级');
      check(text.includes('积分明细'), '积分页展示积分明细');
    },
  },
  {
    path: '/tasks',
    ready: 'h1:has-text("任务中心")',
    label: '任务中心',
    assert: async (page) => {
      const text = await page.locator('body').innerText();
      check(text.includes('新手任务'), '任务页展示新手任务');
      check(text.includes('每日任务'), '任务页展示每日任务');
    },
  },
  {
    path: '/me',
    ready: 'text=个人设置',
    label: '我的',
    assert: async (page) => {
      const text = await page.locator('body').innerText();
      check(text.includes('v0.2.0'), '「我的」页展示版本 v0.2.0');
      check(text.includes('M4 / V1.0'), '「我的」页展示阶段 M4 / V1.0（最新 main R-22）');
    },
  },
];

const screenshots: string[] = [];
const report: string[] = [];
const bundle = await createApp({ config: loadConfig(env) });
let listening = false;
let browser: Browser | null = null;

try {
  await bundle.app.listen({ host: '127.0.0.1', port: PORT });
  listening = true;
  check((await call('GET', '/api/health')).status === 200, 'health 200');

  const rootLogin = await call('POST', '/api/admin/login', undefined, {
    username: TEST_ADMIN_USERNAME,
    password: TEST_ADMIN_PASSWORD,
  });
  check(rootLogin.status === 200, 'root admin login');
  const adminToken = rootLogin.body.token as string;

  // 隔离库开启全部 23 个开关（v04.rewards 需先 approve），复刻线上状态。
  for (const key of ALL_FLAGS) {
    let res = await call('PATCH', `/api/admin/features/${key}`, adminToken, { enabled: true });
    if (res.status === 403 && res.body?.code === 'FEATURE_APPROVAL_REQUIRED') {
      const approve = await call('POST', `/api/admin/features/${key}/approve`, adminToken, {});
      check(approve.status === 200, `approve ${key} (${approve.status})`);
      res = await call('PATCH', `/api/admin/features/${key}`, adminToken, { enabled: true });
    }
    check(res.status === 200 && res.body.feature.enabled === true, `enable ${key} (${res.status})`);
  }
  const flagsAfter = await call('GET', '/api/admin/features', adminToken);
  check(
    flagsAfter.body.items.length === 23 && flagsAfter.body.items.every((f: any) => f.enabled === true),
    '隔离库 23/23 开关 enabled',
  );

  for (const code of ['hash-racing', 'hash-color', 'lucky-wheel', 'hash-flip']) {
    const res = await call('PATCH', `/api/admin/games/${code}`, adminToken, { enabled: true });
    check(res.status === 200, `enable game module ${code} (${res.status})`);
  }
  for (const chest of ['explore_basic', 'explore_frame']) {
    const res = await call('PATCH', `/api/admin/chests/${chest}`, adminToken, { enabled: true });
    check(res.status === 200, `enable chest ${chest} (${res.status})`);
  }

  const login = await call('POST', '/api/auth/telegram', undefined, { initData: makeInitData(profile) });
  check(login.status === 200, `web user login (${login.status})`);

  browser = await chromium.launch({ executablePath: CHROME, headless: true });

  await runCheck('390×844 真实 Chrome：11 条路由无横向溢出 / 无 console error / 关键元素存在', async () => {
    const { context, page } = await newWebContext(browser!);
    const errors = attachErrorTrackers(page);
    try {
      for (const route of routes) {
        const consoleMark = errors.consoleErrors.length;
        const failedMark = errors.failedResponses.length;
        await page.goto(`${BASE}${route.path}`, { waitUntil: 'networkidle' });
        await page.waitForSelector(route.ready, { timeout: 15000 });
        const overflow = await overflowOf(page);
        check(overflow <= 1, `${route.path} 横向溢出 delta=${overflow}`);
        if (route.assert) await route.assert(page);
        const routeConsole = errors.consoleErrors
          .slice(consoleMark)
          .filter((text) => !/Failed to load resource/.test(text));
        check(routeConsole.length === 0, `${route.path} console error 0（${routeConsole.join(' | ')}）`);
        const routeFailed = errors.failedResponses.slice(failedMark).filter((entry) => !allowedFailure(entry));
        check(routeFailed.length === 0, `${route.path} 无意外失败请求（${routeFailed.join(' | ')}）`);
        report.push(`${route.path} (${route.label}): overflow=${overflow}, consoleErrors=0, keyElements=ok`);
        if (route.screenshot) {
          const file = `${OUT_DIR}/${route.screenshot}`;
          await page.screenshot({ path: file, fullPage: true });
          screenshots.push(file);
          report.push(`screenshot ${file}`);
        }
      }
    } finally {
      await context.close();
    }
  });

  const failed = results.filter((r) => !r.pass);
  const webIndex = readFileSync(`${WEB_DIST}/index.html`, 'utf8');
  const webAssets = Array.from(webIndex.matchAll(/assets\/index-[A-Za-z0-9_-]+\.(?:js|css)/g)).map((m) => m[0]);
  const summary = {
    generatedAt: new Date().toISOString(),
    base: BASE,
    chrome: CHROME,
    viewport: '390x844',
    isolated: { port: PORT, pgliteDir: DB_DIR, webDist: WEB_DIST, adminDist: ADMIN_DIST },
    buildAssets: webAssets,
    flagsEnabledInIsolatedDb: 23,
    chestsEnabledInIsolatedDb: ['explore_basic', 'explore_frame'],
    routes: routes.map((r) => r.path),
    screenshots,
    checks: results,
    assertions,
    passed: results.length - failed.length,
    failed: failed.length,
    report,
  };
  writeFileSync(`${OUT_DIR}/browser-results.json`, JSON.stringify(summary, null, 2));
  writeFileSync(`${OUT_DIR}/browser-report.txt`, report.join('\n') + '\n');
  console.log(`\n=== OPS-F08 browser acceptance: ${summary.passed}/${results.length} checks, ${assertions} assertions, ${failed.length} FAIL ===`);
  for (const line of report) console.log(line);
  if (failed.length) {
    for (const f of failed) console.log(`FAILED ${f.name}: ${f.detail}`);
    process.exitCode = 1;
  }
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (listening) await bundle.app.close().catch(() => undefined);
  else await bundle.close().catch(() => undefined);
  await new Promise((r) => setTimeout(r, 100));
  rmSync(DB_DIR, { recursive: true, force: true });
}
process.exit(results.some((r) => !r.pass) ? 1 : 0);
