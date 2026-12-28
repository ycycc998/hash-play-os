#!/usr/bin/env node
/**
 * 本地开发登录签名工具（仅开发环境使用）：
 *   pnpm dev:sign 400001
 * 读取仓库根 .env 的 DEV_AUTH_SECRET（不会打印密钥），输出 POST /api/auth/dev 所需的 timestamp 与 signature。
 * 仅在 API 以 HASH_PLAY_DEV_AUTH=1 且 NODE_ENV!=production 启动时有意义。
 */
import { createHmac } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function readDevSecret() {
  if (process.env.DEV_AUTH_SECRET) return process.env.DEV_AUTH_SECRET.trim();
  const envPath = resolve(root, '.env');
  if (!existsSync(envPath)) return '';
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = /^\s*DEV_AUTH_SECRET\s*=\s*(.*)\s*$/.exec(line);
    if (match) {
      return match[1].trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return '';
}

const telegramId = Number(process.argv[2]);
if (!Number.isSafeInteger(telegramId) || telegramId <= 0) {
  console.error('用法: pnpm dev:sign <telegramId>   （telegramId 为正整数）');
  process.exit(1);
}

const secret = readDevSecret();
if (secret.length < 16) {
  console.error('DEV_AUTH_SECRET 未配置或长度不足（至少 16 位）。请检查仓库根目录 .env。');
  process.exit(1);
}

const timestamp = Date.now();
const signature = createHmac('sha256', secret).update(`hash-play-dev-auth:${telegramId}:${timestamp}`).digest('hex');

console.log('本地开发登录签名（5 分钟内有效，仅用于 HASH_PLAY_DEV_AUTH=1 的本地环境）：');
console.log(`telegramId: ${telegramId}`);
console.log(`timestamp:  ${timestamp}`);
console.log(`signature:  ${signature}`);
