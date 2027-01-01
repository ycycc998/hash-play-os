import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  type NotificationPrefsResponse,
  type UpdateNotificationPrefsRequest,
} from '@hash-play/shared-types';
import { InlineError } from '@web/components/StatusScreens';
import { Skeleton } from '@web/components/ui/skeleton';
import { Switch } from '@web/components/ui/switch';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { isApiError } from '@web/lib/api';
import { errorMessageKey } from '@web/lib/errors';
import { cn } from '@web/lib/utils';

const NOTIFY_PREFS_FLAG = 'v11.notify_prefs';

type Category = 'task' | 'social' | 'season' | 'system';
type EditableCategory = Exclude<Category, 'system'>;

const CATEGORIES: readonly Category[] = ['task', 'social', 'season', 'system'];
const ENABLED_FIELD: Record<Category, keyof NotificationPrefsResponse> = {
  task: 'taskEnabled',
  social: 'socialEnabled',
  season: 'seasonEnabled',
  system: 'systemEnabled',
};

function patchBodyFor(category: EditableCategory, next: boolean): UpdateNotificationPrefsRequest {
  if (category === 'task') return { taskEnabled: next };
  if (category === 'social') return { socialEnabled: next };
  return { seasonEnabled: next };
}

/**
 * V1.1 M5-F06：「我的 → 通知设置」分类开关（受 v11.notify_prefs 门禁）。
 * 保留既有总开关（由 MePage 负责）；此处仅渲染 4 个分类开关：
 * - GET /api/me/notification-prefs 读取；
 * - PATCH 只传变化的那一个字段（绝不传 systemEnabled）；
 * - 乐观更新，失败回滚并 toast；在途锁 + 禁用防连点；
 * - system 固定开启，置灰并提示不可关闭；flag 关返回 null 且零请求。
 */
export function NotificationPrefsSection() {
  const flags = useFeatureFlags();
  const enabled = flags.enabled(NOTIFY_PREFS_FLAG);
  if (!enabled) return null;
  return <NotificationPrefsInner />;
}

function NotificationPrefsInner() {
  const { t } = useTranslation();
  const { request } = useAuth();
  const { toast } = useToast();

  const [prefs, setPrefs] = React.useState<NotificationPrefsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [busyCategory, setBusyCategory] = React.useState<Category | null>(null);

  const seqRef = React.useRef(0);
  const lockRef = React.useRef(false);
  const prefsRef = React.useRef<NotificationPrefsResponse | null>(null);
  prefsRef.current = prefs;

  const load = React.useCallback(async (): Promise<void> => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    try {
      const res = await request<NotificationPrefsResponse>(API_PATHS.meNotificationPrefs);
      if (seq !== seqRef.current) return;
      setPrefs({
        taskEnabled: res.taskEnabled !== false,
        socialEnabled: res.socialEnabled !== false,
        seasonEnabled: res.seasonEnabled !== false,
        systemEnabled: true,
      });
    } catch (error) {
      if (seq !== seqRef.current) return;
      setPrefs(null);
      setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [request]);

  React.useEffect(() => {
    void load();
    return () => {
      seqRef.current += 1;
    };
  }, [load]);

  const toggle = async (category: EditableCategory, next: boolean): Promise<void> => {
    if (lockRef.current) return;
    const current = prefsRef.current;
    if (!current) return;
    const field = ENABLED_FIELD[category];
    if (current[field] === next) return;

    lockRef.current = true;
    setBusyCategory(category);
    // 乐观更新：立即反映点击；失败时回滚到上一次确认状态
    setPrefs({ ...current, [field]: next, systemEnabled: true });
    try {
      const res = await request<NotificationPrefsResponse>(API_PATHS.meNotificationPrefs, {
        method: 'PATCH',
        body: patchBodyFor(category, next),
      });
      setPrefs({
        taskEnabled: res.taskEnabled !== false,
        socialEnabled: res.socialEnabled !== false,
        seasonEnabled: res.seasonEnabled !== false,
        systemEnabled: true,
      });
      toast(t('notifyPrefs.saved'), 'success');
    } catch (error) {
      setPrefs(current);
      toast(t(errorMessageKey(error)), 'error');
    } finally {
      lockRef.current = false;
      setBusyCategory(null);
    }
  };

  if (loading && !prefs) {
    return (
      <div
        data-testid="notify-prefs-loading"
        className="space-y-2 border-t border-border/60 pt-4"
        aria-busy="true"
        aria-label={t('notifyPrefs.loading')}
      >
        <p className="text-[12px] text-muted-foreground">{t('notifyPrefs.loading')}</p>
        <Skeleton className="h-11 rounded-[14px]" />
        <Skeleton className="h-11 rounded-[14px]" />
        <Skeleton className="h-11 rounded-[14px]" />
      </div>
    );
  }

  if (errorCode && !prefs) {
    return (
      <div data-testid="notify-prefs" className="border-t border-border/60 pt-4">
        <InlineError code={errorCode} onRetry={() => void load()} />
      </div>
    );
  }

  if (!prefs) return null;

  return (
    <div data-testid="notify-prefs" className="space-y-1 border-t border-border/60 pt-4">
      <div>
        <h3 className="text-[13px] font-semibold">{t('notifyPrefs.title')}</h3>
        <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
          {t('notifyPrefs.desc')}
        </p>
      </div>
      <div
        role="group"
        aria-label={t('notifyPrefs.categoriesLabel')}
        className="divide-y divide-border/60"
      >
        {CATEGORIES.map((category) => {
          const isSystem = category === 'system';
          const checked = isSystem ? true : prefs[ENABLED_FIELD[category]];
          const busy = busyCategory === category;
          const switchId = `notify-pref-${category}`;
          const descId = isSystem ? `${switchId}-locked` : undefined;
          return (
            <div
              key={category}
              data-testid={`notify-pref-row-${category}`}
              className="flex min-h-[44px] items-center justify-between gap-3 py-2"
            >
              <div className="min-w-0">
                <label
                  htmlFor={switchId}
                  className={cn(
                    'block text-[14px] leading-snug font-medium',
                    isSystem && 'text-muted-foreground',
                  )}
                >
                  {t(`notifyPrefs.${category}`)}
                </label>
                {isSystem ? (
                  <p
                    id={descId}
                    data-testid="notify-pref-system-locked"
                    className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground"
                  >
                    {t('notifyPrefs.systemLocked')}
                  </p>
                ) : busy ? (
                  <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
                    {t('notifyPrefs.saving')}
                  </p>
                ) : null}
              </div>
              <Switch
                id={switchId}
                data-testid={`notify-pref-switch-${category}`}
                aria-label={t(`notifyPrefs.${category}`)}
                aria-describedby={descId}
                checked={checked}
                disabled={isSystem || busyCategory !== null}
                onCheckedChange={(next) => {
                  if (isSystem) return;
                  void toggle(category, next);
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
