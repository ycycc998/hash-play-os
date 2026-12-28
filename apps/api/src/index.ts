import { createApp } from './app';
import { loadConfig, loadLocalEnv } from './config';

async function main(): Promise<void> {
  loadLocalEnv();
  const config = loadConfig(process.env);
  const bundle = await createApp({ config });

  const shutdown = async (signal: string) => {
    bundle.app.log.info({ signal }, 'shutting down HASH PLAY API');
    try {
      await bundle.close();
      process.exit(0);
    } catch (error) {
      bundle.app.log.error({ err: error instanceof Error ? error.message : String(error) }, 'shutdown failed');
      process.exit(1);
    }
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  try {
    await bundle.app.listen({ host: config.host, port: config.port });
    if (!config.adminPassword) {
      bundle.app.log.warn(
        'ADMIN_PASSWORD is not set; admin seeding skipped. Use `pnpm admin:seed` after configuring .env.',
      );
    }
    if (!config.botToken) {
      bundle.app.log.warn('BOT_TOKEN is not set; POST /api/auth/telegram will return TELEGRAM_NOT_CONFIGURED.');
    }
    bundle.app.log.info(
      { host: config.host, port: config.port, database: bundle.driver, devAuth: config.devAuthEnabled },
      'HASH PLAY API ready',
    );
  } catch (error) {
    bundle.app.log.error({ err: error instanceof Error ? error.message : String(error) }, 'failed to start');
    await bundle.close().catch(() => undefined);
    process.exit(1);
  }
}

void main();
