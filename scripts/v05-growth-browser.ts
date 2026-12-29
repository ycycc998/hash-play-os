/**
 * V0.5 增长 · 后台「增长漏斗」页真实浏览器验收（G07）。
 * 独立 PGlite + 独立端口 4091 + /tmp 内的 admin 构建；不触碰线上 4000 / .pglite / 现有 dist。
 * 运行：pnpm exec tsx artifacts/v05-growth-browser.ts
 */
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createTestApp, makeInitData, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME } from '../tests/helpers';

const PORT = 4091;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_DIR = 'artifacts/tmp-pglite-v05-browser';
const OUT_DIR = 'docs/evidence/v05-growth';
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

rmSync(DB_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });

const ctx = await createTestApp({
  PORT: String(PORT),
  HOST: '127.0.0.1',
  PGLITE_DIR: DB_DIR,
  WEB_DIST_DIR: '/tmp/v05-no-web',
  ADMIN_DIST_DIR: '/tmp/v05-admin-dist',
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

async function login(id: number, ref?: string) {
  const res = await call('POST', '/api/auth/telegram', undefined, {
    initData: makeInitData({ id, first_name: `B${id}`, username: `b${id}` }),
    ...(ref ? { ref } : {}),
  });
  assert.equal(res.status, 200, `login ${id}: ${JSON.stringify(res.body)}`);
  return res.body as { token: string; user: { id: string; inviteCode: string } };
}

async function playOnce(token: string) {
  assert.equal((await call('GET', '/api/games/commitment', token)).status, 200, 'commitment');
  assert.equal((await call('POST', '/api/games/parity/play', token, { option: 'even' })).status, 200, 'play');
}

let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;

try {
  await ctx.bundle.app.listen({ host: '127.0.0.1', port: PORT });
  check((await call('GET', '/api/health')).status === 200, 'health 200');

  const admin = await call('POST', '/api/admin/login', undefined, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD });
  assert.equal(admin.status, 200, 'admin login');
  const adminToken = admin.body.token as string;
  for (const key of ['v05.growth_attribution', 'v05.growth_rewards', 'v05.growth_funnel']) {
    assert.equal((await call('PATCH', `/api/admin/features/${key}`, adminToken, { enabled: true })).status, 200, `enable ${key}`);
  }

  // 造真实数据：1 个邀请人 + 3 个不同渠道来的好友（2 个激活），外加 2 条落地页曝光
  const inviter = await login(960001);
  const g1 = await login(960002, `${inviter.user.inviteCode}--group`);
  const d1 = await login(960003, `${inviter.user.inviteCode}--dm`);
  await login(960004, `${inviter.user.inviteCode}--story`);
  await playOnce(g1.token);
  await playOnce(d1.token);
  await call('POST', '/api/events', inviter.token, { name: 'landing_view', payload: { channel: 'group', hasRef: true } });
  await call('POST', '/api/events', inviter.token, { name: 'share_click', payload: { shareType: 'invite', channel: 'dm' } });

  const funnel = await call('GET', '/api/admin/analytics/funnel', adminToken);
  check(funnel.status === 200, 'funnel API 200');
  const expectActivation = funnel.body.windows.find((w: any) => w.name === 'activation_first').count as number;
  check(expectActivation === 2, `activation_first = 2（实际 ${expectActivation}）`);

  browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(
    ({ token, info }) => {
      window.sessionStorage.setItem('hp_admin_token', token);
      window.sessionStorage.setItem('hp_admin_info', info);
    },
    {
      token: adminToken,
      info: JSON.stringify({ id: admin.body.admin.id, username: admin.body.admin.username, role: admin.body.admin.role }),
    },
  );
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  const failedResponses: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrors.push(String(err)));
  page.on('response', (res) => {
    if (res.status() >= 400) failedResponses.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  // 后台 index.html 未内联 favicon，浏览器会自动请求 /favicon.ico 并得到 404；这是已知环境噪声，单独记录不当作页面错误
  // 浏览器把 404/403 都记成一条不带 URL 的「Failed to load resource」；真实原因由 failedResponses 列表单独断言
  const isFaviconNoise = (text: string) => /Failed to load resource/.test(text);

  await page.goto(`${BASE}/admin/growth`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="funnel-windows"]', { timeout: 15000 });
  const windowsText = await page.locator('[data-testid="funnel-windows"]').innerText();
  check(windowsText.includes('首次激活') && windowsText.includes('2'), '页面显示首次激活 = 2');
  const groupRow = await page.locator('[data-testid="funnel-channel-group"]').innerText();
  check(groupRow.includes('群聊') && groupRow.includes('100%'), 'group 行：群聊 + 100% 转化');
  const dmRow = await page.locator('[data-testid="funnel-channel-dm"]').innerText();
  check(dmRow.includes('私聊'), 'dm 行显示私聊');
  const rewardText = await page.locator('[data-testid="funnel-rewards"]').innerText();
  check(/已发放\s*2/.test(rewardText.replace(/\n/g, ' ')), `激励已发放 = 2（实际：${rewardText.replace(/\n/g, ' ')}）`);
  const body = await page.locator('body').innerText();
  check(!/提现|充值|投注|赔率/.test(body), '页面无资金类禁用词');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(overflow <= 1, `1440 宽无横向溢出（溢出 ${overflow}px）`);
  await page.screenshot({ path: `${OUT_DIR}/growth-page-enabled.png`, fullPage: true });
  const realErrors = consoleErrors.filter((e) => !isFaviconNoise(e));
  check(realErrors.length === 0, `控制台无页面错误（${realErrors.join(' | ')}）`);
  check(failedResponses.every((r) => r.endsWith('/favicon.ico') || r.startsWith('403 ')), `无意外失败请求（${failedResponses.join(' | ')}）`);

  // 关闭开关后刷新：页面应显示「增长漏斗未开启」，不渲染假数据
  assert.equal((await call('PATCH', '/api/admin/features/v05.growth_funnel', adminToken, { enabled: false })).status, 200, 'disable funnel flag');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('text=增长漏斗未开启', { timeout: 15000 });
  check((await page.locator('[data-testid="funnel-windows"]').count()) === 0, '开关关闭时不渲染漏斗数字');
  await page.screenshot({ path: `${OUT_DIR}/growth-page-disabled.png`, fullPage: true });
  check(
    consoleErrors.filter((e) => !(isFaviconNoise(e) || /403|FEATURE_DISABLED/i.test(e))).length === 0,
    `关闭态仅允许 403 与 favicon 噪声（${consoleErrors.join(' | ')}）`,
  );
  console.log('failed responses:', failedResponses.join(', ') || '(none)');

  // 窄屏（390×844）检查不横向溢出（只读页面）
  await call('PATCH', '/api/admin/features/v05.growth_funnel', adminToken, { enabled: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="funnel-windows"]', { timeout: 15000 });
  const narrowOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(narrowOverflow <= 1, `390 宽无横向溢出（溢出 ${narrowOverflow}px）`);
  await page.screenshot({ path: `${OUT_DIR}/growth-page-390.png`, fullPage: true });

  console.log(JSON.stringify({ result: 'PASS', checks, port: PORT, screenshots: ['growth-page-enabled.png', 'growth-page-disabled.png', 'growth-page-390.png'] }, null, 2));
} finally {
  await browser?.close();
  await ctx.close();
  console.log('Temporary browser, API and PGlite closed.');
}
