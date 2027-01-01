/**
 * M5-F05（收藏页 /collection）/ M5-F06（通知设置分类开关）/ M5-F08（可访问性与弱网）真实浏览器复核（隔离环境）：
 * 4010 端口 + artifacts/tmp-pglite-m5f3 + /tmp 内临时构建产物。
 * 不触碰线上 4000 / .pglite / .env / dist / 线上功能开关。
 * 运行前先构建临时前端：
 *   pnpm --filter web exec vite build --outDir /tmp/hash-m5f5-web-dist --emptyOutDir
 *   pnpm --filter admin exec vite build --outDir /tmp/hash-m5f5-admin-dist --emptyOutDir
 * 运行：pnpm exec tsx scripts/m5-f05-f06-f08-acceptance-browser.ts
 */
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import {
  seasonTasks,
  seasons,
  userAchievements,
  userCosmetics,
  userSeasonClaims,
  userStageProgress,
} from '@hash-play/database';
import { createTestApp, makeInitData, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME } from '../tests/helpers';

const PORT = 4010;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_DIR = 'artifacts/tmp-pglite-m5f3';
const SHOTS = 'docs/evidence/m5-f05-f06';
const WEB_DIST = '/tmp/hash-m5f5-web-dist';
const ADMIN_DIST = '/tmp/hash-m5f5-admin-dist';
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
  alice: { id: 982101, first_name: 'Alice', username: 'm5f5alice', language_code: 'zh' },
  bob: { id: 982102, first_name: 'Bob', username: 'm5f5bob', language_code: 'zh' },
  english: { id: 982103, first_name: 'Eve', username: 'm5f5eve', language_code: 'en' },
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
  options: { reducedMotion?: 'reduce' } = {},
): Promise<{ context: BrowserContext; page: Page; requests: string[] }> {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    colorScheme,
    ...(options.reducedMotion ? { reducedMotion: options.reducedMotion } : {}),
  });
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
  await context.route('**/telegram-web-app.js', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: telegramStub }),
  );
  await context.addInitScript({
    content: `window.__name = function (target) { return target; };\n${telegramStub}`,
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
  allowedExtra: string[] = [],
) {
  const realConsole = consoleErrors.filter((text) => !/Failed to load resource/.test(text));
  check(realConsole.length === 0, `${label}: 控制台无页面错误（${realConsole.join(' | ')}）`);
  check(
    failedResponses.every(
      (entry) =>
        entry.endsWith('/favicon.ico') ||
        entry === '404 /api/auth/dev' ||
        allowedExtra.includes(entry),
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

/** 页面内计算对比度（sRGB 相对亮度，与 scripts/design-v2-acceptance-browser.ts 同口径） */
async function contrastOf(page: Page, kind: 'body' | 'muted') {
  return page.evaluate((k) => {
    const parse = (value: string): [number, number, number] | null => {
      const m = value.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const parts = m[1].split(',').map((p) => parseFloat(p.trim()));
      if (parts.length < 3) return null;
      return [parts[0], parts[1], parts[2]];
    };
    const alpha = (value: string): number => {
      const m = value.match(/rgba\(([^)]+)\)/);
      if (!m) return 1;
      const parts = m[1].split(',').map((p) => parseFloat(p.trim()));
      return parts.length >= 4 ? parts[3] : 1;
    };
    const lum = (rgb: [number, number, number]) => {
      const f = (c: number) => {
        const x = c / 255;
        return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
    };
    const blend = (fg: [number, number, number], bg: [number, number, number], a: number): [number, number, number] => [
      fg[0] * a + bg[0] * (1 - a),
      fg[1] * a + bg[1] * (1 - a),
      fg[2] * a + bg[2] * (1 - a),
    ];
    const effectiveBg = (el: Element | null): [number, number, number] => {
      let node: Element | null = el;
      const layers: Array<{ rgb: [number, number, number]; a: number }> = [];
      while (node) {
        const cs = getComputedStyle(node);
        const rgb = parse(cs.backgroundColor);
        const a = alpha(cs.backgroundColor);
        if (rgb && a > 0) layers.push({ rgb, a });
        node = node.parentElement;
      }
      let base: [number, number, number] = [255, 255, 255];
      for (let i = layers.length - 1; i >= 0; i -= 1) {
        base = blend(layers[i].rgb, base, layers[i].a);
      }
      return base;
    };
    const target =
      k === 'body'
        ? document.querySelector('main h1') ?? document.querySelector('h1') ?? document.body
        : document.querySelector('main .text-muted-foreground') ?? document.querySelector('main p');
    if (!target) return { ratio: 0, fg: '', bg: '' };
    const cs = getComputedStyle(target);
    const fgRaw = parse(cs.color);
    const bg = effectiveBg(target);
    const fg = fgRaw ? blend(fgRaw, bg, alpha(cs.color)) : ([0, 0, 0] as [number, number, number]);
    const l1 = lum(fg);
    const l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    return { ratio: Number(ratio.toFixed(2)), fg: cs.color, bg: `rgb(${bg.map((n) => Math.round(n)).join(', ')})` };
  }, kind);
}

async function assertContrast(page: Page, label: string) {
  const body = await contrastOf(page, 'body');
  const muted = await contrastOf(page, 'muted');
  check(body.ratio >= 4.5, `${label}: 正文对比度 ≥4.5（实际 ${body.ratio}）`);
  check(muted.ratio >= 4.5, `${label}: 辅助文案对比度 ≥4.5（实际 ${muted.ratio}）`);
}

/** 触控目标 ≥44px（仅检查可见的交互元素） */
async function assertTouchTargets(page: Page, label: string) {
  const bad = await page.evaluate(() => {
    const nodes = Array.from(
      document.querySelectorAll(
        'main button, main a, main [role="switch"], main [role="tab"], header a, header button, nav a',
      ),
    );
    const offenders: string[] = [];
    for (const el of nodes) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const name = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24);
      if (r.width < 43.5 || r.height < 43.5) {
        offenders.push(`${el.tagName}[${name}] ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    }
    return offenders;
  });
  check(bad.length === 0, `${label}: 触控目标 ≥44px（${bad.join(' | ')}）`);
}

/** 标题层级 / aria 地标 / 可访问名称 */
async function assertA11yStructure(page: Page, label: string) {
  const info = await page.evaluate(() => {
    const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6')).map((el) => Number(el.tagName[1]));
    let noSkip = true;
    let prev = 0;
    for (const level of headings) {
      if (prev > 0 && level > prev + 1) noSkip = false;
      prev = level;
    }
    const unnamedButtons = Array.from(document.querySelectorAll('main button'))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        return (el.getAttribute('aria-label') || el.textContent || '').trim().length === 0;
      })
      .length;
    const labeled = Array.from(document.querySelectorAll('[aria-labelledby]'));
    const danglingLabels = labeled.filter((el) => {
      const id = el.getAttribute('aria-labelledby') ?? '';
      return !id || !document.getElementById(id);
    }).length;
    const switches = Array.from(document.querySelectorAll('[role="switch"]'));
    const badSwitches = switches.filter((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      return el.getAttribute('aria-checked') === null;
    }).length;
    return {
      h1: document.querySelectorAll('h1').length,
      mains: document.querySelectorAll('main').length,
      noSkip,
      unnamedButtons,
      danglingLabels,
      badSwitches,
      headingLevels: headings.join(','),
    };
  });
  check(info.mains === 1, `${label}: 唯一 main 地标（实际 ${info.mains}）`);
  check(info.h1 === 1, `${label}: 每页唯一 h1（实际 ${info.h1}）`);
  check(info.noSkip, `${label}: 标题层级不跳级（${info.headingLevels}）`);
  check(info.unnamedButtons === 0, `${label}: 按钮均有可访问名称（${info.unnamedButtons} 个缺失）`);
  check(info.danglingLabels === 0, `${label}: aria-labelledby 引用均有效（${info.danglingLabels} 个悬空）`);
  check(info.badSwitches === 0, `${label}: switch 均有 aria-checked（${info.badSwitches} 个缺失）`);
}

/** 键盘焦点可见 */
async function assertFocusVisible(page: Page, label: string) {
  await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    active?.blur?.();
  });
  await page.keyboard.press('Tab');
  const focus = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const before = getComputedStyle(el, '::before');
    return {
      tag: el.tagName,
      name: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24),
      focusVisible: el.matches(':focus-visible'),
      hasOutline: cs.outlineStyle !== 'none' && cs.outlineWidth !== '0px',
      hasShadow: cs.boxShadow !== 'none',
      hasBeforeRing: before.boxShadow !== 'none' && before.boxShadow !== '',
      visible: r.width > 0 && r.height > 0,
    };
  });
  check(focus !== null && focus.visible, `${label}: Tab 可聚焦到可见元素`);
  check(focus !== null && focus.focusVisible, `${label}: 焦点匹配 :focus-visible`);
  check(
    focus !== null && (focus.hasOutline || focus.hasShadow || focus.hasBeforeRing),
    `${label}: 焦点有可见样式（outline/shadow）`,
  );
}

async function assertReducedMotionVisible(page: Page, selector: string, label: string) {
  const info = await page.evaluate((sel) => {
    const target = document.querySelector(sel);
    if (!target) return { found: false, opacity: 0, width: 0, height: 0 };
    const cs = getComputedStyle(target);
    const r = target.getBoundingClientRect();
    const animated = document.querySelector('.stagger-item, .page-enter');
    const animatedOpacity = animated ? getComputedStyle(animated).opacity : '1';
    const animatedTransform = animated ? getComputedStyle(animated).transform : 'none';
    return {
      found: true,
      opacity: Number(cs.opacity),
      width: r.width,
      height: r.height,
      animatedOpacity: Number(animatedOpacity),
      animatedTransform,
    };
  }, selector);
  check(info.found, `${label}: reduced-motion 下目标内容存在`);
  check(
    info.opacity >= 0.99 && info.width > 0 && info.height > 0,
    `${label}: reduced-motion 下内容可见（opacity=${info.opacity}, ${Math.round(info.width)}x${Math.round(info.height)}）`,
  );
  check(info.animatedOpacity >= 0.99, `${label}: reduced-motion 下揭示元素 opacity=1（实际 ${info.animatedOpacity}）`);
  check(
    info.animatedTransform === 'none' || info.animatedTransform === 'matrix(1, 0, 0, 1, 0, 0)',
    `${label}: reduced-motion 下无位移动画（transform=${info.animatedTransform}）`,
  );
}

let browser: Browser | null = null;
const screenshots: string[] = [];

try {
  await ctx.bundle.app.listen({ host: '127.0.0.1', port: PORT });
  check((await call('GET', '/api/health')).status === 200, 'health 200');

  const rootLogin = await call('POST', '/api/admin/login', undefined, {
    username: TEST_ADMIN_USERNAME,
    password: TEST_ADMIN_PASSWORD,
  });
  check(rootLogin.status === 200, 'root admin login');
  const adminToken = rootLogin.body.token as string;

  const alice = await login(profiles.alice);
  const bob = await login(profiles.bob);
  const english = await login(profiles.english);

  // ---------- 1. 默认关闭态（API 事实） ----------
  const flagsOffRes = await call('GET', '/api/features', alice.token);
  for (const key of ['v11.collection', 'v11.notify_prefs']) {
    eq(
      flagsOffRes.body.items.find((item: any) => item.key === key)?.enabled,
      false,
      `默认 ${key} 关闭`,
    );
  }
  const colOff = await call('GET', '/api/collection', alice.token);
  eq(colOff.status, 403, 'flag 关 GET /api/collection 403');
  eq(colOff.body.code, 'FEATURE_DISABLED', 'flag 关收藏错误码 FEATURE_DISABLED');
  const prefOff = await call('GET', '/api/me/notification-prefs', alice.token);
  eq(prefOff.status, 403, 'flag 关 GET /api/me/notification-prefs 403');
  eq(prefOff.body.code, 'FEATURE_DISABLED', 'flag 关通知偏好错误码 FEATURE_DISABLED');

  browser = await chromium.launch({ executablePath: CHROME, headless: true });

  // ---------- 2. Flag 关闭态：零入口零请求 + 直链 /collection 未开放 ----------
  const offCtx = await newWebContext(browser, profiles.alice, 'light');
  const offErrors = attachErrorTrackers(offCtx.page);
  await offCtx.page.goto(`${BASE}/me`, { waitUntil: 'networkidle' });
  await offCtx.page.waitForFunction(() => document.body.innerText.includes('个人设置'), undefined, {
    timeout: 15000,
  });
  check((await offCtx.page.locator('[data-testid="me-link-collection"]').count()) === 0, 'flag 关「我的」无收藏入口');
  check((await offCtx.page.locator('[data-testid="notify-prefs"]').count()) === 0, 'flag 关「我的」无通知分类开关');
  eq(await offCtx.page.locator('[role="switch"]').count(), 1, 'flag 关「我的」仅保留既有总开关');
  check(!offCtx.requests.includes('/api/collection'), 'flag 关「我的」不请求 /api/collection');
  check(
    !offCtx.requests.includes('/api/me/notification-prefs'),
    'flag 关「我的」不请求 /api/me/notification-prefs',
  );
  await assertNoOverflow(offCtx.page, 'flag 关 /me');
  await assertBannedClean(offCtx.page, 'flag 关 /me');

  await offCtx.page.goto(`${BASE}/collection`, { waitUntil: 'networkidle' });
  await offCtx.page.waitForSelector('[data-testid="collection-unavailable"]', { timeout: 15000 });
  check(
    (await offCtx.page.locator('[data-testid="collection-unavailable"]').innerText()).includes('该功能暂未开放'),
    'flag 关 /collection 显示未开放说明',
  );
  check(!offCtx.requests.includes('/api/collection'), 'flag 关直链 /collection 零业务请求');
  await assertNoOverflow(offCtx.page, 'flag 关 /collection');
  await assertBannedClean(offCtx.page, 'flag 关 /collection');
  assertNoUnexpectedErrors('web flag off', offErrors.consoleErrors, offErrors.failedResponses);
  await offCtx.context.close();

  // ---------- 3. 仅在隔离库开启 v11 开关并准备真实数据 ----------
  for (const key of ['v11.collection', 'v11.notify_prefs', 'v11.seasons', 'v11.leaderboard']) {
    const flagRes = await call('PATCH', `/api/admin/features/${key}`, adminToken, { enabled: true });
    check(
      flagRes.status === 200 && flagRes.body.feature.enabled === true,
      `隔离库启用 ${key}（${flagRes.status} ${JSON.stringify(flagRes.body)}）`,
    );
  }

  // alice：真实事实数据（已解锁 1 成就 / 拥有 2 装饰 / 通关 1 关卡 / 历史赛季已领 2 任务）
  const unlockedAt = new Date('2027-01-01T03:00:00.000Z');
  await ctx.bundle.db.insert(userAchievements).values({
    userId: alice.user.id,
    achievementCode: 'first_round',
    unlockedAt,
    claimedAt: unlockedAt,
  });
  await ctx.bundle.db.insert(userCosmetics).values([
    { userId: alice.user.id, cosmeticCode: 'avatar_nova' },
    { userId: alice.user.id, cosmeticCode: 'frame_gold' },
  ]);
  await ctx.bundle.db.insert(userStageProgress).values({
    userId: alice.user.id,
    stageNo: 1,
    bestRoll: 10,
    clearedAt: new Date('2027-01-01T04:00:00.000Z'),
    claimedAt: null,
  });
  const allSeasons = await ctx.bundle.db.select().from(seasons);
  const seededSeason = allSeasons.find((row) => row.code === 'v11_s1_free');
  check(Boolean(seededSeason), '隔离库存在种子赛季 v11_s1_free');
  const tasks = (await ctx.bundle.db.select().from(seasonTasks)).filter(
    (row) => row.seasonId === seededSeason!.id,
  );
  check(tasks.length >= 2, '种子赛季至少有 2 个任务');
  await ctx.bundle.db.insert(userSeasonClaims).values([
    { userId: alice.user.id, seasonId: seededSeason!.id, taskId: tasks[0]!.id },
    { userId: alice.user.id, seasonId: seededSeason!.id, taskId: tasks[1]!.id },
  ]);

  const aliceCollection = await call('GET', '/api/collection', alice.token);
  check(aliceCollection.status === 200, 'GET /api/collection 200');
  eq(aliceCollection.body.achievements.unlockedCount, 1, 'alice 已解锁成就 1');
  eq(aliceCollection.body.cosmetics.ownedCount, 2, 'alice 已拥有装饰 2');
  eq(aliceCollection.body.stages.clearedCount, 1, 'alice 已通关关卡 1');
  eq(aliceCollection.body.seasons.claimedTaskCount, 2, 'alice 已领赛季任务 2');
  const achTotal = aliceCollection.body.achievements.totalCount as number;
  const cosTotal = aliceCollection.body.cosmetics.totalCount as number;
  const stageTotal = aliceCollection.body.stages.totalCount as number;
  const collectionText = JSON.stringify(aliceCollection.body);
  check(!/telegramId|username|userId/i.test(collectionText), '收藏响应零敏感字段');

  const bobCollection = await call('GET', '/api/collection', bob.token);
  eq(bobCollection.body.achievements.unlockedCount, 0, 'bob 空数据成就 0');
  eq(bobCollection.body.cosmetics.ownedCount, 0, 'bob 空数据装饰 0');
  eq(bobCollection.body.stages.clearedCount, 0, 'bob 空数据闯关 0');
  eq(bobCollection.body.seasons.claimedTaskCount, 0, 'bob 空数据赛季 0');

  // ---------- 4. Alice 浅色 390×844：通知设置 + 收藏页 + 新路由 a11y ----------
  const aliceLight = await newWebContext(browser, profiles.alice, 'light');
  const aliceErrors = attachErrorTrackers(aliceLight.page);
  const patchBodies: any[] = [];
  aliceLight.page.on('request', (req) => {
    if (
      new URL(req.url()).pathname === '/api/me/notification-prefs' &&
      req.method() === 'PATCH'
    ) {
      patchBodies.push(req.postDataJSON());
    }
  });

  // 「我的」：收藏入口 + 通知设置 4 类开关
  await aliceLight.page.goto(`${BASE}/me`, { waitUntil: 'networkidle' });
  const collectionLink = '[data-testid="me-link-collection"]';
  await aliceLight.page.waitForSelector(collectionLink, { timeout: 15000 });
  check(
    (await aliceLight.page.locator(collectionLink).getAttribute('href')) === '/collection',
    'flag 开「我的」渲染收藏入口 → /collection',
  );
  await aliceLight.page.waitForSelector('[data-testid="notify-pref-switch-task"]', { timeout: 15000 });
  eq(await aliceLight.page.locator('[data-testid="notify-prefs"] [role="switch"]').count(), 4, '通知设置渲染 4 个分类开关');
  for (const cat of ['task', 'social', 'season', 'system']) {
    check(
      (await aliceLight.page.locator(`[data-testid="notify-pref-row-${cat}"]`).count()) === 1,
      `通知设置渲染「${cat}」分类行`,
    );
  }
  eq(
    await aliceLight.page.locator('[data-testid="notify-pref-switch-system"]').getAttribute('aria-checked'),
    'true',
    '系统类开关固定开启 aria-checked=true',
  );
  check(
    await aliceLight.page.locator('[data-testid="notify-pref-switch-system"]').isDisabled(),
    '系统类开关置灰不可点击',
  );
  check(
    (await aliceLight.page.locator('[data-testid="notify-pref-system-locked"]').innerText()).includes(
      '系统类通知固定开启，无法关闭',
    ),
    '系统类开关显示不可关闭说明',
  );

  // 关闭 task → PATCH 只传 taskEnabled
  const taskSwitch = aliceLight.page.locator('[data-testid="notify-pref-switch-task"]');
  eq(await taskSwitch.getAttribute('aria-checked'), 'true', 'task 开关初始为开');
  await taskSwitch.click();
  await aliceLight.page.waitForFunction(
    () => document.body.innerText.includes('通知偏好已保存'),
    undefined,
    { timeout: 15000 },
  );
  eq(await taskSwitch.getAttribute('aria-checked'), 'false', 'task 开关关闭后 aria-checked=false');
  eq(patchBodies.length, 1, '仅发送 1 次通知偏好 PATCH');
  eq(patchBodies[0], { taskEnabled: false }, 'PATCH 只传变化的 taskEnabled，不含 systemEnabled');
  const prefsAfter = await call('GET', '/api/me/notification-prefs', alice.token);
  check(prefsAfter.status === 200 && prefsAfter.body.taskEnabled === false, '后端已保存 taskEnabled=false');
  eq(prefsAfter.body.systemEnabled, true, '后端 systemEnabled 恒为 true');
  await aliceLight.page.waitForTimeout(400);
  await assertNoOverflow(aliceLight.page, '浅色 /me（通知设置）');
  await assertBannedClean(aliceLight.page, '浅色 /me（通知设置）');
  await aliceLight.page.screenshot({ path: `${SHOTS}/me-notify-390-light.png`, fullPage: true });
  screenshots.push('me-notify-390-light.png');

  // 刷新后保持持久化
  await aliceLight.page.reload({ waitUntil: 'networkidle' });
  await aliceLight.page.waitForSelector('[data-testid="notify-pref-switch-task"]', { timeout: 15000 });
  eq(
    await aliceLight.page.locator('[data-testid="notify-pref-switch-task"]').getAttribute('aria-checked'),
    'false',
    '刷新后 task 开关保持关闭（真实持久化）',
  );

  // 点击收藏入口 → /collection
  await aliceLight.page.click(collectionLink);
  await aliceLight.page.waitForFunction(() => location.pathname === '/collection', undefined, {
    timeout: 15000,
  });
  await aliceLight.page.waitForSelector('[data-testid="collection-achievements"]', { timeout: 15000 });
  check(aliceLight.requests.includes('/api/collection'), '/collection 读取 GET /api/collection');
  eq(
    (await aliceLight.page.locator('[data-testid="collection-achievements-count"]').innerText()).trim(),
    `已解锁 1 / ${achTotal}`,
    '收藏页成就收集度与 API 一致（1 / total）',
  );
  eq(
    (await aliceLight.page.locator('[data-testid="collection-cosmetics-count"]').innerText()).trim(),
    `已拥有 2 / ${cosTotal}`,
    '收藏页装饰收集度与 API 一致（2 / total）',
  );
  eq(
    (await aliceLight.page.locator('[data-testid="collection-stages-count"]').innerText()).trim(),
    `已通关 1 / ${stageTotal}`,
    '收藏页闯关计数与 API 一致（1 / total）',
  );
  eq(
    (await aliceLight.page.locator('[data-testid="collection-seasons-count"]').innerText()).trim(),
    '已领赛季任务 2',
    '收藏页赛季计数与 API 一致（2）',
  );
  eq(
    (await aliceLight.page.locator('[data-testid="collection-achievement-first_round"]').getAttribute('data-unlocked')),
    'true',
    'first_round 成就为已解锁',
  );
  check(
    (await aliceLight.page.locator('[data-testid="collection-achievement-first_round"]').innerText()).includes(
      '首次挑战',
    ),
    '成就名称来自 nameKey i18n（首次挑战）',
  );
  check(
    (await aliceLight.page.locator('[data-testid="collection-achievement-first_round"]').innerText()).includes(
      '解锁于 2027-01-01 10:00',
    ),
    '已解锁成就展示解锁时间（UTC+7）',
  );
  check(
    (await aliceLight.page.locator('[data-testid="collection-achievement-status-rounds_10"]').innerText()).trim() ===
      '未解锁',
    '未解锁成就显示「未解锁」',
  );
  check(
    (await aliceLight.page.locator('[data-testid="collection-cosmetic-avatar_nova"]').getAttribute('data-owned')) ===
      'true',
    'avatar_nova 装饰为已拥有',
  );
  check(
    await aliceLight.page
      .locator('[data-testid="collection-cosmetic-avatar_nova"] svg[data-cosmetic-asset="avatar_nova"]')
      .count() === 1,
    '装饰复用 CosmeticIcon 内置 SVG（avatar_nova）',
  );
  check(
    (await aliceLight.page.locator('[data-testid="collection-cosmetic-avatar_default"]').getAttribute('data-owned')) ===
      'false',
    'avatar_default 装饰为未拥有',
  );
  check(
    (await aliceLight.page.locator('[data-testid="collection-cosmetic-frame_gold"] svg[data-cosmetic-type="frame"]').count()) ===
      1,
    '头像框装饰复用 CosmeticIcon（frame_gold）',
  );
  eq(await aliceLight.page.evaluate(() => document.querySelectorAll('main img').length), 0, '收藏页无外链图片请求');
  eq(await aliceLight.page.locator('main a').count(), 0, '收藏页主内容无链接入口');
  eq(await aliceLight.page.locator('main button').count(), 1, '收藏页主内容仅有刷新按钮（只读）');
  check(
    (await aliceLight.page.locator('main button').first().getAttribute('aria-label')) === '刷新',
    '收藏页唯一按钮为刷新（aria-label=刷新）',
  );
  for (const id of ['achievements', 'cosmetics', 'stages', 'seasons']) {
    check(
      (await aliceLight.page.locator(`[data-testid="collection-${id}"]`).count()) === 1,
      `收藏页渲染「${id}」分组卡片`,
    );
  }
  eq(
    await aliceLight.page.locator('[data-testid="collection-stages"] h2').count(),
    1,
    '收藏页分组使用 h2 标题',
  );
  await assertA11yStructure(aliceLight.page, '浅色 /collection');
  await assertFocusVisible(aliceLight.page, '浅色 /collection');
  await aliceLight.page.waitForTimeout(500);
  await assertContrast(aliceLight.page, '浅色 /collection');
  await assertNoOverflow(aliceLight.page, '浅色 /collection');
  await assertBannedClean(aliceLight.page, '浅色 /collection');
  await assertTouchTargets(aliceLight.page, '浅色 /collection');
  await aliceLight.page.screenshot({ path: `${SHOTS}/collection-390-light.png`, fullPage: true });
  screenshots.push('collection-390-light.png');

  // 新路由 /season 与 /leaderboard（M5-F08 纳入验收）
  await aliceLight.page.goto(`${BASE}/season`, { waitUntil: 'networkidle' });
  await aliceLight.page.waitForSelector('[data-testid="season-header"], [data-testid="season-empty"]', {
    timeout: 15000,
  });
  const seasonText = await bodyText(aliceLight.page);
  check(seasonText.includes('免费赛季'), '/season 展示真实赛季页标题');
  check(aliceLight.requests.includes('/api/seasons/current'), '/season 读取 GET /api/seasons/current');
  await assertA11yStructure(aliceLight.page, '浅色 /season');
  await assertFocusVisible(aliceLight.page, '浅色 /season');
  await aliceLight.page.waitForTimeout(400);
  await assertContrast(aliceLight.page, '浅色 /season');
  await assertNoOverflow(aliceLight.page, '浅色 /season');
  await assertBannedClean(aliceLight.page, '浅色 /season');
  await assertTouchTargets(aliceLight.page, '浅色 /season');

  await aliceLight.page.goto(`${BASE}/leaderboard`, { waitUntil: 'networkidle' });
  await aliceLight.page.waitForSelector('[data-testid="leaderboard-me"]', { timeout: 15000 });
  check((await bodyText(aliceLight.page)).includes('真实榜单'), '/leaderboard 展示真实榜单页标题');
  await assertA11yStructure(aliceLight.page, '浅色 /leaderboard');
  await assertFocusVisible(aliceLight.page, '浅色 /leaderboard');
  await aliceLight.page.waitForTimeout(400);
  await assertContrast(aliceLight.page, '浅色 /leaderboard');
  await assertNoOverflow(aliceLight.page, '浅色 /leaderboard');
  await assertBannedClean(aliceLight.page, '浅色 /leaderboard');
  await assertTouchTargets(aliceLight.page, '浅色 /leaderboard');

  assertNoUnexpectedErrors('web light', aliceErrors.consoleErrors, aliceErrors.failedResponses);
  await aliceLight.context.close();

  // ---------- 5. 深色 390×844：/collection、/me 通知设置、/season、/leaderboard ----------
  const darkCtx = await newWebContext(browser, profiles.alice, 'dark');
  const darkErrors = attachErrorTrackers(darkCtx.page);
  await darkCtx.page.goto(`${BASE}/collection`, { waitUntil: 'networkidle' });
  await darkCtx.page.waitForSelector('[data-testid="collection-achievements"]', { timeout: 15000 });
  check(
    await darkCtx.page.evaluate(() => document.documentElement.classList.contains('dark')),
    '深色上下文 html.dark 生效',
  );
  check(
    (await darkCtx.page.locator('[data-testid="collection-achievements-count"]').innerText()).includes(
      `已解锁 1 / ${achTotal}`,
    ),
    '深色 /collection 收集度与 API 一致',
  );
  await assertA11yStructure(darkCtx.page, '深色 /collection');
  await assertFocusVisible(darkCtx.page, '深色 /collection');
  await darkCtx.page.waitForTimeout(500);
  await assertContrast(darkCtx.page, '深色 /collection');
  await assertNoOverflow(darkCtx.page, '深色 /collection');
  await assertBannedClean(darkCtx.page, '深色 /collection');
  await assertTouchTargets(darkCtx.page, '深色 /collection');
  await darkCtx.page.screenshot({ path: `${SHOTS}/collection-390-dark.png`, fullPage: true });
  screenshots.push('collection-390-dark.png');

  await darkCtx.page.goto(`${BASE}/me`, { waitUntil: 'networkidle' });
  await darkCtx.page.waitForSelector('[data-testid="notify-pref-switch-task"]', { timeout: 15000 });
  eq(
    await darkCtx.page.locator('[data-testid="notify-pref-switch-system"]').count(),
    1,
    '深色 /me 渲染系统类开关',
  );
  await darkCtx.page.waitForTimeout(400);
  await assertNoOverflow(darkCtx.page, '深色 /me（通知设置）');
  await assertBannedClean(darkCtx.page, '深色 /me（通知设置）');
  await darkCtx.page.screenshot({ path: `${SHOTS}/me-notify-390-dark.png`, fullPage: true });
  screenshots.push('me-notify-390-dark.png');

  await darkCtx.page.goto(`${BASE}/season`, { waitUntil: 'networkidle' });
  await darkCtx.page.waitForSelector('[data-testid="season-header"], [data-testid="season-empty"]', {
    timeout: 15000,
  });
  await assertA11yStructure(darkCtx.page, '深色 /season');
  await assertFocusVisible(darkCtx.page, '深色 /season');
  await darkCtx.page.waitForTimeout(400);
  await assertContrast(darkCtx.page, '深色 /season');
  await assertNoOverflow(darkCtx.page, '深色 /season');
  await assertBannedClean(darkCtx.page, '深色 /season');
  await assertTouchTargets(darkCtx.page, '深色 /season');

  await darkCtx.page.goto(`${BASE}/leaderboard`, { waitUntil: 'networkidle' });
  await darkCtx.page.waitForSelector('[data-testid="leaderboard-me"]', { timeout: 15000 });
  await assertA11yStructure(darkCtx.page, '深色 /leaderboard');
  await assertFocusVisible(darkCtx.page, '深色 /leaderboard');
  await darkCtx.page.waitForTimeout(400);
  await assertContrast(darkCtx.page, '深色 /leaderboard');
  await assertNoOverflow(darkCtx.page, '深色 /leaderboard');
  await assertBannedClean(darkCtx.page, '深色 /leaderboard');
  await assertTouchTargets(darkCtx.page, '深色 /leaderboard');

  assertNoUnexpectedErrors('web dark', darkErrors.consoleErrors, darkErrors.failedResponses);
  await darkCtx.context.close();

  // ---------- 6. reduced-motion：新路由内容可见 ----------
  const rmCtx = await newWebContext(browser, profiles.alice, 'light', { reducedMotion: 'reduce' });
  const rmErrors = attachErrorTrackers(rmCtx.page);
  await rmCtx.page.goto(`${BASE}/collection`, { waitUntil: 'networkidle' });
  await rmCtx.page.waitForSelector('[data-testid="collection-achievements"]', { timeout: 15000 });
  await assertReducedMotionVisible(rmCtx.page, '[data-testid="collection-achievements"]', 'reduced-motion /collection');
  await assertNoOverflow(rmCtx.page, 'reduced-motion /collection');
  await assertBannedClean(rmCtx.page, 'reduced-motion /collection');

  await rmCtx.page.goto(`${BASE}/season`, { waitUntil: 'networkidle' });
  await rmCtx.page.waitForSelector('[data-testid="season-header"], [data-testid="season-empty"]', {
    timeout: 15000,
  });
  await assertReducedMotionVisible(
    rmCtx.page,
    '[data-testid="season-header"], [data-testid="season-empty"]',
    'reduced-motion /season',
  );
  await assertNoOverflow(rmCtx.page, 'reduced-motion /season');

  await rmCtx.page.goto(`${BASE}/leaderboard`, { waitUntil: 'networkidle' });
  await rmCtx.page.waitForSelector('[data-testid="leaderboard-me"]', { timeout: 15000 });
  await assertReducedMotionVisible(rmCtx.page, '[data-testid="leaderboard-me"]', 'reduced-motion /leaderboard');
  await assertNoOverflow(rmCtx.page, 'reduced-motion /leaderboard');
  assertNoUnexpectedErrors('web reduced-motion', rmErrors.consoleErrors, rmErrors.failedResponses);
  await rmCtx.context.close();

  // ---------- 7. 通知偏好保存失败回滚（拦截 PATCH → 400 VALIDATION_ERROR） ----------
  const failCtx = await newWebContext(browser, profiles.alice, 'light');
  const failErrors = attachErrorTrackers(failCtx.page);
  let failNextPatch = true;
  await failCtx.context.route('**/api/me/notification-prefs', async (route) => {
    const req = route.request();
    if (req.method() === 'PATCH' && failNextPatch) {
      failNextPatch = false;
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'VALIDATION_ERROR',
          message: 'Invalid notification preferences',
          requestId: 'm5f6-test',
        }),
      });
      return;
    }
    await route.continue();
  });
  await failCtx.page.goto(`${BASE}/me`, { waitUntil: 'networkidle' });
  await failCtx.page.waitForSelector('[data-testid="notify-pref-switch-social"]', { timeout: 15000 });
  const socialSwitch = failCtx.page.locator('[data-testid="notify-pref-switch-social"]');
  eq(await socialSwitch.getAttribute('aria-checked'), 'true', '失败回滚场景：social 初始为开');
  await socialSwitch.click();
  await failCtx.page.waitForFunction(
    () => document.body.innerText.includes('提交的内容不符合要求'),
    undefined,
    { timeout: 15000 },
  );
  eq(await socialSwitch.getAttribute('aria-checked'), 'true', '保存失败后开关回滚为开启');
  await failCtx.page.waitForFunction(
    () => {
      const el = document.querySelector('[data-testid="notify-pref-switch-social"]') as HTMLButtonElement | null;
      return el !== null && !el.disabled;
    },
    undefined,
    { timeout: 15000 },
  );
  assertNoUnexpectedErrors('web notify rollback', failErrors.consoleErrors, failErrors.failedResponses, [
    '400 /api/me/notification-prefs',
  ]);
  await failCtx.context.close();

  // ---------- 8. 空数据用户（bob）：收藏页空态为 0 ----------
  const bobCtx = await newWebContext(browser, profiles.bob, 'light');
  const bobErrors = attachErrorTrackers(bobCtx.page);
  await bobCtx.page.goto(`${BASE}/collection`, { waitUntil: 'networkidle' });
  await bobCtx.page.waitForSelector('[data-testid="collection-achievements"]', { timeout: 15000 });
  eq(
    (await bobCtx.page.locator('[data-testid="collection-achievements-count"]').innerText()).trim(),
    `已解锁 0 / ${achTotal}`,
    'bob 空数据：已解锁 0 / total',
  );
  eq(
    (await bobCtx.page.locator('[data-testid="collection-cosmetics-count"]').innerText()).trim(),
    `已拥有 0 / ${cosTotal}`,
    'bob 空数据：已拥有 0 / total',
  );
  eq(
    (await bobCtx.page.locator('[data-testid="collection-stages-count"]').innerText()).trim(),
    `已通关 0 / ${stageTotal}`,
    'bob 空数据：已通关 0 / total',
  );
  eq(
    (await bobCtx.page.locator('[data-testid="collection-seasons-count"]').innerText()).trim(),
    '已领赛季任务 0',
    'bob 空数据：已领赛季任务 0',
  );
  eq(
    (await bobCtx.page.locator('[data-testid="collection-seasons-total"]').innerText()).trim(),
    '0',
    'bob 空数据：赛季计数显示 0',
  );
  check(
    (await bobCtx.page.locator('[data-testid="collection-seasons"]').innerText()).includes('暂无赛季领取记录'),
    'bob 空数据：赛季空态说明',
  );
  check(
    (await bobCtx.page.locator('[data-testid="collection-achievement-status-first_round"]').innerText()).trim() ===
      '未解锁',
    'bob 空数据：成就全部未解锁（按真实目录展示，不编造）',
  );
  await assertNoOverflow(bobCtx.page, '空态 /collection');
  await assertBannedClean(bobCtx.page, '空态 /collection');
  assertNoUnexpectedErrors('web bob empty', bobErrors.consoleErrors, bobErrors.failedResponses);
  await bobCtx.context.close();

  // ---------- 9. 英文界面（english 用户） ----------
  const enCtx = await newWebContext(browser, profiles.english, 'light');
  const enErrors = attachErrorTrackers(enCtx.page);
  await enCtx.page.goto(`${BASE}/collection`, { waitUntil: 'networkidle' });
  await enCtx.page.waitForSelector('[data-testid="collection-achievements"]', { timeout: 15000 });
  const enCollection = await bodyText(enCtx.page);
  check(enCollection.includes('My collection'), '英文收藏页标题 My collection');
  check(
    enCollection.includes(`Unlocked 0 / ${achTotal}`) && enCollection.includes(`Owned 0 / ${cosTotal}`),
    '英文收藏页收集度文案正确',
  );
  check(
    enCollection.includes(`Cleared 0 / ${stageTotal}`) && enCollection.includes('Season tasks claimed 0'),
    '英文闯关/赛季计数文案正确',
  );
  await assertNoOverflow(enCtx.page, '英文 /collection');
  await assertBannedClean(enCtx.page, '英文 /collection');

  await enCtx.page.goto(`${BASE}/me`, { waitUntil: 'networkidle' });
  await enCtx.page.waitForSelector('[data-testid="notify-pref-switch-system"]', { timeout: 15000 });
  const enMe = await bodyText(enCtx.page);
  check(enMe.includes('Notification settings'), '英文通知设置标题');
  check(enMe.includes('System notifications always stay on and cannot be disabled'), '英文系统类不可关闭说明');
  check(enMe.includes('My collection'), '英文「我的」收藏入口');
  await assertNoOverflow(enCtx.page, '英文 /me');
  await assertBannedClean(enCtx.page, '英文 /me');
  assertNoUnexpectedErrors('web en', enErrors.consoleErrors, enErrors.failedResponses);
  await enCtx.context.close();

  // 收尾核对：三个测试用户独立
  check(english.user.id !== alice.user.id && bob.user.id !== alice.user.id, '三个测试用户独立');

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
        counts: { achTotal, cosTotal, stageTotal },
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
