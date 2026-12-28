import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertErrorShape, createTestApp, type TestContext } from './helpers';

/**
 * 同源托管（Cloudflare 隧道内测 / 正式域名同一套代码路径）：
 *   /            → Mini App（apps/web/dist）
 *   /admin       → 管理后台（apps/admin/dist）
 *   /api/*       → Fastify API（永远是 JSON）
 */
describe('同源静态托管（Fastify 托管构建后的前端）', () => {
  let ctx: TestContext;
  let root: string;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'hash-play-static-'));
    const web = join(root, 'web');
    const admin = join(root, 'admin');
    mkdirSync(join(web, 'assets'), { recursive: true });
    mkdirSync(join(admin, 'assets'), { recursive: true });
    writeFileSync(join(web, 'index.html'), '<!doctype html><title>HP Mini App</title><div id="root">web</div>');
    writeFileSync(join(web, 'assets', 'app-abc123.js'), 'console.log("web")');
    writeFileSync(join(admin, 'index.html'), '<!doctype html><title>HP Admin</title><div id="root">admin</div>');
    writeFileSync(join(admin, 'assets', 'admin-def456.js'), 'console.log("admin")');

    ctx = await createTestApp({
      WEB_DIST_DIR: web,
      ADMIN_DIST_DIR: admin,
    });
  });

  afterAll(async () => {
    await ctx.close();
    rmSync(root, { recursive: true, force: true });
  });

  it('200：GET / 返回 Mini App index.html（no-cache）', async () => {
    const res = await ctx.bundle.app.inject({ method: 'GET', url: '/', headers: { accept: 'text/html' } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.body).toContain('HP Mini App');
  });

  it('200：GET /admin 与 /admin/ 及子路由返回管理后台 index.html', async () => {
    for (const url of ['/admin', '/admin/', '/admin/users']) {
      const res = await ctx.bundle.app.inject({ method: 'GET', url, headers: { accept: 'text/html' } });
      expect(res.statusCode, url).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.body).toContain('HP Admin');
    }
  });

  it('200：Mini App 前端路由回退到 index.html；静态资源带长缓存 immutable', async () => {
    const route = await ctx.bundle.app.inject({ method: 'GET', url: '/invite/friends', headers: { accept: 'text/html' } });
    expect(route.statusCode).toBe(200);
    expect(route.body).toContain('HP Mini App');

    const asset = await ctx.bundle.app.inject({ method: 'GET', url: '/assets/app-abc123.js' });
    expect(asset.statusCode).toBe(200);
    expect(asset.headers['content-type']).toContain('javascript');
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');

    const adminAsset = await ctx.bundle.app.inject({ method: 'GET', url: '/admin/assets/admin-def456.js' });
    expect(adminAsset.statusCode).toBe(200);
    expect(adminAsset.headers['cache-control']).toContain('immutable');
  });

  it('404：/api/* 未知路由永远是 JSON 错误（不会回退到 HTML），无 Accept 的未知路径也是 JSON', async () => {
    const api = await ctx.bundle.app.inject({ method: 'GET', url: '/api/nope', headers: { accept: 'text/html' } });
    expect(api.statusCode).toBe(404);
    expect(api.headers['content-type']).toContain('application/json');
    assertErrorShape(api.json(), 'NOT_FOUND');

    const noAccept = await ctx.bundle.app.inject({ method: 'GET', url: '/some/unknown' });
    expect(noAccept.statusCode).toBe(404);
    assertErrorShape(noAccept.json(), 'NOT_FOUND');

    const post = await ctx.bundle.app.inject({ method: 'POST', url: '/invite/friends', headers: { accept: 'text/html' } });
    expect(post.statusCode).toBe(404);
    assertErrorShape(post.json(), 'NOT_FOUND');
  });

  it('API 与前端同源：/api/status 仍可用，且安全头存在', async () => {
    const res = await ctx.bundle.app.inject({ method: 'GET', url: '/api/status' });
    expect(res.statusCode).toBe(200);
    expect(res.json().database.healthy).toBe(true);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
  });
});

describe('未构建前端时的行为（目录不存在）', () => {
  it('404：/ 返回 JSON 404，不影响 API 与测试', async () => {
    const ctx = await createTestApp({ WEB_DIST_DIR: '/nonexistent/web-dist', ADMIN_DIST_DIR: '/nonexistent/admin-dist' });
    try {
      const res = await ctx.bundle.app.inject({ method: 'GET', url: '/', headers: { accept: 'text/html' } });
      expect(res.statusCode).toBe(404);
      assertErrorShape(res.json(), 'NOT_FOUND');
    } finally {
      await ctx.close();
    }
  });
});
