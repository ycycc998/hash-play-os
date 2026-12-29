import { connectDb, migrateHandle } from './index';

function loadEnv(): void {
  try {
    process.loadEnvFile('.env');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

async function main(): Promise<void> {
  loadEnv();
  const handle = await connectDb({
    databaseUrl: process.env.DATABASE_URL,
    pgliteDir: process.env.PGLITE_DIR ?? '.pglite',
  });
  try {
    const maxVersion = process.env.MIGRATIONS_MAX?.trim();
    const { applied } = await migrateHandle(handle);
    const suffix = `driver=${handle.driver}${maxVersion ? `, max=${maxVersion}` : ''}`;
    console.log(
      applied.length > 0
        ? `[db:migrate] applied: ${applied.join(', ')} (${suffix})`
        : `[db:migrate] up to date (${suffix})`,
    );
  } finally {
    await handle.close();
  }
}

main().catch((error) => {
  console.error('[db:migrate] failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
