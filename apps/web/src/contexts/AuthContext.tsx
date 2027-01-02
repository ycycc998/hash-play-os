import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  API_PATHS,
  type AuthTelegramResponse,
  type InviteOverview,
  type InviterPreview,
  type MeResponse,
  type UserPublic,
} from '@hash-play/shared-types';
import { useToast } from '@web/components/ui/toast';
import { applyLanguage } from '@web/i18n';
import { apiRequest, ApiError, isApiError, type RequestOptions } from '@web/lib/api';
import { probeDevAuth, submitDevLogin, type DevLoginInput } from '@web/lib/devAuth';
import { shareChannelFromStartParam, trackClientEvent } from '@web/lib/growth';
import { captureRefFromSearch, clearPendingRef, getPendingRef } from '@web/lib/ref';
import { clearStoredToken, getStoredToken, setStoredToken } from '@web/lib/storage';
import { applyTheme, getInitData, getStartParam, initTelegram } from '@web/lib/telegram';

export type AuthStatus =
  | 'loading'
  | 'authenticated'
  | 'needsTelegram'
  | 'loggedOut'
  | 'invalidInitData'
  | 'banned'
  | 'rateLimited'
  | 'error';

interface AuthContextValue {
  status: AuthStatus;
  user: UserPublic | null;
  invite: InviteOverview | null;
  errorCode: string | null;
  devEnabled: boolean;
  devChecked: boolean;
  pendingRef: string | null;
  /** 首次绑定成功后的邀请人预览（首屏邀请横幅用）；没有绑定或已消费为 null */
  inviterPreview: InviterPreview | null;
  /** 每次新会话建立/重新登录递增，供依赖会话的上下文（如 feature flags）清理并重取 */
  sessionVersion: number;
  request: <T>(path: string, options?: Omit<RequestOptions, 'token'>) => Promise<T>;
  refreshMe: () => Promise<void>;
  updateUser: (user: UserPublic) => void;
  updateInvite: (invite: InviteOverview) => void;
  signInWithTelegram: () => Promise<void>;
  loginWithDev: (input: DevLoginInput) => Promise<void>;
  handleFatalAuthError: (error: unknown) => boolean;
  reportBanned: () => void;
  logout: () => Promise<void>;
  retry: () => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [status, setStatus] = React.useState<AuthStatus>('loading');
  const [user, setUser] = React.useState<UserPublic | null>(null);
  const [invite, setInvite] = React.useState<InviteOverview | null>(null);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [devEnabled, setDevEnabled] = React.useState(false);
  const [devChecked, setDevChecked] = React.useState(false);
  const [pendingRef, setPendingRefState] = React.useState<string | null>(null);
  const [inviterPreview, setInviterPreview] = React.useState<InviterPreview | null>(null);
  const [sessionVersion, setSessionVersion] = React.useState(0);

  const tokenRef = React.useRef<string | null>(null);
  const reauthRef = React.useRef<Promise<void> | null>(null);
  const bootRef = React.useRef<Promise<void> | null>(null);

  /** 统一处理会改变页面状态的登录错误；返回 true 表示已切换到对应状态页 */
  const handleFatalAuthError = React.useCallback((error: unknown): boolean => {
    if (!isApiError(error)) {
      setErrorCode('UNKNOWN');
      setStatus('error');
      return true;
    }
    if (error.code === 'USER_BANNED') {
      tokenRef.current = null;
      clearStoredToken();
      setUser(null);
      setInvite(null);
      setErrorCode(error.code);
      setStatus('banned');
      return true;
    }
    if (error.code === 'INVALID_INIT_DATA' || error.code === 'INIT_DATA_EXPIRED') {
      tokenRef.current = null;
      clearStoredToken();
      setErrorCode(error.code);
      setStatus('invalidInitData');
      return true;
    }
    if (error.code === 'RATE_LIMITED') {
      setErrorCode(error.code);
      setStatus('rateLimited');
      return true;
    }
    if (error.code === 'INVALID_DEV_AUTH' || error.code === 'VALIDATION_ERROR') {
      // 表单类错误：停留在当前页面，由调用方 toast 提示
      return false;
    }
    setErrorCode(error.code);
    setStatus('error');
    return true;
  }, []);

  const establishSession = React.useCallback(async (resp: AuthTelegramResponse): Promise<void> => {
    tokenRef.current = resp.token;
    setStoredToken(resp.token);
    setInviterPreview(resp.inviterPreview ?? null);
    try {
      const me = await apiRequest<MeResponse>(API_PATHS.me, { token: resp.token });
      setUser(me.user);
      setInvite(me.invite);
      void applyLanguage(me.user.languageCode);
      setErrorCode(null);
      setStatus('authenticated');
      setSessionVersion((n) => n + 1);
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        tokenRef.current = null;
        clearStoredToken();
      }
      throw error;
    }
  }, []);

  const loginWithTelegram = React.useCallback(
    async (opts: { announce?: boolean } = {}): Promise<void> => {
      const initData = getInitData();
      if (!initData) {
        setStatus('needsTelegram');
        setErrorCode(null);
        return;
      }
      setStatus('loading');
      setErrorCode(null);
      try {
        const ref = getPendingRef();
        const resp = await apiRequest<AuthTelegramResponse>(API_PATHS.authTelegram, {
          method: 'POST',
          body: { initData, ...(ref ? { ref } : {}), channel: 'telegram' },
        });
        clearPendingRef();
        setPendingRefState(null);
        await establishSession(resp);
        if (opts.announce) {
          toast(t(resp.isNewUser ? 'auth.welcomeNew' : 'auth.welcomeBack'), 'success');
          if (resp.inviteBinding.status === 'bound') {
            toast(t('auth.bindingBound'), 'success');
          }
        }
        if (resp.inviteBinding.status === 'rejected') {
          toast(
            t(
              resp.inviteBinding.reason === 'INVITE_ALREADY_BOUND'
                ? 'auth.bindingAlreadyBound'
                : 'auth.bindingRejected',
            ),
            'info',
          );
        }
      } catch (error) {
        if (!handleFatalAuthError(error)) {
          setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
          setStatus('error');
        }
      }
    },
    [establishSession, handleFatalAuthError, t, toast],
  );

  const loginWithTelegramRef = React.useRef(loginWithTelegram);
  loginWithTelegramRef.current = loginWithTelegram;

  /** 收到 401：清 token 并用当前 initData 静默重新登录（并发请求共用同一个 Promise） */
  const reloginAfterUnauthorized = React.useCallback((): Promise<void> => {
    if (reauthRef.current) return reauthRef.current;
    tokenRef.current = null;
    clearStoredToken();
    const task = (async () => {
      if (!getInitData()) {
        setUser(null);
        setInvite(null);
        setErrorCode('UNAUTHORIZED');
        setStatus('needsTelegram');
        return;
      }
      await loginWithTelegramRef.current({ announce: false });
    })().finally(() => {
      reauthRef.current = null;
    });
    reauthRef.current = task;
    return task;
  }, []);

  const request = React.useCallback(
    async <T,>(path: string, options: Omit<RequestOptions, 'token'> = {}): Promise<T> => {
      const token = tokenRef.current;
      if (!token) {
        const err = new ApiError(401, 'UNAUTHORIZED', 'Not signed in');
        void reloginAfterUnauthorized();
        throw err;
      }
      try {
        return await apiRequest<T>(path, { ...options, token });
      } catch (error) {
        if (isApiError(error)) {
          if (error.code === 'USER_BANNED') {
            handleFatalAuthError(error);
          } else if (error.status === 401) {
            await reloginAfterUnauthorized();
          }
        }
        throw error;
      }
    },
    [handleFatalAuthError, reloginAfterUnauthorized],
  );

  const refreshMe = React.useCallback(async (): Promise<void> => {
    const me = await request<MeResponse>(API_PATHS.me);
    setUser(me.user);
    setInvite(me.invite);
  }, [request]);

  const updateUser = React.useCallback((next: UserPublic) => setUser(next), []);
  const updateInvite = React.useCallback((next: InviteOverview) => setInvite(next), []);

  const loginWithDev = React.useCallback(
    async (input: DevLoginInput): Promise<void> => {
      const resp = await submitDevLogin(input);
      clearPendingRef();
      setPendingRefState(null);
      await establishSession(resp);
      toast(t(resp.isNewUser ? 'auth.welcomeNew' : 'auth.welcomeBack'), 'success');
      if (resp.inviteBinding.status === 'bound') toast(t('auth.bindingBound'), 'success');
    },
    [establishSession, t, toast],
  );

  const reportBanned = React.useCallback(() => {
    tokenRef.current = null;
    clearStoredToken();
    setUser(null);
    setInvite(null);
    setErrorCode('USER_BANNED');
    setStatus('banned');
  }, []);

  const logout = React.useCallback(async (): Promise<void> => {
    const token = tokenRef.current;
    if (token) {
      try {
        await apiRequest<void>(API_PATHS.authLogout, { method: 'POST', token, responseType: 'void' });
      } catch {
        /* 即使服务端登出失败，也清除本地会话（服务端会话有 TTL） */
      }
    }
    tokenRef.current = null;
    clearStoredToken();
    setUser(null);
    setInvite(null);
    setInviterPreview(null);
    setErrorCode(null);
    setStatus('loggedOut');
    setSessionVersion((n) => n + 1);
    navigate('/', { replace: true });
  }, [navigate]);

  const retry = React.useCallback((): void => {
    setStatus('loading');
    setErrorCode(null);
    const stored = getStoredToken();
    if (stored) {
      tokenRef.current = stored;
      void (async () => {
        try {
          const me = await apiRequest<MeResponse>(API_PATHS.me, { token: stored });
          setUser(me.user);
          setInvite(me.invite);
          void applyLanguage(me.user.languageCode);
          setStatus('authenticated');
        } catch (error) {
          tokenRef.current = null;
          clearStoredToken();
          if (!handleFatalAuthError(error) || (isApiError(error) && error.status === 401)) {
            await loginWithTelegramRef.current({ announce: false });
          }
        }
      })();
      return;
    }
    void loginWithTelegramRef.current({ announce: false });
  }, [handleFatalAuthError]);

  // 首次启动：应用主题 → 捕获 ?ref → 探测 dev 登录 → 复用 token 或 Telegram 登录
  React.useEffect(() => {
    const cleanupTheme = applyTheme();
    initTelegram();
    setPendingRefState(captureRefFromSearch(window.location.search));

    if (!bootRef.current) {
      bootRef.current = (async () => {
        void probeDevAuth().then((enabled) => {
          setDevEnabled(enabled);
          setDevChecked(true);
        });

        const stored = getStoredToken();
        if (stored) {
          tokenRef.current = stored;
          try {
            const me = await apiRequest<MeResponse>(API_PATHS.me, { token: stored });
            setUser(me.user);
            setInvite(me.invite);
            void applyLanguage(me.user.languageCode);
            setStatus('authenticated');
            return;
          } catch (error) {
            tokenRef.current = null;
            clearStoredToken();
            if (isApiError(error) && error.code === 'USER_BANNED') {
              handleFatalAuthError(error);
              return;
            }
            if (isApiError(error) && error.code === 'RATE_LIMITED') {
              handleFatalAuthError(error);
              return;
            }
            if (!isApiError(error) || error.status !== 401) {
              if (!getInitData()) {
                setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
                setStatus('error');
                return;
              }
            }
          }
        }
        await loginWithTelegramRef.current({ announce: false });
      })();
    }
    void bootRef.current;

    return () => cleanupTheme?.();
  }, [handleFatalAuthError]);

  // V0.5 增长：落地页曝光（一次会话只报一次）。带邀请进来才报，渠道取自 Telegram start_param。
  const landingTrackedRef = React.useRef(false);
  React.useEffect(() => {
    if (status !== 'authenticated' || landingTrackedRef.current) return;
    const startParam = getStartParam();
    const type = startParam || getPendingRef();
    if (!type) return;
    landingTrackedRef.current = true;
    const channel = startParam ? shareChannelFromStartParam(startParam) : null;
    trackClientEvent(request, 'landing_view', {
      hasRef: true,
      ...(channel ? { channel } : {}),
    });
  }, [status, request]);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      invite,
      errorCode,
      devEnabled,
      devChecked,
      pendingRef,
      inviterPreview,
      sessionVersion,
      request,
      refreshMe,
      updateUser,
      updateInvite,
      signInWithTelegram: () => loginWithTelegram({ announce: true }),
      loginWithDev,
      handleFatalAuthError,
      reportBanned,
      logout,
      retry,
    }),
    [
      status,
      user,
      invite,
      errorCode,
      devEnabled,
      devChecked,
      pendingRef,
      inviterPreview,
      sessionVersion,
      request,
      refreshMe,
      updateUser,
      updateInvite,
      loginWithTelegram,
      loginWithDev,
      handleFatalAuthError,
      reportBanned,
      logout,
      retry,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
