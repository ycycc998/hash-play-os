import type { LanguageCode } from '@hash-play/shared-types';
import i18n, { type BackendModule } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { getTelegramUser } from '@web/lib/telegram';
import zh from './locales/zh';

export const SUPPORTED_LANGUAGES: readonly LanguageCode[] = ['zh', 'en'];

// M4-F12：zh 是默认语言兼 fallback，随主包下发；其它语言按需动态加载。
const lazyLocales: BackendModule = {
  type: 'backend',
  init: () => {},
  read: (lng, _namespace, callback) => {
    if (lng !== 'en') return callback(null, {});
    import('./locales/en').then(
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

export function applyLanguage(code: LanguageCode): void {
  if (i18n.language !== code) void i18n.changeLanguage(code);
  if (typeof document !== 'undefined') document.documentElement.lang = code === 'zh' ? 'zh-CN' : 'en';
}

/** 首屏语言包就绪后 resolve；加载失败时回退 zh，不阻塞渲染。 */
export const i18nReady: Promise<unknown> = i18n.isInitialized
  ? Promise.resolve()
  : i18n
      .use(lazyLocales)
      .use(initReactI18next)
      .init({
        resources: { zh: { translation: zh } },
        partialBundledLanguages: true,
        lng: detectInitialLanguage(),
        fallbackLng: 'zh',
        supportedLngs: [...SUPPORTED_LANGUAGES],
        interpolation: { escapeValue: false },
        returnNull: false,
      });

export default i18n;
