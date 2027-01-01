/**
 * M4-B21 前端（大厅第三方卡片 + 沙盒 iframe + 后台 /admin/third-party-apps）真实浏览器验收（隔离环境）：
 * 4010 端口 + artifacts/tmp-pglite-b21fe；第三方域名由 Playwright 本地拦截。不触碰线上 4000 / .env / .pglite / dist / 开关。
 * 运行前：
 *   pnpm --filter web exec vite build --outDir /tmp/hash-m4b21-web-dist --emptyOutDir
 *   pnpm --filter admin exec vite build --outDir /tmp/hash-m4b21-admin-dist --emptyOutDir
 * 运行：pnpm exec tsx scripts/m4-b21-fe-acceptance-browser.ts
 */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { rmSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { thirdPartySignaturePayload } from '../packages/shared-types/src/index';
import { createTestApp, makeInitData, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME } from '../tests/helpers';

const WEB_DIST = '/tmp/hash-m4b21-web-dist';
const ADMIN_DIST = '/tmp/hash-m4b21-admin-dist';
const BASE = 'http://127.0.0.1:4010';
const DB = 'artifacts/tmp-pglite-b21fe';
const SHOTS = 'docs/evidence/m4-b21-fe';
rmSync(DB, { recursive: true, force: true });
const ctx = await createTestApp({ PGLITE_DIR: DB, WEB_DIST_DIR: WEB_DIST, ADMIN_DIST_DIR: ADMIN_DIST, THIRD_PARTY_ORIGIN_ALLOWLIST: 'https://partner.example.com' });
const call = async (method: string, path: string, token?: string, body?: object, headers: Record<string, string> = {}) => {
  const res = await fetch(BASE + path, { method, headers: { ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: (await res.json()) as any };
};
let browser;
try {
  await ctx.bundle.app.listen({ host: '127.0.0.1', port: 4010 });
  const admin = (await call('POST', '/api/admin/login', undefined, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD })).body.token as string;
  assert.ok(admin);
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });

  // ---- 后台：开关关闭时的占位 ----
  const adminPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const adminRequests: string[] = [];
  adminPage.on('request', (r) => adminRequests.push(new URL(r.url()).pathname));
  await adminPage.goto(`${BASE}/admin/third-party-apps`);
  await adminPage.locator('input').first().fill(TEST_ADMIN_USERNAME);
  await adminPage.locator('input[type=password]').fill(TEST_ADMIN_PASSWORD);
  await adminPage.locator('button[type=submit]').click();
  await adminPage.getByTestId('third-party-placeholder').waitFor();
  assert.ok(!adminRequests.includes('/api/admin/third-party-apps'));

  assert.equal((await call('POST', '/api/admin/features/v10.third_party/approve', admin, {})).status, 200);
  assert.equal((await call('PATCH', '/api/admin/features/v10.third_party', admin, { enabled: true })).status, 200);

  // ---- 后台：真实创建 → 审批 → 启用 ----
  await adminPage.reload();
  await adminPage.getByRole('button', { name: '新建应用' }).click();
  await adminPage.getByLabel('应用编码').fill('partner_one');
  await adminPage.getByLabel('应用名称').fill('Partner Puzzle');
  await adminPage.getByLabel('应用域名').fill('https://partner.example.com');
  await adminPage.getByLabel(/每用户每日 HP 上限/).fill('2');
  await adminPage.getByRole('button', { name: '创建', exact: true }).click();
  await adminPage.getByRole('button', { name: '确认创建' }).click();
  const secret = (await adminPage.getByTestId('third-party-secret').textContent())!.trim();
  assert.match(secret, /^[a-f0-9]{64}$/);
  await adminPage.getByRole('button', { name: '我已保存，关闭' }).click();
  for (const [button, confirm] of [['审批', '确认审批'], ['启用', '确认启用']]) {
    await adminPage.getByRole('button', { name: button!, exact: true }).click();
    await adminPage.getByRole('button', { name: confirm! }).click();
    await adminPage.getByRole('dialog').waitFor({ state: 'detached' });
  }
  await adminPage.getByText('已启用', { exact: true }).waitFor();
  await adminPage.screenshot({ path: `${SHOTS}/admin-list.png` });

  // ---- 大厅：浅/深色 390×844 ----
  const profile = { id: 983101, first_name: 'Alice', username: 'b21fe', language_code: 'zh' };
  for (const scheme of ['light', 'dark'] as const) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
    const stub = `window.Telegram={WebView:{postEvent(){}},WebApp:{initData:${JSON.stringify(makeInitData(profile))},initDataUnsafe:{user:${JSON.stringify(profile)}},colorScheme:'${scheme}',version:'7.0',platform:'web',ready(){},expand(){},setHeaderColor(){},setBackgroundColor(){},onEvent(){},offEvent(){},HapticFeedback:{impactOccurred(){},notificationOccurred(){}}}};`;
    await context.route('**/telegram-web-app.js', (r) => r.fulfill({ contentType: 'application/javascript', body: stub }));
    await context.addInitScript({ content: `window.__name=(f)=>f;if(window===window.top){${stub}}` });
    let frameRequest: { url: string; headers: Record<string, string> } | undefined;
    await context.route('https://partner.example.com/**', async (r) => {
      frameRequest = { url: r.request().url(), headers: await r.request().allHeaders() };
      await r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta name="viewport" content="width=device-width"><body style="font:16px sans-serif;padding:24px">验收用占位页面（本地拦截）</body>' });
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${BASE}/games`);
    const card = page.getByTestId('game-card-third-partner_one');
    await card.waitFor();
    assert.equal(await page.locator('[data-testid^="game-card-"]').count() >= 4, true);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok((await overflow()) <= 0, 'lobby overflow');
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/lobby-${scheme}.png` });
    await card.getByRole('button').click();
    await page.frameLocator('iframe').getByText('验收用占位页面').waitFor();
    assert.ok((await overflow()) <= 0, 'frame overflow');
    assert.ok(frameRequest);
    const url = new URL(frameRequest.url);
    assert.deepEqual([...url.searchParams.keys()], ['ticket']);
    assert.equal(frameRequest.headers.referer, undefined);
    assert.equal(frameRequest.headers.authorization, undefined);
    if (scheme === 'light') {
      await page.screenshot({ path: `${SHOTS}/frame-light.png` });
      // 模拟第三方服务端的真实 HMAC 回调
      const ts = String(Math.floor(Date.now() / 1000));
      const body = { event: 'session_completed' as const, ticket: url.searchParams.get('ticket')!, gameRoundExternalId: 'r1', idempotencyKey: 'b21fe-round-1' };
      const cb = await call('POST', '/api/third-party/apps/partner_one/callback', undefined, body, { 'x-third-party-secret': secret, 'x-third-party-timestamp': ts, 'x-third-party-nonce': 'b21fenonce1', 'x-third-party-signature': createHmac('sha256', secret).update(thirdPartySignaturePayload(ts, 'b21fenonce1', body)).digest('hex') });
      assert.equal(cb.body.status, 'granted', JSON.stringify(cb.body));
    }
    await page.getByRole('button', { name: '关闭游戏' }).click();
    await page.getByTestId('third-party-closed').waitFor();
    assert.equal(await page.locator('iframe').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('lobby ok', scheme);
  }
  console.log('BROWSER CHECK PASSED');
} finally {
  await browser?.close();
  await ctx.close();
  rmSync(DB, { recursive: true, force: true });
}
