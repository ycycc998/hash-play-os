/**
 * M5-OPS01 迁移幂等检查（独立 PGlite 目录，不触碰线上 .pglite / .env / 4000）。
 * 用法：pnpm exec tsx scripts/quality-gate-migrations.ts [artifacts/tmp-quality-gate-migrate]
 *
 * 流程：
 *  1. 在独立的 PGlite 目录按序应用 database/migrations/0000..最新 全部迁移（断言全部被应用）；
 *  2. 同一连接重复执行 migrate（应 0 条新增、不报错）；
 *  3. 关闭并重新打开同一目录再次执行 migrate（应 0 条新增、不报错），核对 _migrations 行数 = 迁移文件数；
 *  4. 清理临时目录，输出 JSON 摘要；任一步失败退出非 0。
 */
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { connectDb, migrateHandle, MIGRATIONS_DIR, queryRows } from '../database/src/index';

const root = fileURLToPath(new URL('..', import.meta.url));
const argDir = process.argv[2] ?? 'artifacts/tmp-quality-gate-migrate';
const dir = resolve(root, argDir);
const artifactsRoot = resolve(root, 'artifacts');

function fail(message: string): never {
  console.error(JSON.stringify({ ok: false, error: message, dir }, null, 2));
  process.exit(1);
}

// 安全护栏：只允许在仓库 artifacts/ 下的临时目录运行，绝不触碰 .pglite
if (!dir.startsWith(artifactsRoot + sep) || dir.includes(`${sep}.pglite`)) {
  fail(`PGLITE_DIR 必须是仓库 artifacts/ 下的临时目录（收到 ${argDir}）`);
}

const expected = readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith('.sql'))
  .sort();
if (expected.length === 0 || !expected[0]!.startsWith('0000')) {
  fail('database/migrations 下未找到从 0000 开始的迁移文件');
}

rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

let appliedFirst: string[];
let appliedSecond: string[];
let appliedThird: string[];
let recorded: string[];

const first = await connectDb({ pgliteDir: dir });
try {
  appliedFirst = (await migrateHandle(first)).applied;
  appliedSecond = (await migrateHandle(first)).applied;
} finally {
  await first.close();
}

const reopened = await connectDb({ pgliteDir: dir });
try {
  appliedThird = (await migrateHandle(reopened)).applied;
  const rows = await queryRows<{ name: string }>(reopened.db, sql`SELECT name FROM _migrations ORDER BY name`);
  recorded = rows.map((row) => String(row.name));
} finally {
  await reopened.close();
}

rmSync(dir, { recursive: true, force: true });

if (JSON.stringify(appliedFirst) !== JSON.stringify(expected)) {
  fail(`首次迁移未按序应用全部文件（期望 ${expected.length}，实际 ${appliedFirst.length}）`);
}
if (appliedSecond.length !== 0) fail(`同连接重复迁移仍有新增：${appliedSecond.join(', ')}`);
if (appliedThird.length !== 0) fail(`重开目录后重复迁移仍有新增：${appliedThird.join(', ')}`);
if (JSON.stringify(recorded) !== JSON.stringify(expected)) {
  fail(`_migrations 记录与迁移文件不一致（记录 ${recorded.length}，文件 ${expected.length}）`);
}

console.log(
  JSON.stringify(
    {
      ok: true,
      dir: argDir,
      migrationCount: expected.length,
      first: expected[0],
      latest: expected.at(-1),
      firstRunApplied: appliedFirst.length,
      secondRunApplied: appliedSecond.length,
      reopenRunApplied: appliedThird.length,
      recorded: recorded.length,
    },
    null,
    2,
  ),
);
