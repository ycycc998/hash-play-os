/**
 * M4-F11 广告位后台页真实浏览器验收（隔离环境）：4010 端口 + artifacts/tmp-pglite-ads。
 * 不触碰线上 4000 / .env / .pglite / dist / 开关。
 * 运行前：pnpm --filter admin exec vite build --outDir /tmp/hash-m4f11-admin-dist --emptyOutDir
 * 运行：pnpm exec tsx scripts/m4-f11-ads-acceptance-browser.ts
 */
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createTestApp, loginTelegram, TEST_ADMIN_PASSWORD, TEST_ADMIN_USERNAME } from '../tests/helpers';

const BASE = 'http://127.0.0.1:4010';
const DB = 'artifacts/tmp-pglite-ads';
const SHOTS = 'docs/evidence/m4-f11-ads';
rmSync(DB, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });
const ctx = await createTestApp({ PGLITE_DIR: DB, ADMIN_DIST_DIR: '/tmp/hash-m4f11-admin-dist' });
const call = async (method: string, path: string, token?: string, body?: object) => {
  const res = await fetch(BASE + path, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: (await res.json()) as any };
};
let browser;
try {
  await ctx.bundle.app.listen({ host: '127.0.0.1', port: 4010 });
  const admin = (await call('POST', '/api/admin/login', undefined, { username: TEST_ADMIN_USERNAME, password: TEST_ADMIN_PASSWORD })).body.token as string;
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const urls: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  page.on('pageerror', (e) => errors.push(e.message));
  const noOverflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  await page.goto(`${BASE}/admin/ads`);
  await page.locator('input').first().fill(TEST_ADMIN_USERNAME);
  await page.locator('input[type=password]').fill(TEST_ADMIN_PASSWORD);
  await page.locator('button[type=submit]').click();
  await page.getByTestId('ads-placeholder').waitFor();
  assert.ok(!urls.some((u) => u.includes('/api/admin/ads')));
  await noOverflow();
  await page.screenshot({ path: `${SHOTS}/placeholder.png`, animations: 'disabled' });

  assert.equal((await call('POST', '/api/admin/features/v10.ads/approve', admin, {})).status, 200);
  assert.equal((await call('PATCH', '/api/admin/features/v10.ads', admin, { enabled: true })).status, 200);
  await page.reload();
  const row = page.getByTestId('ad-row-home_banner');
  await row.getByRole('button', { name: '编辑' }).click();
  await page.getByLabel('每人每日展示上限').fill('3');
  await page.getByLabel('中文声明（纯文本，不含链接）').fill('站内推广');
  await page.getByLabel('英文声明（纯文本，不含链接）').fill('In-house promotion.');
  await page.getByRole('button', { name: '保存' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '确认' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await row.getByRole('button', { name: '启用' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '确认' }).click();
  await row.getByText('已启用').waitFor();

  const user = await loginTelegram(ctx, { id: 984001 });
  for (const eventType of ['impression', 'complete']) {
    assert.equal((await call('POST', '/api/ads/events', user.token, { placementCode: 'home_banner', eventType })).status, 200);
  }
  await page.reload();
  await page.getByTestId('ads-stats-home_banner').getByText(/展示 1 · 完成 1/).waitFor();
  await noOverflow();
  await page.screenshot({ path: `${SHOTS}/list.png`, fullPage: true, animations: 'disabled' });

  await page.getByRole('button', { name: '关停全部广告位' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '确认' }).click();
  await row.getByText('已停用').waitFor();
  assert.deepEqual((await call('GET', '/api/ads/placements', user.token)).body.items, []);
  assert.deepEqual(urls.filter((u) => !u.startsWith(BASE) && !u.startsWith('data:')), []);
  assert.deepEqual(errors, []);
  console.log('PASS');
} finally {
  await browser?.close();
  await ctx.close();
  rmSync(DB, { recursive: true, force: true });
}
