/**
 * 迁移演练：在「线上 .pglite 的副本」上跑 0002–0011，验证不破坏既有数据、不改变默认行为。
 * 只读线上目录的拷贝；不连接、不停止、不写入 4000 API 与真实 .pglite。
 * 运行：pnpm exec tsx scripts/rehearse-growth-migration.ts <copyDir>
 */
import { connectDb, migrateHandle, queryRows } from '@hash-play/database';
import { sql } from 'drizzle-orm';

const dir = process.argv[2] ?? 'artifacts/tmp-rehearsal/pglite';

const handle = await connectDb({ pgliteDir: dir });
const db = handle.db;

const snapshot = async () => {
  // 线上库可能还没有后加的某些表（例如 feature_flags / point_ledger）：先用 information_schema 判存在再计数
  const raw = handle.raw as { query: (q: string) => Promise<{ rows: Array<Record<string, unknown>> }> };
  const exists = async (table: string): Promise<boolean> => {
    const res = await raw.query(`select to_regclass('public.${table}') is not null as ok`);
    return Boolean(res.rows[0]?.ok);
  };
  const countOf = async (table: string): Promise<number> => {
    if (!(await exists(table))) return 0;
    const res = await raw.query(`select count(*)::int as n from "${table}"`);
    return Number(res.rows[0]?.n ?? 0);
  };
  const row = {
    users: await countOf('users'),
    bindings: await countOf('invite_bindings'),
    rounds: await countOf('game_rounds'),
    ledger: await countOf('point_ledger'),
    flags: await countOf('feature_flags'),
    migrations: await countOf('_migrations'),
  };
  const applied = (await exists('_migrations'))
    ? await queryRows<{ name: string }>(db, sql`select name from _migrations order by name`)
    : [];
  return { row, applied: applied.map((r) => r.name) };
};

try {
  const before = await snapshot();
  console.log('BEFORE', JSON.stringify(before, null, 2));

  const migrated = await migrateHandle(handle);
  console.log('APPLIED', JSON.stringify(migrated.applied));

  const after = await snapshot();
  console.log('AFTER', JSON.stringify(after, null, 2));

  // 既有数据行数不得变化
  for (const key of ['users', 'bindings', 'rounds', 'ledger'] as const) {
    if (Number(before.row?.[key] ?? 0) !== Number(after.row?.[key] ?? 0)) {
      throw new Error(`existing data changed: ${key} ${before.row?.[key]} -> ${after.row?.[key]}`);
    }
  }

  const cols = await queryRows<{ column_name: string }>(
    db,
    sql`select column_name from information_schema.columns
        where table_name = 'invite_bindings' and column_name = 'share_channel'`,
  );
  const flags = await queryRows<{ key: string; enabled: boolean }>(
    db,
    sql`select key, enabled from feature_flags order by key`,
  );
  const tables = await queryRows<{ table_name: string }>(
    db,
    sql`select table_name from information_schema.tables
        where table_name in ('growth_rewards','achievements','user_achievements','cosmetic_items','reward_items') order by 1`,
  );

  console.log(
    JSON.stringify(
      {
        shareChannelColumn: cols.length === 1,
        featureFlags: flags.map((f) => `${f.key}=${f.enabled}`),
        newTables: tables.map((t) => t.table_name),
        appliedNow: migrated.applied,
        idempotentRerun: (await migrateHandle(handle)).applied,
      },
      null,
      2,
    ),
  );
} finally {
  await handle.close();
}
