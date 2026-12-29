import * as React from 'react';
import {
  API_PATHS,
  type AdminAchievementDefinition,
  type AdminAchievementResponse,
  type AdminAchievementsResponse,
} from '@hash-play/shared-types';
import { PageHeader } from '@admin/components/PageHeader';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card } from '@admin/components/ui/card';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { isApiError } from '@admin/lib/api';
import { errorMessage, errorText } from '@admin/lib/errors';
import { canWrite, formatDateTime } from '@admin/lib/utils';

interface DialogState {
  code: string;
  enabled: boolean;
}

export function AdminAchievementsPage() {
  const { request, admin } = useAdminAuth();
  const canManage = canWrite(admin?.role);

  const [items, setItems] = React.useState<AdminAchievementDefinition[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadErrorCode, setLoadErrorCode] = React.useState<string | null>(null);
  const [dialog, setDialog] = React.useState<DialogState | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const busyRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setLoadErrorCode(null);
    try {
      const res = await request<AdminAchievementsResponse>(API_PATHS.adminAchievements);
      if (seq !== seqRef.current) return;
      setItems(res.items);
    } catch (error) {
      if (seq !== seqRef.current) return;
      if (isApiError(error) && error.status === 401) return;
      setItems(null);
      setLoadErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [request]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const resyncAfterError = React.useCallback(() => {
    void request<AdminAchievementsResponse>(API_PATHS.adminAchievements)
      .then((res) => setItems(res.items))
      .catch(() => {});
  }, [request]);

  const submitDialog = async () => {
    if (!dialog || !canManage || busyRef.current) return;
    const target = dialog;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const res = await request<AdminAchievementResponse>(
        API_PATHS.adminAchievement.replace(':code', encodeURIComponent(target.code)),
        { method: 'PATCH', body: { enabled: target.enabled } },
      );
      setItems((prev) =>
        prev ? prev.map((entry) => (entry.code === res.achievement.code ? res.achievement : entry)) : prev,
      );
      setNotice(target.enabled ? '成就已启用。' : '成就已停用。');
      setDialog(null);
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setDialog(null);
        return;
      }
      setActionError(errorText(error));
      resyncAfterError();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const selected = dialog ? items?.find((entry) => entry.code === dialog.code) : undefined;

  return (
    <div className="animate-fade-in min-w-0">
      <PageHeader
        title="成就管理"
        description="查看成就定义、真实解锁/领取统计，并启用或停用成就；管理列表不受业务功能开关门禁。"
        actions={
          <Button type="button" variant="outline" size="sm" disabled={loading || busy} onClick={() => void load()}>
            刷新列表
          </Button>
        }
      />

      {!canManage && admin ? (
        <p
          className="mb-4 rounded-xl border border-border bg-secondary/50 px-3.5 py-2.5 text-[12.5px] text-muted-foreground"
          data-testid="achievements-readonly-notice"
        >
          当前角色只读，可查看成就定义与统计，但不能启用或停用成就。
        </p>
      ) : null}

      {notice ? (
        <p role="status" className="mb-4 rounded-xl bg-success/10 px-3.5 py-2.5 text-[13px] text-success">
          {notice}
        </p>
      ) : null}
      {actionError && !dialog ? (
        <p role="alert" className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive">
          {actionError}
        </p>
      ) : null}

      {loadErrorCode && !loading ? (
        <Card role="alert" className="p-5">
          <p className="font-semibold">成就列表读取失败</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{errorMessage(loadErrorCode)}</p>
          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
            重试
          </Button>
        </Card>
      ) : loading && !items ? (
        <p role="status" className="text-[13px] text-muted-foreground">
          加载中…
        </p>
      ) : !items || items.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">暂无成就定义</p>
      ) : (
        <div className="space-y-3" data-testid="achievements-admin-list">
          {items.map((item) => (
            <Card key={item.code} data-testid={`achievement-row-${item.code}`} className="min-w-0 space-y-3 p-4">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[15px] font-bold break-all">{item.name}</h2>
                    <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11.5px] break-all">
                      {item.code}
                    </code>
                  </div>
                  <p className="text-[12.5px] break-all text-muted-foreground">
                    {item.nameKey} · {item.descriptionKey}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={item.enabled ? 'success' : 'secondary'}>{item.enabled ? '已启用' : '已停用'}</Badge>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[12.5px] sm:grid-cols-4">
                <div>
                  <dt className="text-muted-foreground">指标 / 阈值</dt>
                  <dd className="break-all">
                    {item.metricKey} / {item.threshold}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">奖励</dt>
                  <dd>
                    +{item.rewardHp} HP · +{item.rewardXp} XP
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">徽章</dt>
                  <dd className="break-all font-mono text-[11.5px]">{item.badgeKey ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">解锁 / 领取</dt>
                  <dd>
                    {item.unlockedCount} / {item.claimCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">排序 / 版本</dt>
                  <dd>
                    {item.sortOrder} / v{item.version}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-muted-foreground">更新时间</dt>
                  <dd>{formatDateTime(item.updatedAt, 'zh')}</dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center justify-end gap-2">
                {canManage ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={item.enabled ? 'outline' : 'default'}
                    disabled={busy}
                    onClick={() => {
                      setActionError('');
                      setNotice('');
                      setDialog({ code: item.code, enabled: !item.enabled });
                    }}
                  >
                    {item.enabled ? '停用' : '启用'}
                  </Button>
                ) : (
                  <span className="text-[12px] text-muted-foreground">只读</span>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(dialog && selected)}
        onOpenChange={(open) => {
          if (!open && !busyRef.current) {
            setDialog(null);
            setActionError('');
          }
        }}
        title={dialog?.enabled ? '确认启用成就？' : '确认停用成就？'}
        description={
          dialog && selected ? (
            <div className="space-y-2">
              <p>
                将{dialog.enabled ? '启用' : '停用'}「{selected.name}」（{selected.code}）。生效状态：
                {dialog.enabled ? '启用' : '停用'}。
              </p>
            </div>
          ) : null
        }
        confirmLabel={dialog?.enabled ? '确认启用' : '确认停用'}
        cancelLabel="取消"
        destructive={false}
        loading={busy}
        error={dialog ? actionError || null : null}
        onConfirm={() => void submitDialog()}
      />
    </div>
  );
}
