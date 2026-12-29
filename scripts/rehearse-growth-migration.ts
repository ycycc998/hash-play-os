/**
 * 迁移演练：在「线上 .pglite 的副本」上跑迁移，验证不破坏既有数据、不改变默认行为。
 * 只读线上目录的拷贝；不连接、不停止、不写入 4000 API 与真实 .pglite。
 * 运行：pnpm exec tsx scripts/rehearse-growth-migration.ts <copyDir> [maxVersion]
 * 也支持 MIGRATIONS_MAX 环境变量（例如 0008 只应用到 growth 范围）。
 */
import { readdirSync } from 'node:fs';
import { connectDb, migrateHandle, MIGRATIONS_DIR, queryRows } from '@hash-play/database';
import { sql } from 'drizzle-orm';

const dir = process.argv[2] ?? 'artifacts/tmp-rehearsal/pglite';
const rawMax = process.argv[3] ?? process.env.MIGRATIONS_MAX ?? '';
const maxVersion = rawMax.trim() || undefined;
const migrateOptions = maxVersion ? { maxVersion } : {};

const handle = await connectDb({ pgliteDir: dir });
const db = handle.db;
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
const countIfExists = async (table: string): Promise<number | null> =>
  (await exists(table)) ? countOf(table) : null;

const snapshot = async () => {
  // 线上库可能还没有后加的某些表（例如 feature_flags / point_ledger）：先用 information_schema 判存在再计数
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
  console.log('MAX_VERSION', maxVersion ?? 'all');

  const migrated = await migrateHandle(handle, migrateOptions);
  console.log('APPLIED', JSON.stringify(migrated.applied));

  const after = await snapshot();
  console.log('AFTER', JSON.stringify(after, null, 2));

  // 既有数据行数不得变化
  for (const key of ['users', 'bindings', 'rounds', 'ledger'] as const) {
    if (Number(before.row?.[key] ?? 0) !== Number(after.row?.[key] ?? 0)) {
      throw new Error(`existing data changed: ${key} ${before.row?.[key]} -> ${after.row?.[key]}`);
    }
  }

  // 版本上限内不得记录更高版本的迁移
  const deferred = readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .filter((file) => maxVersion && file.slice(0, 4) > maxVersion)
    .sort();
  for (const file of deferred) {
    if (after.applied.includes(file)) {
      throw new Error(`deferred migration applied under max ${maxVersion}: ${file}`);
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
        where table_name in (
          'growth_rewards','achievement_definitions','user_achievements',
          'cosmetic_items','reward_items','reward_redemptions'
        ) order by 1`,
  );
  const v04Tables = await queryRows<{ table_name: string }>(
    db,
    sql`select table_name from information_schema.tables
        where table_name in (
          'achievement_definitions','user_achievements',
          'cosmetic_items','reward_items','reward_redemptions'
        ) order by 1`,
  );
  const v04UserCols = await queryRows<{ column_name: string }>(
    db,
    sql`select column_name from information_schema.columns
        where table_name = 'users'
          and column_name in ('avatar_cosmetic','frame_cosmetic','badge_cosmetic')
        order by 1`,
  );

  const deferredV04 = deferred.some(
    (file) => file.startsWith('0009_') || file.startsWith('0010_') || file.startsWith('0011_'),
  );
  if (deferredV04) {
    if (v04Tables.length > 0) {
      throw new Error(`deferred V0.4 tables created under max ${maxVersion}: ${v04Tables.map((t) => t.table_name).join(', ')}`);
    }
    if (v04UserCols.length > 0) {
      throw new Error(`deferred V0.4 user columns created under max ${maxVersion}: ${v04UserCols.map((c) => c.column_name).join(', ')}`);
    }
  }

  const seedCounts = {
    achievement_definitions: await countIfExists('achievement_definitions'),
    cosmetic_items: await countIfExists('cosmetic_items'),
    reward_items: await countIfExists('reward_items'),
    user_achievements: await countIfExists('user_achievements'),
    user_cosmetics: await countIfExists('user_cosmetics'),
    reward_redemptions: await countIfExists('reward_redemptions'),
  };
  const triggers = await queryRows<{ tgname: string }>(
    db,
    sql`select tgname from pg_trigger
        where tgname in ('growth_rewards_immutable','reward_redemptions_immutable')
        order by 1`,
  );

  const rerun = await migrateHandle(handle, migrateOptions);
  console.log(
    JSON.stringify(
      {
        maxVersion: maxVersion ?? 'all',
        shareChannelColumn: cols.length === 1,
        featureFlags: flags.map((f) => `${f.key}=${f.enabled}`),
        newTables: tables.map((t) => t.table_name),
        deferredMigrations: deferred,
        deferredApplied: deferred.filter((file) => after.applied.includes(file)),
        deferredV04Tables: v04Tables.map((t) => t.table_name),
        deferredV04UserColumns: v04UserCols.map((c) => c.column_name),
        seedCounts,
        triggers: triggers.map((t) => t.tgname),
        appliedNow: migrated.applied,
        idempotentRerun: rerun.applied,
      },
      null,
      2,
    ),
  );
} finally {
  await handle.close();
}
