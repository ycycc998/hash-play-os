import { connectDb } from '@hash-play/database';
import { loadConfig, loadLocalEnv } from '../config';
import { cleanupSessions } from '../lib/sessions-cleanup';

async function main(): Promise<void> {
  loadLocalEnv();
  const config = loadConfig(process.env);
  const rawRetention = process.env.SESSION_REVOKED_RETENTION_DAYS?.trim();
  let revokedRetentionDays = 7;
  if (rawRetention !== undefined && rawRetention !== '') {
    const parsed = Number(rawRetention);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 3650) {
      throw new Error('SESSION_REVOKED_RETENTION_DAYS must be an integer between 0 and 3650');
    }
    revokedRetentionDays = parsed;
  }
  const handle = await connectDb({ databaseUrl: config.databaseUrl, pgliteDir: config.pgliteDir });
  try {
    const result = await cleanupSessions(handle.db, { revokedRetentionDays });
    console.log(
      `[sessions:cleanup] deleted expired=${result.deletedExpired} revoked=${result.deletedRevoked} total=${result.totalDeleted} (driver=${handle.driver})`,
    );
  } finally {
    await handle.close();
  }
}

main().catch((error) => {
  console.error('[sessions:cleanup] failed:', error instanceof Error ? error.message : String(error));
  process.exit(1);
});
