import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { sql as sqlText, type SQL } from 'drizzle-orm';
import { schema } from './schema';
import { migrate } from './migrate';

export * from './schema';
export * from './migrate';

export type DbDriver = 'postgres' | 'pglite';
/** PGlite 与 node-postgres 两种驱动共享的 Drizzle 查询接口 */
export type Db = PgDatabase<any, typeof schema>;

export interface DbHandle {
  db: Db;
  driver: DbDriver;
  /** 底层 PGlite 实例或 pg.Pool；用于迁移与健康检查 */
  raw: PGlite | pg.Pool;
  close: () => Promise<void>;
}

export interface ConnectDbOptions {
  /** 设置后使用 PostgreSQL（生产），否则使用 PGlite */
  databaseUrl?: string;
  /** PGlite 数据目录；不传或 memory:// 使用内存库（测试） */
  pgliteDir?: string;
  /** PostgreSQL 连接池上限 */
  maxPoolSize?: number;
}

/**
 * 由底层 client 构造 Drizzle 实例（database 包对外的标准工厂）。
 * api 启动时根据是否存在 DATABASE_URL 决定 driver 与 client。
 */
export function createDb(client: unknown, driver: DbDriver = 'pglite'): Db {
  if (driver === 'postgres') {
    return drizzlePg(client as pg.Pool, { schema }) as unknown as Db;
  }
  return drizzlePglite(client as PGlite, { schema }) as unknown as Db;
}

/** 根据配置创建真实连接：PostgreSQL（pg.Pool）或 PGlite */
export async function connectDb(opts: ConnectDbOptions = {}): Promise<DbHandle> {
  if (opts.databaseUrl) {
    const pool = new pg.Pool({
      connectionString: opts.databaseUrl,
      max: opts.maxPoolSize ?? 10,
      connectionTimeoutMillis: 5000,
    });
    return {
      db: createDb(pool, 'postgres'),
      driver: 'postgres',
      raw: pool,
      close: async () => {
        await pool.end();
      },
    };
  }

  const dataDir = opts.pgliteDir && opts.pgliteDir !== 'memory://' ? opts.pgliteDir : undefined;
  const pglite = dataDir ? new PGlite(dataDir) : new PGlite();
  await pglite.waitReady;
  return {
    db: createDb(pglite, 'pglite'),
    driver: 'pglite',
    raw: pglite,
    close: async () => {
      await pglite.close();
    },
  };
}

/** 对已连接的句柄执行迁移：PostgreSQL 使用独占连接，PGlite 使用实例自身 */
export async function migrateHandle(
  handle: DbHandle,
  options: { dir?: string; maxVersion?: string } = {},
): Promise<{ applied: string[] }> {
  if (handle.driver === 'postgres') {
    const pool = handle.raw as pg.Pool;
    const client = await pool.connect();
    try {
      return await migrate(client, options);
    } finally {
      client.release();
    }
  }
  return migrate(handle.raw as PGlite, options);
}

/** 从 Drizzle 的 execute 结果中稳定取出数据行（兼容 PGlite / node-postgres 返回形态） */
export async function queryRows<T = Record<string, unknown>>(db: Db, query: SQL): Promise<T[]> {
  const result = (await db.execute(query)) as unknown;
  if (Array.isArray(result)) return result as T[];
  const maybe = result as { rows?: T[] } | null;
  return maybe?.rows ?? [];
}

export async function pingDb(db: Db): Promise<boolean> {
  try {
    await queryRows(db, sqlText`SELECT 1 AS ok`);
    return true;
  } catch {
    return false;
  }
}
