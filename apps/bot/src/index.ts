import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHashPlayBot, resolveBotRuntime } from './bot';

const PROJECT_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

function loadLocalEnv(): void {
  const envPath = join(PROJECT_ROOT, '.env');
  if (!existsSync(envPath)) return;
  try {
    process.loadEnvFile(envPath);
  } catch {
    // .env 仅用于本地开发；解析失败时继续使用进程环境变量
  }
}

async function main(): Promise<void> {
  loadLocalEnv();
  const runtime = resolveBotRuntime(process.env);

  if (!runtime.enabled || !runtime.config) {
    console.log(
      `[bot] not started (${runtime.reason}). Set BOT_TOKEN, BOT_USERNAME, WEBAPP_URL and TELEGRAM_LIVE=1 in .env to enable long polling.`,
    );
    return;
  }

  const bot = createHashPlayBot(runtime.config);
  const stop = async (signal: string) => {
    console.log(`[bot] received ${signal}, stopping...`);
    await bot.stop();
  };
  process.once('SIGINT', () => void stop('SIGINT'));
  process.once('SIGTERM', () => void stop('SIGTERM'));

  console.log(`[bot] starting long polling for @${runtime.config.botUsername} (Mini App: ${runtime.config.webappUrl})`);
  await bot.start({
    allowed_updates: ['message'],
    onStart: (info) => {
      console.log(`[bot] connected as @${info.username}`);
    },
  });
}

main().catch((error) => {
  // 只打印 message，避免把任何包含 token 的错误对象输出到日志
  console.error('[bot] stopped with error:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});
