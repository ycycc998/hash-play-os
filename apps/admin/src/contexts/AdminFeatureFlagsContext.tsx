import * as React from 'react';
import { API_PATHS, type AdminFeaturesResponse } from '@hash-play/shared-types';
import { isApiError, type RequestOptions } from '@admin/lib/api';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';

export interface AdminFeatureFlagsValue {
  /** 只有服务端明确 enabled === true 的 key 才算开启；未加载/失败/未知 key 一律关闭。 */
  enabled: (key: string) => boolean;
  loading: boolean;
  failed: boolean;
  reload: () => void;
}

const DEFAULT_VALUE: AdminFeatureFlagsValue = {
  enabled: () => false,
  loading: false,
  failed: false,
  reload: () => {},
};

const AdminFeatureFlagsContext = React.createContext<AdminFeatureFlagsValue>(DEFAULT_VALUE);

/**
 * 管理后台开关读取（只读消费 `GET /api/admin/features`）。
 * 用于导航与 V0.5 后台页面门禁：关闭/读取失败/加载中一律按关闭处理，不渲染受控入口、不发业务请求。
 */
export function AdminFeatureFlagsProvider({ children }: { children: React.ReactNode }) {
  const { status, request } = useAdminAuth();
  const [enabledKeys, setEnabledKeys] = React.useState<ReadonlySet<string>>(() => new Set());
  const [loading, setLoading] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [revision, setRevision] = React.useState(0);

  React.useEffect(() => {
    if (status !== 'authenticated') {
      setEnabledKeys(new Set());
      setLoading(false);
      setFailed(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    void request<AdminFeaturesResponse>(API_PATHS.adminFeatures)
      .then((res) => {
        if (cancelled) return;
        const next = new Set<string>();
        for (const item of Array.isArray(res?.items) ? res.items : []) {
          if (item && typeof item.key === 'string' && item.enabled === true) next.add(item.key);
        }
        setEnabledKeys(next);
      })
      .catch((error) => {
        if (cancelled) return;
        if (isApiError(error) && error.status === 401) return;
        setEnabledKeys(new Set());
        setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [request, revision, status]);

  const value = React.useMemo<AdminFeatureFlagsValue>(
    () => ({
      enabled: (key: string) => enabledKeys.has(key),
      loading,
      failed,
      reload: () => setRevision((n) => n + 1),
    }),
    [enabledKeys, loading, failed],
  );

  return (
    <AdminFeatureFlagsContext.Provider value={value}>{children}</AdminFeatureFlagsContext.Provider>
  );
}

export function useAdminFeatureFlags(): AdminFeatureFlagsValue {
  return React.useContext(AdminFeatureFlagsContext);
}

/** 供测试/局部包装使用的可选 request 解耦类型（与 AdminAuthContext.request 兼容） */
export type AdminFlagRequest = <T>(path: string, options?: Omit<RequestOptions, 'token'>) => Promise<T>;
