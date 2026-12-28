import { describe, expect, it } from 'vitest';
import {
  buildMiniAppUrl,
  buildStartReply,
  createHashPlayBot,
  extractStartRef,
  resolveBotRuntime,
} from '../apps/bot/src/bot';

describe('grammY Bot（@hashtoy_bot）', () => {
  it('extractStartRef：接受 8 位邀请码与 ref_/ref- 前缀，非法 payload 返回 null', () => {
    expect(extractStartRef('ABCD2345')).toBe('ABCD2345');
    expect(extractStartRef('abcd2345')).toBe('ABCD2345');
    expect(extractStartRef('ref_ABCD2345')).toBe('ABCD2345');
    expect(extractStartRef('ref-ABCD2345')).toBe('ABCD2345');
    expect(extractStartRef('')).toBeNull();
    expect(extractStartRef(null)).toBeNull();
    expect(extractStartRef(undefined)).toBeNull();
    expect(extractStartRef('bad!')).toBeNull();
    expect(extractStartRef('TOO_LONG_PAYLOAD')).toBeNull();
  });

  it('buildMiniAppUrl：附加 ref 且不覆盖已有查询参数', () => {
    expect(buildMiniAppUrl('https://example.test/app', 'ABCD2345')).toBe('https://example.test/app?ref=ABCD2345');
    expect(buildMiniAppUrl('https://example.test/app?lang=zh', 'ABCD2345')).toBe(
      'https://example.test/app?lang=zh&ref=ABCD2345',
    );
    expect(buildMiniAppUrl('https://example.test/app?ref=OLD', null)).toBe('https://example.test/app');
  });

  it('/start 带有效 ref：欢迎语 + web_app inline keyboard 指向带 ref 的 Mini App', () => {
    const reply = buildStartReply('ABCD2345', { webappUrl: 'https://example.test/app' });
    expect(reply.ref).toBe('ABCD2345');
    expect(reply.webappUrl).toBe('https://example.test/app?ref=ABCD2345');
    expect(reply.text).toContain('Welcome to HASH PLAY');
    expect(reply.text).toContain('欢迎来到 HASH PLAY');
    const buttons = reply.reply_markup.inline_keyboard.flat();
    expect(buttons).toHaveLength(1);
    expect((buttons[0] as { web_app?: { url: string } }).web_app?.url).toBe('https://example.test/app?ref=ABCD2345');
  });

  it('/start 无参数或非法 ref：只显示欢迎语与打开小程序按钮，不携带 ref', () => {
    for (const payload of ['', null, undefined, 'bad!']) {
      const reply = buildStartReply(payload, { webappUrl: 'https://example.test/app' });
      expect(reply.ref).toBeNull();
      const buttons = reply.reply_markup.inline_keyboard.flat();
      expect((buttons[0] as { web_app?: { url: string } }).web_app?.url).toBe('https://example.test/app');
      expect(reply.text).not.toContain('invitation will be linked');
    }
  });

  it('resolveBotRuntime：缺 token / 未开 TELEGRAM_LIVE / 缺 username / 非法 URL 时优雅禁用', () => {
    const base = {
      BOT_TOKEN: '123456:TEST_TOKEN',
      BOT_USERNAME: '@hashtoy_bot',
      WEBAPP_URL: 'https://example.test/app',
      TELEGRAM_LIVE: '1',
    };
    const ok = resolveBotRuntime(base);
    expect(ok.enabled).toBe(true);
    expect(ok.reason).toBe('OK');
    expect(ok.config?.botUsername).toBe('hashtoy_bot');

    expect(resolveBotRuntime({ ...base, BOT_TOKEN: '' })).toMatchObject({ enabled: false, reason: 'BOT_TOKEN_MISSING' });
    expect(resolveBotRuntime({ ...base, TELEGRAM_LIVE: '0' })).toMatchObject({
      enabled: false,
      reason: 'TELEGRAM_LIVE_NOT_ENABLED',
    });
    expect(resolveBotRuntime({ ...base, TELEGRAM_LIVE: '' })).toMatchObject({
      enabled: false,
      reason: 'TELEGRAM_LIVE_NOT_ENABLED',
    });
    expect(resolveBotRuntime({ ...base, BOT_USERNAME: '@' })).toMatchObject({
      enabled: false,
      reason: 'BOT_USERNAME_MISSING',
    });
    expect(resolveBotRuntime({ ...base, WEBAPP_URL: 'ftp://example.test' })).toMatchObject({
      enabled: false,
      reason: 'WEBAPP_URL_INVALID',
    });
  });

  it('createHashPlayBot：纯构造 grammY Bot 不发起网络请求，仅注册 /start 与 /help', () => {
    const bot = createHashPlayBot({
      botToken: '123456:TEST_TOKEN',
      botUsername: 'hashtoy_bot',
      webappUrl: 'https://example.test/app',
    });
    expect(typeof bot.start).toBe('function');
    expect(typeof bot.handleUpdate).toBe('function');
    expect(bot.isRunning()).toBe(false);
  });
});
