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
    const { applied } = await migrateHandle(handle);
    console.log(
      applied.length > 0
        ? `[db:migrate] applied: ${applied.join(', ')} (driver=${handle.driver})`
        : `[db:migrate] up to date (driver=${handle.driver})`,
    );
  } finally {
    await handle.close();
  }
}

main().catch((error) => {
  console.error('[db:migrate] failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
