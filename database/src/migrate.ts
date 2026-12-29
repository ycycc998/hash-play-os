import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 同时兼容 PGlite（exec）与 pg.PoolClient（query）的最小执行接口 */
export interface SqlExec {
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  exec?(sql: string): Promise<unknown>;
}

const HERE = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = join(HERE, '..', 'migrations');

async function runSql(client: SqlExec, sql: string): Promise<void> {
  if (typeof client.exec === 'function') {
    await client.exec(sql);
    return;
  }
  await client.query(sql);
}

const MAX_VERSION_RE = /^\d{4}$/;

function normalizeMaxVersion(raw: string | undefined, source: string): string | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim();
  if (!value) return undefined;
  if (!MAX_VERSION_RE.test(value)) {
    throw new Error(`Invalid ${source} "${raw}": expected a 4-digit migration prefix such as 0008`);
  }
  return value;
}

/**
 * 按文件名顺序应用 database/migrations/*.sql。
 * 已应用的迁移记录在 _migrations 表，重复执行是幂等的。
 * 可用 options.maxVersion 或环境变量 MIGRATIONS_MAX（4 位版本号，如 0008）限制本次只应用
 * 不大于该版本的迁移；默认不限制（应用目录内全部迁移）。被跳过的迁移不会写入 _migrations，
 * 以后去掉限制再运行会正常补齐。非法取值会在任何写操作前直接抛错。
 */
export async function migrate(
  client: SqlExec,
  options: { dir?: string; maxVersion?: string } = {},
): Promise<{ applied: string[] }> {
  const dir = options.dir ?? MIGRATIONS_DIR;
  const rawMax = options.maxVersion ?? process.env.MIGRATIONS_MAX;
  const maxVersion = normalizeMaxVersion(
    rawMax,
    options.maxVersion !== undefined ? 'maxVersion' : 'MIGRATIONS_MAX',
  );
  await runSql(
    client,
    'CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());',
  );
  const done = await client.query('SELECT name FROM _migrations');
  const appliedSet = new Set(done.rows.map((r) => String(r.name)));
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .filter((f) => !maxVersion || f.slice(0, 4) <= maxVersion)
    .sort();
  const appliedNow: string[] = [];

  for (const file of files) {
    if (appliedSet.has(file)) continue;
    const sql = readFileSync(join(dir, file), 'utf8');
    await runSql(client, 'BEGIN');
    try {
      await runSql(client, sql);
      await client.query('INSERT INTO _migrations (name) VALUES ($1)', [file]);
      await runSql(client, 'COMMIT');
    } catch (error) {
      await runSql(client, 'ROLLBACK');
      throw new Error(`migration ${file} failed: ${(error as Error).message}`);
    }
    appliedNow.push(file);
  }
  return { applied: appliedNow };
}
