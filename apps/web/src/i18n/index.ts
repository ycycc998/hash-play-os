import type { LanguageCode } from '@hash-play/shared-types';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { getTelegramUser } from '@web/lib/telegram';
import en from './locales/en';
import zh from './locales/zh';

export const SUPPORTED_LANGUAGES: readonly LanguageCode[] = ['zh', 'en'];
export const resources = {
  zh: { translation: zh },
  en: { translation: en },
} as const;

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

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources,
    lng: detectInitialLanguage(),
    fallbackLng: 'zh',
    supportedLngs: ['zh', 'en'],
    interpolation: { escapeValue: false },
    returnNull: false,
  });
}

export default i18n;
