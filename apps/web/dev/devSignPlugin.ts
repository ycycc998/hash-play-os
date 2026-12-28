import { createHmac } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

/**
 * 仅 Vite dev server 生效的本地开发登录签名端点：GET /__dev/sign?telegramId=400001
 * 目的：dev 登录需要 HMAC_SHA256(DEV_AUTH_SECRET, ...)，而密钥绝不能打进前端包。
 * 因此只在本机 `pnpm web:dev` 的 Node 进程里读取仓库根 .env 并代签，构建产物不包含本文件。
 * 生产构建（vite build）中 `apply: 'serve'` 的插件不会执行，API 生产环境也不会注册 /api/auth/dev。
 */
function readDevSecret(repoRoot: string): string {
  const fromProcess = (process.env.DEV_AUTH_SECRET ?? '').trim();
  if (fromProcess) return fromProcess;

  const envPath = resolve(repoRoot, '.env');
  if (!existsSync(envPath)) return '';
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    if (key !== 'DEV_AUTH_SECRET') continue;
    return line
      .slice(idx + 1)
      .trim()
      .replace(/^['"]|['"]$/g, '');
  }
  return '';
}

export function devSignPlugin(options: { repoRoot: string }): Plugin {
  return {
    name: 'hash-play-dev-sign',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev/sign', (req, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.setHeader('cache-control', 'no-store');
          res.end(JSON.stringify(body));
        };

        if (req.method !== 'GET') return send(405, { error: 'METHOD_NOT_ALLOWED' });

        const url = new URL(req.url ?? '/', 'http://localhost');
        const telegramId = Number(url.searchParams.get('telegramId'));
        if (!Number.isSafeInteger(telegramId) || telegramId <= 0) {
          return send(400, { error: 'INVALID_TELEGRAM_ID' });
        }

        const secret = readDevSecret(options.repoRoot);
        if (secret.length < 16) return send(503, { error: 'DEV_AUTH_SECRET_NOT_CONFIGURED' });

        const timestamp = Date.now();
        const signature = createHmac('sha256', secret)
          .update(`hash-play-dev-auth:${telegramId}:${timestamp}`)
          .digest('hex');
        return send(200, { telegramId, timestamp, signature });
      });
    },
  };
}
