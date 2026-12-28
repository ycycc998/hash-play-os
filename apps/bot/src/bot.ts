import { Bot, InlineKeyboard } from 'grammy';
import { INVITE_CODE_REGEX } from '@hash-play/shared-types';

export interface BotRuntimeConfig {
  botToken: string;
  botUsername: string;
  webappUrl: string;
}

export interface BotRuntimeResolution {
  enabled: boolean;
  reason: string;
  config?: BotRuntimeConfig;
}

export interface StartReply {
  text: string;
  reply_markup: InlineKeyboard;
  ref: string | null;
  webappUrl: string;
}

/**
 * 从 /start 的 deep-link payload 中提取邀请码。
 * 支持直接 8 位邀请码，或 `ref_<CODE>` / `ref-<CODE>` 形式；非法 payload 一律忽略。
 */
export function extractStartRef(payload: string | null | undefined): string | null {
  if (typeof payload !== 'string') return null;
  const cleaned = payload.trim().replace(/^ref[_-]?/i, '').toUpperCase();
  return INVITE_CODE_REGEX.test(cleaned) ? cleaned : null;
}

/** 生成 Mini App 地址：带有效 ref 时附加 ?ref=CODE，不覆盖已有查询参数 */
export function buildMiniAppUrl(webappUrl: string, ref: string | null): string {
  try {
    const url = new URL(webappUrl);
    if (ref) url.searchParams.set('ref', ref);
    else url.searchParams.delete('ref');
    return url.toString();
  } catch {
    return webappUrl;
  }
}

/**
 * /start 回复：带有效 ref 时用 web_app inline keyboard 直接打开 Mini App 并携带 ref；
 * 无参数或无效参数时只显示欢迎语和打开小程序按钮。
 */
export function buildStartReply(payload: string | null | undefined, config: Pick<BotRuntimeConfig, 'webappUrl'>): StartReply {
  const ref = extractStartRef(payload);
  const webappUrl = buildMiniAppUrl(config.webappUrl, ref);
  const keyboard = new InlineKeyboard().webApp('Open HASH PLAY', webappUrl);
  const text = ref
    ? [
        'Welcome to HASH PLAY!',
        '欢迎来到 HASH PLAY！',
        '',
        'Tap the button below to open the Mini App. Your invitation will be linked automatically on first login.',
        '点击下方按钮打开小程序，首次登录时将自动绑定邀请关系。',
      ].join('\n')
    : [
        'Welcome to HASH PLAY!',
        '欢迎来到 HASH PLAY！',
        '',
        'Tap the button below to open the Mini App.',
        '点击下方按钮打开小程序。',
      ].join('\n');

  return { text, reply_markup: keyboard, ref, webappUrl };
}

/**
 * 只有在 BOT_TOKEN、BOT_USERNAME、WEBAPP_URL 均存在且 TELEGRAM_LIVE=1 时才允许连接 Telegram。
 * 缺任何一项都不发起网络请求，进程优雅退出并打印提示。
 */
export function resolveBotRuntime(env: NodeJS.ProcessEnv): BotRuntimeResolution {
  const botToken = (env.BOT_TOKEN ?? '').trim();
  const botUsername = (env.BOT_USERNAME ?? '').trim().replace(/^@/, '');
  const webappUrl = (env.WEBAPP_URL ?? '').trim();
  const live = (env.TELEGRAM_LIVE ?? '').trim() === '1';

  if (!botToken) return { enabled: false, reason: 'BOT_TOKEN_MISSING' };
  if (!live) return { enabled: false, reason: 'TELEGRAM_LIVE_NOT_ENABLED' };
  if (!botUsername) return { enabled: false, reason: 'BOT_USERNAME_MISSING' };
  if (!webappUrl || !/^https?:\/\//i.test(webappUrl)) {
    return { enabled: false, reason: 'WEBAPP_URL_INVALID' };
  }
  return { enabled: true, reason: 'OK', config: { botToken, botUsername, webappUrl } };
}

/**
 * 构造 grammY Bot（纯构造，不发起网络请求；测试可直接实例化）。
 *
 * 注意：好友绑定成功只写站内通知，本 Bot 不会主动向任何人发送私信；
 * 仅响应 /start 与 /help 命令。
 */
export function createHashPlayBot(config: BotRuntimeConfig): Bot {
  const bot = new Bot(config.botToken);

  bot.command('start', async (ctx) => {
    const payload = typeof ctx.match === 'string' ? ctx.match : '';
    const reply = buildStartReply(payload, config);
    await ctx.reply(reply.text, { reply_markup: reply.reply_markup });
  });

  bot.command('help', async (ctx) => {
    await ctx.reply(
      [
        'HASH PLAY Bot / 使用说明',
        '',
        '/start — open the Mini App / 打开小程序',
        '/start <invite_code> — open with an invite / 携带邀请码打开',
        '',
        'Notifications are shown inside the Mini App only; this bot never sends friend-join private messages.',
        '好友动态仅在小程序站内通知中展示，机器人不发送私信。',
      ].join('\n'),
    );
  });

  return bot;
}
