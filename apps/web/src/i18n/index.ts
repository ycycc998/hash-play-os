import type { LanguageCode } from '@hash-play/shared-types';
import i18n, { type BackendModule } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { getTelegramUser } from '@web/lib/telegram';
import zh from './locales/zh';

export const SUPPORTED_LANGUAGES: readonly LanguageCode[] = ['zh', 'en'];

/** 首屏最多等语言包这么久，超时先按中文渲染，语言包到达后再切换。 */
export const FIRST_RENDER_TIMEOUT_MS = 2500;
/** 手动切换语言最多等这么久，超时按失败处理（可再次点击重试）。 */
export const SWITCH_TIMEOUT_MS = 8000;

// M4-F12：zh 是默认语言兼 fallback，随主包下发；其它语言按需动态加载。
export const localeLoaders = { en: () => import('./locales/en') };

const lazyLocales: BackendModule = {
  type: 'backend',
  init: () => {},
  read: (lng, _namespace, callback) => {
    if (lng !== 'en') return callback(null, {});
    localeLoaders.en().then(
      (m) => callback(null, m.default),
      (error: Error) => callback(error, false),
    );
  },
};

function languageFromCode(code: string | null | undefined): LanguageCode | null {
  if (!code) return null;
  const normalized = code.toLowerCase();
  if (normalized.startsWith('zh')) return 'zh';
  if (normalized.startsWith('en')) return 'en';
  return null;
}

/**
 * 首次进入时的语言：Telegram 用户语言 > 浏览器语言 > zh。
 * 登录成功后以服务端返回的 user.languageCode 为准。
 */
export function detectInitialLanguage(): LanguageCode {
  const telegramLang = languageFromCode(getTelegramUser()?.language_code);
  if (telegramLang) return telegramLang;
  if (typeof navigator !== 'undefined') {
    const fromNavigator = languageFromCode(navigator.language);
    if (fromNavigator) return fromNavigator;
  }
  return 'zh';
}

export function normalizeLanguage(code: string | null | undefined): LanguageCode {
  return languageFromCode(code) ?? 'zh';
}

export function withTimeout<T>(task: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    task.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

const inFlight = new Map<LanguageCode, Promise<boolean>>();

/** 确保语言包已就位；返回 false 表示加载失败，可再次调用重试。 */
export function loadLanguage(code: LanguageCode): Promise<boolean> {
  const loaded = () => i18n.hasResourceBundle(code, 'translation');
  if (loaded()) return Promise.resolve(true);
  let task = inFlight.get(code);
  if (!task) {
    // 必须用 reloadResources：i18next 会记住加载失败的语言，changeLanguage 不会再请求。
    task = Promise.resolve(i18n.reloadResources([code], ['translation']))
      .then(loaded, () => false)
      .finally(() => inFlight.delete(code));
    inFlight.set(code, task);
  }
  return task;
}

let wanted: LanguageCode = 'zh';

/**
 * 切换界面语言。语言包就位后才真正切换，所以界面、i18n.language 与 <html lang> 始终一致；
 * 加载失败保持原语言。等待期间又指定了别的语言时，以最后一次为准。
 */
export async function applyLanguage(code: LanguageCode): Promise<void> {
  wanted = code;
  if (!i18n.hasResourceBundle(code, 'translation') && !(await loadLanguage(code))) return;
  if (wanted === code && i18n.language !== code) await i18n.changeLanguage(code);
}

if (!i18n.isInitialized) {
  // 任何切换调用（包括直接 changeLanguage）都会作废仍在等语言包的旧请求。
  i18n.on('languageChanging', (code) => {
    wanted = code as LanguageCode;
  });
  i18n.on('languageChanged', (code) => {
    if (typeof document !== 'undefined') document.documentElement.lang = code === 'zh' ? 'zh-CN' : 'en';
  });
  // 先用内置的 zh 同步初始化：任何时刻渲染都不会因语言包而挂起。
  void i18n
    .use(lazyLocales)
    .use(initReactI18next)
    .init({
      resources: { zh: { translation: zh } },
      partialBundledLanguages: true,
      initAsync: false,
      lng: 'zh',
      fallbackLng: 'zh',
      supportedLngs: [...SUPPORTED_LANGUAGES],
      interpolation: { escapeValue: false },
      returnNull: false,
    });
}

/** 首屏可以渲染时 resolve：语言包就绪、加载失败或超时，三者先到先算。 */
export const i18nReady: Promise<void> = withTimeout(
  applyLanguage(detectInitialLanguage()),
  FIRST_RENDER_TIMEOUT_MS,
  undefined,
);

export default i18n;
