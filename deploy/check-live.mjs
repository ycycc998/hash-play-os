#!/usr/bin/env node
// 只读巡检：不读取 .env、不登录、不改配置、不启停任何服务。
import { readFile } from 'node:fs/promises';

let failures = 0;
const checks = [];
const record = (name, ok, detail) => {
  checks.push({ name, ok, detail });
  if (!ok) failures++;
};

try {
  const input = process.argv[2] ?? (await readFile(new URL('../.runtime/cloudflared.url', import.meta.url), 'utf8')).trim();
  const base = new URL(input);
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash || base.pathname !== '/') {
    throw new Error('需要不含凭据、查询参数或路径的 HTTPS 站点地址');
  }

  async function get(path, kind) {
    const response = await fetch(new URL(path, base), {
      signal: AbortSignal.timeout(15000), redirect: 'error',
    });
    const mime = response.headers.get('content-type') ?? '';
    const ok = response.status === 200 && mime.includes(kind);
    record(path, ok, `HTTP ${response.status}; ${mime}`);
    if (!ok) return null;
    return response.text();
  }

  for (const path of ['/', '/admin/']) {
    try {
      const html = await get(path, 'text/html');
      if (html === null) continue;
      const assets = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css)(?:\?[^"']*)?)["']/g)]
        .map((match) => new URL(match[1], new URL(path, base)))
        .filter((url) => url.origin === base.origin);
      record(`${path} assets`, assets.length > 0, `${assets.length} 个同源 JS/CSS`);
      for (const asset of new Map(assets.map((url) => [url.href, url])).values()) {
        await get(asset.pathname + asset.search, asset.pathname.endsWith('.css') ? 'text/css' : 'javascript');
      }
    } catch {
      record(path, false, '连接、超时或重定向失败；未输出响应正文');
    }
  }

  for (const path of ['/api/health', '/api/status']) {
    try {
      const body = await get(path, 'application/json');
      if (body === null) continue;
      const data = JSON.parse(body);
      if (path.endsWith('health')) {
        record('health', data.status === 'ok' && data.database === 'ok', `status=${data.status}; database=${data.database}`);
      } else {
        record('database', data.database?.healthy === true, `engine=${data.database?.engine}`);
        record('telegram', data.telegram?.connected === true && data.telegram?.mode === 'live',
          `connected=${data.telegram?.connected}; mode=${data.telegram?.mode}`);
      }
    } catch {
      record(path, false, '连接、超时、重定向或 JSON 格式错误');
    }
  }
  console.log(JSON.stringify({ checkedAt: new Date().toISOString(), origin: base.origin, failures, checks }, null, 2));
  process.exitCode = failures ? 1 : 0;
} catch {
  console.error('巡检无法启动：请提供 HTTPS 站点根地址，或确认 .runtime/cloudflared.url 存在。');
  process.exitCode = 1;
}
