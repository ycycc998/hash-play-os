/**
 * Telegram Mini Apps SDK 适配层：统一使用 window.Telegram.WebApp（由 index.html 加载官方脚本）。
 * 脚本加载失败（例如离线开发或普通浏览器）时所有方法安全降级，不抛异常。
 */

export interface TelegramUserLike {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
}

export interface TelegramWebAppLike {
  initData?: string;
  initDataUnsafe?: {
    user?: TelegramUserLike;
    start_param?: string;
  };
  colorScheme?: 'light' | 'dark' | string;
  themeParams?: Record<string, string>;
  version?: string;
  platform?: string;
  ready?: () => void;
  expand?: () => void;
  close?: () => void;
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string, options?: { try_instant_view?: boolean }) => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  HapticFeedback?: {
    impactOccurred?: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred?: (type: 'error' | 'success' | 'warning') => void;
  };
}

export function getTelegramWebApp(): TelegramWebAppLike | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { Telegram?: { WebApp?: TelegramWebAppLike } };
  const app = w.Telegram?.WebApp;
  return app && typeof app === 'object' ? app : null;
}

function readLaunchParam(name: string): string {
  if (typeof window === 'undefined') return '';
  try {
    const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash;
    const fromHash = new URLSearchParams(hash).get(name);
    if (fromHash) return fromHash;
    const fromSearch = new URLSearchParams(window.location.search).get(name);
    return fromSearch ?? '';
  } catch {
    return '';
  }
}

/** 当前 Mini App 的 initData 原始串；不在 Telegram 内时为空字符串 */
export function getInitData(): string {
  const webApp = getTelegramWebApp();
  if (webApp?.initData && webApp.initData.trim()) return webApp.initData;
  // 某些 Telegram 客户端把 initData 放在启动参数的 hash 中（tgWebAppData=...）
  return readLaunchParam('tgWebAppData');
}

export function getTelegramUser(): TelegramUserLike | null {
  const webApp = getTelegramWebApp();
  if (webApp?.initDataUnsafe?.user && typeof webApp.initDataUnsafe.user.id === 'number') {
    return webApp.initDataUnsafe.user;
  }
  const raw = getInitData();
  if (!raw) return null;
  try {
    const user = new URLSearchParams(raw).get('user');
    if (!user) return null;
    const parsed = JSON.parse(user) as TelegramUserLike;
    return parsed && typeof parsed.id === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

export function getStartParam(): string {
  const webApp = getTelegramWebApp();
  if (webApp?.initDataUnsafe?.start_param) return webApp.initDataUnsafe.start_param;
  const fromHash = readLaunchParam('tgWebAppStartParam');
  if (fromHash) return fromHash;
  const raw = getInitData();
  if (!raw) return '';
  try {
    return new URLSearchParams(raw).get('start_param') ?? '';
  } catch {
    return '';
  }
}

export function getTelegramColorScheme(): 'dark' | 'light' | null {
  const scheme = getTelegramWebApp()?.colorScheme;
  return scheme === 'dark' || scheme === 'light' ? scheme : null;
}

/** 通知 Telegram 客户端页面已就绪并尽可能展开 */
export function initTelegram(): void {
  const webApp = getTelegramWebApp();
  if (!webApp) return;
  try {
    webApp.ready?.();
    webApp.expand?.();
  } catch {
    /* 某些旧版本客户端可能不支持 expand */
  }
}

/** 分享到 Telegram：优先用 SDK openTelegramLink，浏览器环境退回 window.open */
export function openTelegramShare(shareUrl: string): void {
  const webApp = getTelegramWebApp();
  if (webApp?.openTelegramLink) {
    webApp.openTelegramLink(shareUrl);
    return;
  }
  window.open(shareUrl, '_blank', 'noopener,noreferrer');
}

/** 打开外部链接：Telegram 内用 SDK openLink 在外部浏览器打开，浏览器环境退回 window.open */
export function openExternalLink(url: string): void {
  const webApp = getTelegramWebApp();
  if (webApp?.openLink) {
    webApp.openLink(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function hapticSuccess(): void {
  try {
    getTelegramWebApp()?.HapticFeedback?.notificationOccurred?.('success');
  } catch {
    /* ignore */
  }
}

export function hapticError(): void {
  try {
    getTelegramWebApp()?.HapticFeedback?.notificationOccurred?.('error');
  } catch {
    /* ignore */
  }
}

/** 深色/浅色：Telegram colorScheme 优先，否则跟随系统 prefers-color-scheme */
export function resolveTheme(): 'dark' | 'light' {
  const fromTelegram = getTelegramColorScheme();
  if (fromTelegram) return fromTelegram;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyTheme(): () => void {
  if (typeof document === 'undefined') return () => undefined;
  const root = document.documentElement;
  const sync = () => {
    root.classList.toggle('dark', resolveTheme() === 'dark');
  };
  sync();

  const media =
    typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  if (media?.addEventListener) media.addEventListener('change', sync);
  return () => media?.removeEventListener?.('change', sync);
}
