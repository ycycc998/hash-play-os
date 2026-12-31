/**
 * V1.0 M4-B22 轻量并发压测脚本（默认内存 PGlite，不触碰 .pglite/线上 4000）。
 * 用法：
 *   pnpm_config_verify_deps_before_run=false pnpm exec tsx scripts/b22-load-check.ts
 *   BASE_URL=http://127.0.0.1:4010 pnpm_config_verify_deps_before_run=false pnpm exec tsx scripts/b22-load-check.ts
 * 验收阈值：100 并发错误率 < 0.5%，P95 < 200ms。
 */
import { createApp } from '../apps/api/src/app';
import { loadConfig } from '../apps/api/src/config';

const TOTAL = 100;
const baseUrl = process.env.BASE_URL?.trim();

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)]! * 10) / 10;
}

async function runRound(label: string, request: () => Promise<number>) {
  // 预热 1 次
  await request();
  const durations: number[] = [];
  const statuses: number[] = [];
  const start = performance.now();
  await Promise.all(
    Array.from({ length: TOTAL }, async () => {
      const t0 = performance.now();
      try {
        statuses.push(await request());
      } catch {
        statuses.push(0);
      }
      durations.push(performance.now() - t0);
    }),
  );
  const elapsed = Math.round(performance.now() - start);
  const errors = statuses.filter((s) => s === 0 || s >= 400).length;
  const errorRate = (errors / TOTAL) * 100;
  const p95 = percentile(durations, 0.95);
  const ok = errorRate < 0.5 && p95 < 200;
  console.log(
    `[b22-load] ${label}: n=${TOTAL} errors=${errors} errorRate=${errorRate.toFixed(2)}% p95=${p95}ms total=${elapsed}ms -> ${ok ? 'PASS' : 'FAIL'}`,
  );
  return ok;
}

async function main() {
  let ok = true;
  if (baseUrl) {
    const targets: Array<[string, string]> = [
      ['GET /api/health', `${baseUrl.replace(/\/+$/, '')}/api/health`],
      ['GET /api/status', `${baseUrl.replace(/\/+$/, '')}/api/status`],
    ];
    for (const [label, url] of targets) {
      ok = (await runRound(label, async () => (await fetch(url)).status)) && ok;
    }
  } else {
    const env = {
      NODE_ENV: 'test',
      PGLITE_DIR: 'memory://',
      BOT_TOKEN: '1:PERF_TOKEN',
      BOT_USERNAME: 'hashtoy_bot',
      TELEGRAM_LIVE: '0',
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'AdminPass123!',
      RATE_LIMIT_ENABLED: 'true',
      RATE_LIMIT_MAX: '1000',
      CORS_ORIGINS: 'http://localhost:7878',
    } as NodeJS.ProcessEnv;
    const bundle = await createApp({ config: loadConfig(env) });
    await bundle.app.ready();
    try {
      ok = (await runRound('GET /api/health (in-memory inject)', async () =>
        (await bundle.app.inject({ method: 'GET', url: '/api/health' })).statusCode,
      )) && ok;
      ok = (await runRound('GET /api/status (in-memory inject)', async () =>
        (await bundle.app.inject({ method: 'GET', url: '/api/status' })).statusCode,
      )) && ok;
    } finally {
      await bundle.close();
    }
  }
  if (!ok) process.exitCode = 1;
}

main().catch((error) => {
  console.error('[b22-load] failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
