import { readdirSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { connectDb, migrateHandle, MIGRATIONS_DIR, queryRows } from '@hash-play/database';
import { sql } from 'drizzle-orm';

const MIGRATION_FILES = readdirSync(MIGRATIONS_DIR)
  .filter((file) => file.endsWith('.sql'))
  .sort();
const UP_TO_0008 = MIGRATION_FILES.filter((file) => file.slice(0, 4) <= '0008');
const FROM_0009 = MIGRATION_FILES.filter((file) => file.slice(0, 4) > '0008');

const originalMax = process.env.MIGRATIONS_MAX;
afterEach(() => {
  if (originalMax === undefined) delete process.env.MIGRATIONS_MAX;
  else process.env.MIGRATIONS_MAX = originalMax;
});

describe('迁移上限（MIGRATIONS_MAX / maxVersion）', () => {
  it('maxVersion=0008 只应用 0000–0008；之后去掉限制补齐 0009–0011 且幂等', async () => {
    const handle = await connectDb();
    try {
      const first = await migrateHandle(handle, { maxVersion: '0008' });
      expect(first.applied).toEqual(UP_TO_0008);
      expect(first.applied.some((file) => file.slice(0, 4) > '0008')).toBe(false);

      const appliedRows = await queryRows<{ name: string }>(handle.db, sql`select name from _migrations order by name`);
      expect(appliedRows.map((row) => row.name)).toEqual(UP_TO_0008);

      const v04Tables = await queryRows<{ table_name: string }>(
        handle.db,
        sql`select table_name from information_schema.tables
            where table_name in ('achievement_definitions','user_achievements','cosmetic_items','reward_items','reward_redemptions')`,
      );
      expect(v04Tables).toEqual([]);

      // 同限制下重复执行不重复应用、也不补 0009–0011
      expect((await migrateHandle(handle, { maxVersion: '0008' })).applied).toEqual([]);

      // 去掉限制后补齐其余迁移
      const rest = await migrateHandle(handle);
      expect(rest.applied).toEqual(FROM_0009);
      expect((await migrateHandle(handle)).applied).toEqual([]);
    } finally {
      await handle.close();
    }
  });

  it('环境变量 MIGRATIONS_MAX 生效；非法值在任何写操作前失败', async () => {
    process.env.MIGRATIONS_MAX = '0008';
    const handle = await connectDb();
    try {
      const res = await migrateHandle(handle);
      expect(res.applied).toEqual(UP_TO_0008);
      expect(res.applied.at(-1)).toBe('0008_v05_growth_funnel.sql');
    } finally {
      await handle.close();
    }

    process.env.MIGRATIONS_MAX = '0008; drop table users';
    const invalidHandle = await connectDb();
    try {
      await expect(migrateHandle(invalidHandle)).rejects.toThrow(/Invalid MIGRATIONS_MAX/);
      const raw = invalidHandle.raw as { query: (q: string) => Promise<{ rows: Array<Record<string, unknown>> }> };
      const res = await raw.query(`select to_regclass('public._migrations') is not null as ok`);
      expect(Boolean(res.rows[0]?.ok)).toBe(false);
    } finally {
      await invalidHandle.close();
    }
  });
});
