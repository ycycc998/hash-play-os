import { connectDb, migrateHandle } from '@hash-play/database';
import { loadConfig, loadLocalEnv } from '../config';
import { ensureInitialAdmin } from '../services/admin';

async function main(): Promise<void> {
  loadLocalEnv();
  const config = loadConfig(process.env);

  if (!config.adminPassword) {
    console.error('[admin:seed] ADMIN_PASSWORD is empty. Set it in .env first (never commit .env).');
    process.exitCode = 1;
    return;
  }

  const handle = await connectDb({ databaseUrl: config.databaseUrl, pgliteDir: config.pgliteDir });
  try {
    await migrateHandle(handle);
    const result = await ensureInitialAdmin(handle.db, {
      username: config.adminUsername,
      password: config.adminPassword,
    });
    if (result.created) {
      console.log(`[admin:seed] created initial admin "${config.adminUsername}" (driver=${handle.driver})`);
    } else if (result.skipped) {
      console.log('[admin:seed] skipped: no password configured');
    } else {
      console.log('[admin:seed] skipped: an admin already exists (password is never reset automatically)');
    }
  } finally {
    await handle.close();
  }
}

main().catch((error) => {
  console.error('[admin:seed] failed:', error instanceof Error ? error.message : String(error));
  process.exit(1);
});
