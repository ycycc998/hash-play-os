// @vitest-environment jsdom
// M4-F12 D1/D2：en 语言包挂起、失败与重试。每个用例用全新的 i18next 实例模拟一次首屏启动。
import { afterEach, describe, expect, it, vi } from 'vitest';
type I18n = typeof import('@web/i18n').default;
import en from '@web/i18n/locales/en';
import zh from '@web/i18n/locales/zh';

const EN_MODULE = '../../apps/web/src/i18n/locales/en';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

async function boot(browserLanguage: string, gate: Promise<void> = Promise.resolve()) {
  vi.resetModules();
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(browserLanguage);
  const { default: base } = await vi.importActual<{ default: I18n }>('i18next');
  vi.doMock('i18next', () => ({ default: base.createInstance() }));
  // initAsync: false 下首次加载在 import 期间同步发起，所以在模块层拦截 en 语言包。
  const load = vi.fn(async () => {
    await gate;
    return { default: en };
  });
  vi.doMock(EN_MODULE, load);
  const mod = await import('@web/i18n');
  return { mod, i18n: mod.default, load };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.doUnmock('i18next');
  vi.doUnmock(EN_MODULE);
});

describe('首屏语言包兜底', () => {
  it('en 包挂起时超时后按中文就绪，到达后切英文', async () => {
    vi.useFakeTimers();
    const gate = deferred();
    const { mod, i18n, load } = await boot('en-US', gate.promise);
    let ready = false;
    void mod.i18nReady.then(() => (ready = true));

    await vi.advanceTimersByTimeAsync(mod.FIRST_RENDER_TIMEOUT_MS - 1);
    expect(ready).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(ready).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(i18n.language).toBe('zh');
    expect(i18n.t('me.title')).toBe(zh.me.title);
    expect(document.documentElement.lang).toBe('zh-CN');

    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(i18n.language).toBe('en');
    expect(i18n.t('me.title')).toBe(en.me.title);
    expect(document.documentElement.lang).toBe('en');
  });

  it('挂起期间改选中文，迟到的 en 包不再抢占界面', async () => {
    const gate = deferred();
    const { mod, i18n } = await boot('en-US', gate.promise);
    await Promise.resolve();
    await mod.applyLanguage('zh');
    gate.resolve();
    expect(await mod.loadLanguage('en')).toBe(true);
    expect(i18n.language).toBe('zh');
  });

  it('挂起期间直接 changeLanguage 选中文，迟到的 en 包同样不抢占', async () => {
    const gate = deferred();
    const { mod, i18n } = await boot('en-US', gate.promise);
    await i18n.changeLanguage('zh');
    gate.resolve();
    expect(await mod.loadLanguage('en')).toBe(true);
    expect(i18n.language).toBe('zh');
  });

  it('加载失败保持中文，下一次切换重新请求并成功', async () => {
    const { mod, i18n } = await boot('zh-CN');
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ default: en });
    mod.localeLoaders.en = load;

    await mod.applyLanguage('en');
    expect(i18n.language).toBe('zh');
    expect(document.documentElement.lang).toBe('zh-CN');

    await mod.applyLanguage('en');
    expect(load).toHaveBeenCalledTimes(2);
    expect(i18n.language).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('中文首屏不请求 en 包，立即就绪', async () => {
    const { mod, i18n, load } = await boot('zh-CN');
    await mod.i18nReady;
    expect(load).not.toHaveBeenCalled();
    expect(i18n.language).toBe('zh');
  });

  it('英文首屏正常加载时直接以英文就绪', async () => {
    const { mod, i18n } = await boot('en-US');
    await mod.i18nReady;
    expect(i18n.language).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });
});
