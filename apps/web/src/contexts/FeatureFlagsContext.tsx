import * as React from 'react';
import { API_PATHS, type FeaturesResponse } from '@hash-play/shared-types';
import { useAuth } from '@web/contexts/AuthContext';
import { allFlagsOff, parseFeatureFlags, type FeatureFlagMap, type FeatureKey } from '@web/lib/features';

export interface FeatureFlagsValue {
  flags: FeatureFlagMap;
  /** 只有已知 key 且服务端明确开启时为 true；加载中/失败/缺失/未知 key 都是 false。 */
  enabled: (key: FeatureKey | string) => boolean;
  loading: boolean;
  /** 读取失败（网络或非 401 错误）；失败时全部按关闭处理，不回退成默认开启。 */
  failed: boolean;
  reload: () => void;
}

const DEFAULT_VALUE: FeatureFlagsValue = {
  flags: allFlagsOff(),
  enabled: () => false,
  loading: false,
  failed: false,
  reload: () => {},
};

const FeatureFlagsContext = React.createContext<FeatureFlagsValue>(DEFAULT_VALUE);

/**
 * M4-F01：登录后读取 `GET /api/features`。
 * 未登录、登出、切换用户或 token 失效时立即清空内存中的旧 flags，新会话建立后重新读取；
 * 任何失败都不展示受控业务入口。
 */
export function FeatureFlagsProvider({ children }: { children: React.ReactNode }) {
  const { status, user, request, sessionVersion = 0 } = useAuth();
  const [flags, setFlags] = React.useState<FeatureFlagMap>(() => allFlagsOff());
  const [loading, setLoading] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [revision, setRevision] = React.useState(0);
  const userId = status === 'authenticated' ? (user?.id ?? null) : null;

  React.useEffect(() => {
    // 每次会话/用户变化都先清空旧状态，避免沿用上一个用户的开关。
    setFlags(allFlagsOff());
    setFailed(false);
    setLoading(false);
    if (!userId) return;
    let cancelled = false;
    setLoading(true);
    void request<FeaturesResponse>(API_PATHS.features)
      .then((res) => {
        if (cancelled) return;
        setFlags(parseFeatureFlags(res));
      })
      .catch(() => {
        if (cancelled) return;
        // 失败（含 401 会话失效）一律关闭；401 由 AuthContext 清理并重登，sessionVersion 变化会触发重取。
        setFlags(allFlagsOff());
        setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [request, userId, sessionVersion, revision]);

  const value = React.useMemo<FeatureFlagsValue>(
    () => ({
      flags,
      enabled: (key: FeatureKey | string) => flags[key as FeatureKey] === true,
      loading,
      failed,
      reload: () => setRevision((n) => n + 1),
    }),
    [flags, loading, failed],
  );

  return <FeatureFlagsContext.Provider value={value}>{children}</FeatureFlagsContext.Provider>;
}

/** 无 Provider（或未登录）时按全部关闭处理，绝不默认开启受控入口。 */
export function useFeatureFlags(): FeatureFlagsValue {
  return React.useContext(FeatureFlagsContext);
}
