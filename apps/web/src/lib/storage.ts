/** 用户 token 只存 sessionStorage（关闭 WebView 即失效）；管理后台使用独立 key，互不混用。 */
export const USER_TOKEN_KEY = 'hp_user_token';

export function getStoredToken(): string | null {
  try {
    const value = window.sessionStorage.getItem(USER_TOKEN_KEY);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  try {
    window.sessionStorage.setItem(USER_TOKEN_KEY, token);
  } catch {
    /* 无痕模式等场景下 sessionStorage 不可用：仅保留内存态 */
  }
}

export function clearStoredToken(): void {
  try {
    window.sessionStorage.removeItem(USER_TOKEN_KEY);
  } catch {
    /* ignore */
  }
}
