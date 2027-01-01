/**
 * M5-F03 / M5-F04 真实浏览器复核（隔离环境）：4010 端口 + artifacts/tmp-pglite-m5f3 + /tmp 内临时构建产物。
 * 不触碰线上 4000 / .pglite / .env / dist / 线上功能开关。
 * 运行前先构建临时前端：
 *   pnpm --filter web exec vite build --outDir /tmp/hash-m5f3-web-dist --emptyOutDir
 *   pnpm --filter admin exec vite build --outDir /tmp/hash-m5f3-admin-dist --emptyOutDir
 * 运行：pnpm exec tsx scripts/m5-f03-f04-acceptance-browser.ts
 */
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { createTestApp, makeInitData, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME } from '../tests/helpers';

const PORT = 4010;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_DIR = 'artifacts/tmp-pglite-m5f3';
const SHOTS = 'docs/evidence/m5-f03-f04';
const WEB_DIST = '/tmp/hash-m5f3-web-dist';
const ADMIN_DIST = '/tmp/hash-m5f3-admin-dist';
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
  alice: { id: 982001, first_name: 'Alice', username: 'm5alice', language_code: 'zh' },
  bob: { id: 982002, first_name: 'Bob', username: 'm5bob', language_code: 'zh' },
  english: { id: 982003, first_name: 'Eve', username: 'm5eve', language_code: 'en' },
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
  await context.route('**/telegram-web-app.js', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: telegramStub }),
  );
  await context.addInitScript({ content: telegramStub });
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

const PLAY_OPTION: Record<string, string> = {
  parity: 'even',
  'high-low': 'high',
  'lucky-number': '7',
  'hash-color': 'red',
  'lucky-wheel': 's0',
  'hash-flip': 'heads',
  'hash-racing': 'track_1',
};

async function playGame(token: string, code: string, key: string) {
  const commitment = await call('GET', '/api/games/commitment', token);
  assert.equal(commitment.status, 200, `commitment for ${code}`);
  const res = await call('POST', `/api/games/${code}/play`, token, {
    option: PLAY_OPTION[code] ?? 'even',
    idempotencyKey: key,
    commitmentHash: commitment.body.serverSeedHash,
  });
  check(res.status === 200, `免费挑战 ${code} 结算成功（${key}：${res.status} ${JSON.stringify(res.body)}）`);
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
  for (const key of ['v11.leaderboard', 'v11.featured']) {
    eq(
      flagsOffRes.body.items.find((item: any) => item.key === key)?.enabled,
      false,
      `默认 ${key} 关闭`,
    );
  }
  const lbOff = await call('GET', '/api/leaderboard?scope=friends', alice.token);
  eq(lbOff.status, 403, 'flag 关 /api/leaderboard 403');
  eq(lbOff.body.code, 'FEATURE_DISABLED', 'flag 关榜单错误码 FEATURE_DISABLED');
  eq((await call('GET', '/api/featured/today', alice.token)).status, 403, 'flag 关 /api/featured/today 403');

  browser = await chromium.launch({ executablePath: CHROME, headless: true });

  // ---------- 2. Flag 关闭态：零入口零请求 + 直链 /leaderboard 未开放 ----------
  const offCtx = await newWebContext(browser, profiles.alice, 'light');
  const offErrors = attachErrorTrackers(offCtx.page);
  await offCtx.page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await offCtx.page.waitForSelector('[data-testid="growth-card"]', { timeout: 15000 });
  check((await offCtx.page.locator('[data-testid="home-leaderboard-link"]').count()) === 0, 'flag 关首页无榜单入口');
  check((await offCtx.page.locator('[data-testid="home-featured-card"]').count()) === 0, 'flag 关首页无今日精选卡片');
  check(!offCtx.requests.includes('/api/leaderboard'), 'flag 关首页不请求榜单接口');
  check(!offCtx.requests.includes('/api/featured/today'), 'flag 关首页不请求今日精选接口');

  await offCtx.page.goto(`${BASE}/games`, { waitUntil: 'networkidle' });
  await offCtx.page.waitForSelector('[data-testid="game-card-parity"]', { timeout: 15000 });
  check((await offCtx.page.locator('[data-testid="featured-card"]').count()) === 0, 'flag 关大厅无今日精选卡片');
  check(!offCtx.requests.includes('/api/featured/today'), 'flag 关大厅不请求今日精选接口');

  await offCtx.page.goto(`${BASE}/leaderboard`, { waitUntil: 'networkidle' });
  await offCtx.page.waitForFunction(
    () => document.body.innerText.includes('该功能暂未开放'),
    undefined,
    { timeout: 15000 },
  );
  check((await offCtx.page.locator('[data-testid="leaderboard-unavailable"]').count()) === 1, 'flag 关 /leaderboard 显示未开放说明');
  check(!offCtx.requests.includes('/api/leaderboard'), 'flag 关直链 /leaderboard 零业务请求');
  await assertNoOverflow(offCtx.page, 'flag 关 /leaderboard');
  await assertBannedClean(offCtx.page, 'flag 关 /leaderboard');
  assertNoUnexpectedErrors('web flag off', offErrors.consoleErrors, offErrors.failedResponses);
  await offCtx.context.close();

  // ---------- 3. 仅在隔离库开启 v11 开关并准备真实数据 ----------
  for (const key of ['v11.leaderboard', 'v11.featured']) {
    const flagRes = await call('PATCH', `/api/admin/features/${key}`, adminToken, { enabled: true });
    check(
      flagRes.status === 200 && flagRes.body.feature.enabled === true,
      `隔离库启用 ${key}（${flagRes.status} ${JSON.stringify(flagRes.body)}）`,
    );
  }

  // bob 绑定 alice 的邀请码 → 成为 alice 的好友（真实好友榜单数据）
  const bindRes = await call('POST', '/api/invite/bind', bob.token, {
    code: alice.user.inviteCode,
    channel: 'direct',
  });
  check(bindRes.status === 200 && bindRes.body.binding?.status === 'bound', `bob 绑定 alice 邀请码（${bindRes.status}）`);

  // 今日精选玩法（真实确定性轮换）
  const featuredToday = await call('GET', '/api/featured/today', alice.token);
  check(featuredToday.status === 200, 'GET /api/featured/today 200');
  const featuredCode = featuredToday.body.gameCode as string | null;
  check(typeof featuredCode === 'string' && featuredCode.length > 0, `今日精选玩法存在（${featuredCode}）`);
  eq(featuredToday.body.completedToday, false, 'alice 初始今日精选未完成');
  eq(featuredToday.body.bonusHp, 1, '今日精选 bonusHp=1');
  eq(featuredToday.body.bonusXp, 2, '今日精选 bonusXp=2');

  // alice 完成 2 局（今日精选 1 局 + parity 1 局）；bob 完成 3 局（今日精选 1 局 + parity 2 局）
  await playGame(alice.token, featuredCode!, 'm5f34-alice-featured');
  if (featuredCode !== 'parity') await playGame(alice.token, 'parity', 'm5f34-alice-parity-1');
  else await playGame(alice.token, 'parity', 'm5f34-alice-parity-2');

  await playGame(bob.token, featuredCode!, 'm5f34-bob-featured');
  for (let i = 0; i < 2; i += 1) await playGame(bob.token, 'parity', `m5f34-bob-parity-${i}`);
  // 若 featured 即 parity：alice 2 局、bob 3 局；否则 alice 2 局、bob 3 局，保证 bob XP 更高

  const aliceFeaturedAfter = await call('GET', '/api/featured/today', alice.token);
  eq(aliceFeaturedAfter.body.completedToday, true, 'alice 完成今日精选后 completedToday=true');
  const bobFeaturedAfter = await call('GET', '/api/featured/today', bob.token);
  eq(bobFeaturedAfter.body.completedToday, true, 'bob 完成今日精选后 completedToday=true');

  // 初始 alice / bob 均未开启展示 → alice 好友榜仅自己（bob 未 opt-in 不出现在他人榜单）
  const lbAliceBefore = await call('GET', '/api/leaderboard?scope=friends', alice.token);
  check(lbAliceBefore.status === 200, 'GET /api/leaderboard?scope=friends 200');
  eq(lbAliceBefore.body.me.optIn, false, 'alice 初始未开启展示');
  eq(lbAliceBefore.body.items.length, 1, 'alice 未开启展示时好友榜仅自己');
  eq(lbAliceBefore.body.items[0].isMe, true, '好友榜仅自己（isMe=true）');
  eq(lbAliceBefore.body.total, 1, '好友榜 total=1');
  const lbAliceText = JSON.stringify(lbAliceBefore.body);
  check(!/telegramId|username|serverSeed/i.test(lbAliceText), '榜单响应零 telegramId/username/serverSeed');
  eq(lbAliceBefore.body.timezone, 'Asia/Phnom_Penh', '榜单时区 Asia/Phnom_Penh');

  const lbBob = await call('GET', '/api/leaderboard?scope=friends', bob.token);
  check(lbBob.status === 200 && lbBob.body.me.score > 0, 'bob 好友榜有真实周 XP');
  const bobScore = lbBob.body.me.score as number;
  const aliceScore = lbAliceBefore.body.me.score as number;
  check(bobScore > aliceScore, `真实 XP：bob ${bobScore} > alice ${aliceScore}`);
  const aliceScoreInBobView = aliceScore;

  // ---------- 4. Web 浅色 390×844：榜单隐私引导 → 开启 → 好友榜列表 → 团队榜引导 ----------
  const aliceLight = await newWebContext(browser, profiles.alice, 'light');
  const aliceErrors = attachErrorTrackers(aliceLight.page);

  // 首页：今日精选卡片（已完成）+ 榜单入口
  await aliceLight.page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  const homeFeatured = '[data-testid="home-featured-card"]';
  await aliceLight.page.waitForSelector(homeFeatured, { timeout: 15000 });
  check((await aliceLight.page.locator('[data-testid="home-leaderboard-link"]').count()) === 1, 'flag 开首页渲染榜单入口');
  check(
    (await aliceLight.page.locator('[data-testid="home-leaderboard-link"]').getAttribute('href')) === '/leaderboard',
    '首页榜单入口指向 /leaderboard',
  );
  const homeFeaturedText = await aliceLight.page.locator(homeFeatured).innerText();
  check(homeFeaturedText.includes('今日精选'), '首页精选卡片显示「今日精选」');
  check(homeFeaturedText.includes('今日首次完成 +1 HP · +2 XP'), '首页精选卡片显示固定奖励 +1 HP · +2 XP');
  check(
    (await aliceLight.page.locator('[data-testid="home-featured-card-done"]').count()) === 1,
    'alice 完成后首页精选卡片显示已完成勾',
  );
  check(
    (await aliceLight.page.locator(homeFeatured).getAttribute('href')) === `/games/${featuredCode}`,
    `首页精选卡片链接 /games/${featuredCode}`,
  );
  await aliceLight.page.waitForTimeout(500);
  await assertNoOverflow(aliceLight.page, '浅色首页（榜单 + 今日精选）');
  await assertBannedClean(aliceLight.page, '浅色首页（榜单 + 今日精选）');
  await aliceLight.page.screenshot({ path: `${SHOTS}/web-home-featured-390-light.png`, fullPage: true });
  screenshots.push('web-home-featured-390-light.png');

  // 榜单：未 opt-in 隐私引导
  await aliceLight.page.goto(`${BASE}/leaderboard`, { waitUntil: 'networkidle' });
  await aliceLight.page.waitForSelector('[data-testid="leaderboard-privacy-guide"]', { timeout: 15000 });
  const privacyText = await aliceLight.page.locator('[data-testid="leaderboard-privacy-guide"]').innerText();
  check(privacyText.includes('展示设置') && privacyText.includes('允许展示在榜单中'), '未 opt-in 显示隐私引导卡 + 开关');
  const rowsBefore = await aliceLight.page.locator('[data-testid="leaderboard-list"] article').allInnerTexts();
  check(
    rowsBefore.length === 1 && rowsBefore[0]!.includes('Alice') && !rowsBefore.join(' ').includes('Bob'),
    '未 opt-in 时不展示他人（仅自己）',
  );
  check(
    (await aliceLight.page.locator('[data-testid="leaderboard-me-rank"]').innerText()) === '#1',
    '未 opt-in 我的排名条显示真实 #1',
  );
  check(
    (await aliceLight.page.locator('[data-testid="leaderboard-period"]').innerText()).includes('UTC+7'),
    '榜单展示周期（UTC+7）',
  );
  check(
    (await aliceLight.page.locator('[data-testid="leaderboard-period"]').innerText()).includes(
      '仅统计真实获得的 XP，不含管理员调整，不发放任何奖励',
    ),
    '榜单展示口径说明（不含管理员调整、不发奖励）',
  );
  await aliceLight.page.waitForTimeout(500);
  await assertNoOverflow(aliceLight.page, '浅色 /leaderboard 未 opt-in');
  await assertBannedClean(aliceLight.page, '浅色 /leaderboard 未 opt-in');
  await aliceLight.page.screenshot({ path: `${SHOTS}/web-leaderboard-optin-390-light.png`, fullPage: true });
  screenshots.push('web-leaderboard-optin-390-light.png');

  // 打开开关 → PATCH → 重新拉取 → 出现好友 Bob 与排名
  const switchLocator = aliceLight.page.locator('[data-testid="leaderboard-privacy-guide"] [role="switch"]');
  eq(await switchLocator.getAttribute('aria-checked'), 'false', '隐私开关初始 aria-checked=false');
  await switchLocator.click();
  await aliceLight.page.waitForFunction(
    () => document.body.innerText.includes('展示设置已更新'),
    undefined,
    { timeout: 15000 },
  );
  await aliceLight.page.waitForFunction(
    () => document.querySelector('[data-testid="leaderboard-privacy-guide"]') === null,
    undefined,
    { timeout: 15000 },
  );
  // 开启展示后重新拉取：bob 尚未 opt-in → 仍不出现在 alice 榜单中（隐私生效），引导卡切换为邀请好友
  await aliceLight.page.waitForSelector('[data-testid="leaderboard-friends-guide"]', { timeout: 15000 });
  const rowsAfterOptIn = await aliceLight.page.locator('[data-testid="leaderboard-list"] article').allInnerTexts();
  check(
    rowsAfterOptIn.length === 1 && rowsAfterOptIn[0]!.includes('Alice') && !rowsAfterOptIn.join(' ').includes('Bob'),
    '开启展示后 Bob 未 opt-in 时不出现在 alice 榜单（隐私生效）',
  );
  const lbAliceAfter = await call('GET', '/api/leaderboard?scope=friends', alice.token);
  eq(lbAliceAfter.body.me.optIn, true, '后端 alice optIn=true');
  eq(lbAliceAfter.body.items.length, 1, 'bob 未 opt-in 时 alice 好友榜仍仅 1 人');

  // bob 开启展示（API）→ alice 刷新后看到真实 2 人排名
  const bobPrivacy = await call('PATCH', '/api/me/privacy', bob.token, { leaderboardOptIn: true });
  check(bobPrivacy.status === 200 && bobPrivacy.body.leaderboardOptIn === true, 'bob 开启榜单展示');
  await aliceLight.page.reload({ waitUntil: 'networkidle' });
  await aliceLight.page.waitForFunction(
    () => document.querySelectorAll('[data-testid="leaderboard-list"] article').length === 2,
    undefined,
    { timeout: 15000 },
  );
  const rowsAfter = await aliceLight.page.locator('[data-testid="leaderboard-list"] article').allInnerTexts();
  check(rowsAfter.length === 2, 'bob opt-in 后好友榜显示 2 行（真实数据）');
  check(rowsAfter[0]!.includes('Bob') && rowsAfter[0]!.includes(`${bobScore} XP`), '第 1 名 Bob 显示真实 XP');
  check(rowsAfter[1]!.includes('Alice') && rowsAfter[1]!.includes('我'), '第 2 名 Alice 标记「我」');
  check(
    (await aliceLight.page.locator('[data-testid="leaderboard-me-rank"]').innerText()) === '#2',
    '刷新后我的排名条显示 #2',
  );
  check(
    (await aliceLight.page.locator('[data-testid="leaderboard-me-score"]').innerText()) === `${aliceScoreInBobView} XP`,
    `我的排名条分数为真实 ${aliceScoreInBobView} XP`,
  );
  const rank1Class = await aliceLight.page.locator('[data-testid="leaderboard-list"] article').nth(0).locator('span[data-testid^="leaderboard-rank-"]').getAttribute('class');
  check((rank1Class ?? '').includes('bg-grad-gold'), '第 1 名名次圆片使用 gold 渐变');
  const lbAliceFinal = await call('GET', '/api/leaderboard?scope=friends', alice.token);
  eq(lbAliceFinal.body.items.length, 2, '后端好友榜 2 人');
  await aliceLight.page.waitForTimeout(500);
  await assertNoOverflow(aliceLight.page, '浅色 /leaderboard 好友榜');
  await assertBannedClean(aliceLight.page, '浅色 /leaderboard 好友榜');
  await aliceLight.page.screenshot({ path: `${SHOTS}/web-leaderboard-390-light.png`, fullPage: true });
  screenshots.push('web-leaderboard-390-light.png');

  // 团队榜：未入队 → 去团队挑战引导
  await aliceLight.page.click('[data-testid="leaderboard-tab-team"]');
  await aliceLight.page.waitForSelector('[data-testid="leaderboard-team-guide"]', { timeout: 15000 });
  const teamGuideText = await aliceLight.page.locator('[data-testid="leaderboard-team-guide"]').innerText();
  check(teamGuideText.includes('你还没有加入团队'), '团队榜未入队显示引导文案');
  check(
    (await aliceLight.page.locator('[data-testid="leaderboard-go-team"]').getAttribute('href')) === '/team',
    '团队引导链接指向 /team',
  );
  check(
    (await aliceLight.page.locator('[data-testid="leaderboard-go-team"]').innerText()).includes('去团队挑战'),
    '团队引导按钮「去团队挑战」',
  );
  await assertNoOverflow(aliceLight.page, '浅色 /leaderboard 团队榜');
  await assertBannedClean(aliceLight.page, '浅色 /leaderboard 团队榜');

  // 大厅：今日精选卡片位于游戏列表上方
  await aliceLight.page.goto(`${BASE}/games`, { waitUntil: 'networkidle' });
  await aliceLight.page.waitForSelector('[data-testid="featured-card"]', { timeout: 15000 });
  await aliceLight.page.waitForSelector('[data-testid="game-card-parity"]', { timeout: 15000 });
  const featuredAbove = await aliceLight.page.evaluate(() => {
    const featured = document.querySelector('[data-testid="featured-card"]');
    const firstGame = document.querySelector('[data-testid="game-card-parity"]');
    if (!featured || !firstGame) return false;
    return (featured.compareDocumentPosition(firstGame) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  });
  check(featuredAbove, '大厅精选卡片位于游戏列表上方');
  check(
    (await aliceLight.page.locator('[data-testid="featured-card-done"]').count()) === 1,
    '大厅精选卡片显示已完成勾',
  );
  await aliceLight.page.waitForTimeout(500);
  await assertNoOverflow(aliceLight.page, '浅色 /games（今日精选）');
  await assertBannedClean(aliceLight.page, '浅色 /games（今日精选）');
  await aliceLight.page.screenshot({ path: `${SHOTS}/web-games-featured-390-light.png`, fullPage: true });
  screenshots.push('web-games-featured-390-light.png');

  // 点击精选卡片 → 进入 /games/:code（玩法页）
  await aliceLight.page.click('[data-testid="featured-card"]');
  await aliceLight.page.waitForFunction(
    (code) => location.pathname === `/games/${code}`,
    featuredCode,
    { timeout: 15000 },
  );
  await aliceLight.page.waitForSelector('[data-testid="featured-card"]', { state: 'detached', timeout: 15000 }).catch(() => undefined);
  await aliceLight.page.waitForFunction(
    () => document.querySelector('h2') !== null,
    undefined,
    { timeout: 15000 },
  );
  check(
    await aliceLight.page.evaluate((code) => location.pathname === `/games/${code}`, featuredCode),
    `点击今日精选卡片进入 /games/${featuredCode}`,
  );
  assertNoUnexpectedErrors('web light', aliceErrors.consoleErrors, aliceErrors.failedResponses);
  await aliceLight.context.close();

  // ---------- 5. Web 深色 390×844：榜单（alice 已有 2 行） + 首页今日精选 ----------
  const darkCtx = await newWebContext(browser, profiles.alice, 'dark');
  const darkErrors = attachErrorTrackers(darkCtx.page);
  await darkCtx.page.goto(`${BASE}/leaderboard`, { waitUntil: 'networkidle' });
  await darkCtx.page.waitForSelector('[data-testid="leaderboard-list"]', { timeout: 15000 });
  check(
    await darkCtx.page.evaluate(() => document.documentElement.classList.contains('dark')),
    '深色上下文 html.dark 生效',
  );
  check((await darkCtx.page.locator('[data-testid="leaderboard-list"] article').count()) === 2, '深色榜单显示 2 行真实数据');
  check(
    (await darkCtx.page.locator('[data-testid="leaderboard-period"]').innerText()).includes('仅统计真实获得的 XP'),
    '深色榜单口径说明可见',
  );
  await darkCtx.page.waitForTimeout(500);
  await assertNoOverflow(darkCtx.page, '深色 /leaderboard');
  await assertBannedClean(darkCtx.page, '深色 /leaderboard');
  await darkCtx.page.screenshot({ path: `${SHOTS}/web-leaderboard-390-dark.png`, fullPage: true });
  screenshots.push('web-leaderboard-390-dark.png');

  await darkCtx.page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await darkCtx.page.waitForSelector('[data-testid="home-featured-card"]', { timeout: 15000 });
  check(
    (await darkCtx.page.locator('[data-testid="home-featured-card-done"]').count()) === 1,
    '深色首页精选卡片显示已完成勾',
  );
  await darkCtx.page.waitForTimeout(500);
  await assertNoOverflow(darkCtx.page, '深色首页');
  await assertBannedClean(darkCtx.page, '深色首页');
  await darkCtx.page.screenshot({ path: `${SHOTS}/web-home-featured-390-dark.png`, fullPage: true });
  screenshots.push('web-home-featured-390-dark.png');
  assertNoUnexpectedErrors('web dark', darkErrors.consoleErrors, darkErrors.failedResponses);
  await darkCtx.context.close();

  // ---------- 6. Web 英文界面（i18n 抽查）：/leaderboard 隐私引导 + /games 精选卡片 ----------
  const enCtx = await newWebContext(browser, profiles.english, 'light');
  const enErrors = attachErrorTrackers(enCtx.page);
  await enCtx.page.goto(`${BASE}/leaderboard`, { waitUntil: 'networkidle' });
  await enCtx.page.waitForSelector('[data-testid="leaderboard-privacy-guide"]', { timeout: 15000 });
  const enText = await bodyText(enCtx.page);
  check(enText.includes('Leaderboard') && enText.includes('Visibility') && enText.includes('Show me on leaderboards'), '英文榜单页文案正确');
  check(enText.includes('Only real earned XP is counted'), '英文口径说明正确');
  await assertNoOverflow(enCtx.page, '英文 /leaderboard');
  await assertBannedClean(enCtx.page, '英文 /leaderboard');

  await enCtx.page.goto(`${BASE}/games`, { waitUntil: 'networkidle' });
  await enCtx.page.waitForSelector('[data-testid="featured-card"]', { timeout: 15000 });
  const enFeatured = await enCtx.page.locator('[data-testid="featured-card"]').innerText();
  check(enFeatured.includes("Today's pick"), '英文精选卡片标题');
  check(enFeatured.includes('First completion today +1 HP · +2 XP'), '英文精选卡片固定奖励说明');
  check(
    (await enCtx.page.locator('[data-testid="featured-card-done"]').count()) === 0,
    'english 未完成精选时不显示已完成勾',
  );
  await assertNoOverflow(enCtx.page, '英文 /games');
  await assertBannedClean(enCtx.page, '英文 /games');
  assertNoUnexpectedErrors('web en', enErrors.consoleErrors, enErrors.failedResponses);
  await enCtx.context.close();

  // 收尾核对：english 用户不影响 alice/bob 数据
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
        featuredGameCode: featuredCode,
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
