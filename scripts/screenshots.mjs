#!/usr/bin/env node
/**
 * 真实截图脚本：用本机 Chrome（playwright-core 驱动，不下载浏览器）打开真实 API 托管的构建产物并截图。
 *
 * 前置：
 *   1. 已构建前端：pnpm build
 *   2. API 以开发登录开启的方式启动（仅用于通过 /api/auth/dev 创建演示数据）：
 *        HASH_PLAY_DEV_AUTH=1 PGLITE_DIR=artifacts/screenshots-pglite pnpm start:api
 *   3. 仓库根 .env 中存在 DEV_AUTH_SECRET（用于 HMAC 签名）、ADMIN_USERNAME / ADMIN_PASSWORD（用于后台登录）
 *
 * 用法：
 *   pnpm screenshots
 *   SCREENSHOT_BASE_URL=http://127.0.0.1:4000 CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" pnpm screenshots
 *
 * 输出：artifacts/screenshots/*.png（artifacts/ 已 gitignore）。脚本不会打印任何密钥 / 密码 / token。
 * 注意：仅用于本地演示与验收取证，不要把 HASH_PLAY_DEV_AUTH=1 的实例暴露到公网。
 */
import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const baseUrl = (process.env.SCREENSHOT_BASE_URL ?? 'http://127.0.0.1:4000').replace(/\/+$/, '');
const outDir = resolve(root, process.env.SCREENSHOT_OUT_DIR ?? 'artifacts/screenshots');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

function readDotEnv() {
  const envPath = resolve(root, '.env');
  const values = {};
  if (!existsSync(envPath)) return values;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    values[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, '');
  }
  return values;
}

const dotEnv = readDotEnv();
const envValue = (key) => (process.env[key] ?? dotEnv[key] ?? '').trim();

const DEV_AUTH_SECRET = envValue('DEV_AUTH_SECRET');
const ADMIN_USERNAME = envValue('ADMIN_USERNAME');
const ADMIN_PASSWORD = envValue('ADMIN_PASSWORD');

function fail(message) {
  console.error(`[screenshots] ${message}`);
  process.exit(1);
}

if (DEV_AUTH_SECRET.length < 16) fail('.env 缺少 DEV_AUTH_SECRET（至少 16 位）或未设置');
if (!ADMIN_USERNAME || !ADMIN_PASSWORD) fail('.env 缺少 ADMIN_USERNAME / ADMIN_PASSWORD');

const chromePath = CHROME_CANDIDATES.find((candidate) => existsSync(candidate));
if (!chromePath) {
  fail('未找到本机 Chrome / Chromium，可通过 CHROME_PATH 指定可执行文件路径');
}

// ---------- API（仅用于准备真实数据与校验服务可用） ----------

async function api(path, { method = 'GET', token, body } = {}) {
  let res;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    fail(`无法连接 ${baseUrl}${path}：${error instanceof Error ? error.message : String(error)}。请先启动 API。`);
  }
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

function signDev(telegramId, timestamp) {
  return createHmac('sha256', DEV_AUTH_SECRET)
    .update(`hash-play-dev-auth:${telegramId}:${timestamp}`)
    .digest('hex');
}

async function devLogin(profile, extra = {}) {
  const timestamp = Date.now();
  const res = await api('/api/auth/dev', {
    method: 'POST',
    body: {
      ...profile,
      ...extra,
      timestamp,
      signature: signDev(profile.telegramId, timestamp),
    },
  });
  if (res.status !== 200 || !res.json?.token) {
    fail(`开发登录失败（telegramId=${profile.telegramId}，status=${res.status}，code=${res.json?.code ?? 'unknown'}）`);
  }
  return res.json;
}

async function prepareData() {
  const health = await api('/api/health');
  if (health.status !== 200) fail(`API 健康检查失败（status=${health.status}）`);
  const status = await api('/api/status');
  if (status.status !== 200 || status.json?.telegram?.mode !== 'dev') {
    // /api/status 不一定暴露 dev 模式，这里只做提示，不阻断
  }

  const probe = await api('/api/auth/dev', { method: 'POST', body: {} });
  if (probe.status === 404) {
    fail('当前 API 未开启 dev 登录：请用 HASH_PLAY_DEV_AUTH=1 启动 API 后再运行截图脚本');
  }

  const inviter = await devLogin({
    telegramId: 910001,
    username: 'lin_xiaoman',
    firstName: '林小满',
    languageCode: 'zh',
  });
  const inviteCode = inviter.user.inviteCode;
  const inviteLink = inviter.user && inviteCode ? `https://t.me/hashtoy_bot?startapp=${inviteCode}` : '';

  const invitees = [
    { telegramId: 910002, username: 'chenchen_88', firstName: '陈晨', channel: 'telegram' },
    { telegramId: 910003, username: 'mia_wang', firstName: 'Mia', channel: 'share_link' },
    { telegramId: 910004, username: 'ajie_77', firstName: '阿杰', channel: 'share_link' },
    { telegramId: 910005, username: 'direct_friend', firstName: '周舟', channel: 'direct' },
  ];
  for (const person of invitees) {
    const { channel, ...profile } = person;
    await devLogin(profile, { ref: inviteCode, channel });
  }

  const adminLogin = await api('/api/admin/login', {
    method: 'POST',
    body: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
  });
  if (adminLogin.status !== 200 || !adminLogin.json?.token) {
    fail(`管理后台登录失败（status=${adminLogin.status}，code=${adminLogin.json?.code ?? 'unknown'}）`);
  }

  return {
    userToken: inviter.token,
    inviteCode,
    inviteLink,
    adminUsername: adminLogin.json.admin.username,
  };
}

// ---------- 浏览器截图 ----------

const consoleIssues = [];

function watchPage(page, label) {
  page.on('pageerror', (error) => {
    consoleIssues.push(`[${label}] pageerror: ${error.message}`);
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // Telegram SDK 脚本来自外网，离线 / 被拦截时加载失败不影响应用降级，不计为应用错误
    if (text.includes('telegram.org')) return;
    consoleIssues.push(`[${label}] console.error: ${text}`);
  });
}

async function shot(page, name) {
  await page.evaluate(() => (document.fonts ? document.fonts.ready.then(() => undefined) : undefined));
  await page.waitForTimeout(350);
  const file = resolve(outDir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false, animations: 'disabled' });
  console.log(`[screenshots] ${name}.png  ←  ${page.url()}`);
}

async function waitForQr(page) {
  await page.waitForFunction(() => {
    const img = document.querySelector('img[alt="我的邀请二维码"]');
    return Boolean(img && img.complete && img.naturalWidth > 0);
  });
}

async function captureWeb(browser, userToken, expected) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
    colorScheme: 'dark',
  });
  // 真实登录 token 放入 sessionStorage（与前端存储 key 一致），由页面自己调用 /api/me 完成会话恢复
  await context.addInitScript((token) => {
    try {
      window.sessionStorage.setItem('hp_user_token', token);
    } catch {
      /* ignore */
    }
  }, userToken);

  const page = await context.newPage();
  watchPage(page, 'web');

  // 首页
  await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="platform-user-id"]');
  await waitForQr(page);
  await page.waitForFunction(
    (count) => {
      const el = document.querySelector('[data-testid="stat-invited"]');
      return Boolean(el && el.textContent && el.textContent.includes(String(count)));
    },
    expected.inviteeCount,
  );
  await shot(page, 'web-home');

  // 分享
  await page.goto(`${baseUrl}/share`, { waitUntil: 'domcontentloaded' });
  await waitForQr(page);
  await page.waitForFunction((code) => document.body.innerText.includes(code), expected.inviteCode);
  await shot(page, 'web-share');

  // 好友
  await page.goto(`${baseUrl}/friends`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="friends-list"]');
  await page.waitForFunction(
    (count) => document.body.innerText.includes(`共 ${count} 位好友`),
    expected.inviteeCount,
  );
  await shot(page, 'web-friends');

  // 我的
  await page.goto(`${baseUrl}/me`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.includes('个人设置'));
  await page.waitForFunction(
    (code) => document.body.innerText.includes(code),
    expected.inviteCode,
  );
  await shot(page, 'web-me');

  // 通知（附加：邀请绑定会产生 friend_joined 通知）
  await page.goto(`${baseUrl}/notifications`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="notifications-list"] li');
  await shot(page, 'web-notifications');

  await context.close();
}

async function captureAdmin(browser, adminUsername) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
  });
  const page = await context.newPage();
  watchPage(page, 'admin');

  // 后台登录页（真实表单登录）
  await page.goto(`${baseUrl}/admin/login`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: '管理员登录' }).waitFor();
  await shot(page, 'admin-login');

  await page.locator('#admin-username').fill(adminUsername);
  await page.locator('#admin-password').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForSelector('[data-testid="dashboard-metrics"]');
  await page.waitForFunction(() => !document.body.innerText.includes('正在加载仪表盘'));
  await shot(page, 'admin-dashboard');

  // 用户列表
  await page.goto(`${baseUrl}/admin/users`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="users-table"]');
  await page.waitForFunction(() => {
    const table = document.querySelector('[data-testid="users-table"]');
    return Boolean(table && table.querySelectorAll('tbody tr a').length > 0);
  });
  await shot(page, 'admin-users');

  // 用户详情（点击第一位用户进入，验证真实路由跳转）
  await page.locator('[data-testid="users-table"] tbody tr a').first().click();
  await page.waitForSelector('[data-testid="masked-telegram-id"]');
  await page.waitForFunction(() => document.body.innerText.includes('账号信息'));
  await shot(page, 'admin-user-detail');

  // 邀请渠道
  await page.goto(`${baseUrl}/admin/channels`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="channels-table"]');
  await page.waitForFunction(() => document.body.innerText.includes('近 7 天新增绑定'));
  await shot(page, 'admin-channels');

  // 审计日志
  await page.goto(`${baseUrl}/admin/audit-logs`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="audit-table"]');
  await page.waitForFunction(() => document.body.innerText.includes('只读'));
  await shot(page, 'admin-audit-logs');

  await context.close();
}

async function main() {
  console.log(`[screenshots] baseUrl=${baseUrl}`);
  console.log(`[screenshots] chrome=${chromePath}`);
  mkdirSync(outDir, { recursive: true });

  const data = await prepareData();
  console.log(`[screenshots] 已准备真实数据：邀请人 1 位 + 被邀请好友 4 位（渠道 telegram×1 / share_link×2 / direct×1）`);

  const browser = await chromium.launch({ executablePath: chromePath, headless: true });
  try {
    await captureWeb(browser, data.userToken, {
      inviteCode: data.inviteCode,
      inviteeCount: 4,
    });
    await captureAdmin(browser, data.adminUsername);
  } finally {
    await browser.close();
  }

  if (consoleIssues.length > 0) {
    console.error(`[screenshots] 页面出现 ${consoleIssues.length} 条错误：`);
    for (const issue of consoleIssues) console.error(`  - ${issue}`);
    process.exit(1);
  }
  console.log(`[screenshots] 完成，共 11 张截图，输出目录：${outDir}`);
}

main().catch((error) => {
  console.error('[screenshots] 失败：', error instanceof Error ? error.message : String(error));
  process.exit(1);
});
