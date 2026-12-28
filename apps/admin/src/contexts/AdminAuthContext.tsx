import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  API_PATHS,
  type AdminLoginResponse,
  type AdminSessionInfo,
} from '@hash-play/shared-types';
import { apiRequest, ApiError, isApiError, type RequestOptions } from '@admin/lib/api';
import {
  clearStoredAdminSession,
  getStoredAdminSession,
  setStoredAdminSession,
} from '@admin/lib/storage';

export type AdminAuthStatus = 'authenticated' | 'unauthenticated';

interface AdminAuthContextValue {
  status: AdminAuthStatus;
  admin: AdminSessionInfo | null;
  login: (username: string, password: string) => Promise<AdminLoginResponse>;
  logout: () => Promise<void>;
  request: <T>(path: string, options?: Omit<RequestOptions, 'token'>) => Promise<T>;
  /** 处理请求错误：401 清会话回登录；其余返回错误文案由调用方展示 */
  onUnauthorized: () => void;
}

const AdminAuthContext = React.createContext<AdminAuthContextValue | null>(null);

export function AdminAuthProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const initial = React.useMemo(() => getStoredAdminSession(), []);
  const [status, setStatus] = React.useState<AdminAuthStatus>(
    initial ? 'authenticated' : 'unauthenticated',
  );
  const [admin, setAdmin] = React.useState<AdminSessionInfo | null>(initial?.admin ?? null);
  const tokenRef = React.useRef<string | null>(initial?.token ?? null);

  const clearSession = React.useCallback(() => {
    tokenRef.current = null;
    clearStoredAdminSession();
    setAdmin(null);
    setStatus('unauthenticated');
  }, []);

  const onUnauthorized = React.useCallback(() => {
    clearSession();
    navigate('/login', { replace: true });
  }, [clearSession, navigate]);

  const login = React.useCallback(async (username: string, password: string) => {
    const res = await apiRequest<AdminLoginResponse>(API_PATHS.adminLogin, {
      method: 'POST',
      body: { username, password },
    });
    tokenRef.current = res.token;
    setStoredAdminSession({ token: res.token, admin: res.admin, expiresAt: res.expiresAt });
    setAdmin(res.admin);
    setStatus('authenticated');
    return res;
  }, []);

  const logout = React.useCallback(async () => {
    const token = tokenRef.current;
    if (token) {
      try {
        await apiRequest<void>(API_PATHS.adminLogout, { method: 'POST', token });
      } catch {
        /* 登出接口失败也清理本地会话 */
      }
    }
    clearSession();
    navigate('/login', { replace: true });
  }, [clearSession, navigate]);

  const request = React.useCallback(
    async <T,>(path: string, options: Omit<RequestOptions, 'token'> = {}): Promise<T> => {
      const token = tokenRef.current;
      if (!token) {
        clearSession();
        const err = new ApiError(401, 'UNAUTHORIZED', 'Not signed in');
        navigate('/login', { replace: true });
        throw err;
      }
      try {
        return await apiRequest<T>(path, { ...options, token });
      } catch (error) {
        if (isApiError(error) && error.status === 401) {
          clearSession();
          navigate('/login', { replace: true });
        }
        throw error;
      }
    },
    [clearSession, navigate],
  );

  const value = React.useMemo<AdminAuthContextValue>(
    () => ({ status, admin, login, logout, request, onUnauthorized }),
    [status, admin, login, logout, request, onUnauthorized],
  );

  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
}

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = React.useContext(AdminAuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used within AdminAuthProvider');
  return ctx;
}
