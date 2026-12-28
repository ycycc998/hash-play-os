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

/**
 * 按文件名顺序应用 database/migrations/*.sql。
 * 已应用的迁移记录在 _migrations 表，重复执行是幂等的。
 */
export async function migrate(client: SqlExec, options: { dir?: string } = {}): Promise<{ applied: string[] }> {
  const dir = options.dir ?? MIGRATIONS_DIR;
  await runSql(
    client,
    'CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());',
  );
  const done = await client.query('SELECT name FROM _migrations');
  const appliedSet = new Set(done.rows.map((r) => String(r.name)));
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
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
