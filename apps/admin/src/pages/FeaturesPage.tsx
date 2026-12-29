import * as React from 'react';
import {
  API_PATHS,
  type AdminFeatureItem,
  type AdminFeaturesResponse,
  type FeatureResponse,
} from '@hash-play/shared-types';
import { PageHeader } from '@admin/components/PageHeader';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card } from '@admin/components/ui/card';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { isApiError } from '@admin/lib/api';
import { errorMessage, errorText } from '@admin/lib/errors';
import { FEATURE_NAME_KEYS, featureMessages } from '@admin/lib/features-i18n';
import { canManageFeatures, formatDateTime } from '@admin/lib/utils';

type Language = 'zh' | 'en';
type DialogState = { kind: 'approve' | 'enable'; featureKey: string };

export function FeaturesPage() {
  const { request, admin } = useAdminAuth();
  const [language, setLanguage] = React.useState<Language>('zh');
  const t = (key: keyof typeof featureMessages.zh, options?: Record<string, string>) => {
    let text: string = featureMessages[language][key];
    if (options) {
      for (const [name, value] of Object.entries(options)) {
        text = text.replaceAll(`{{${name}}}`, value);
      }
    }
    return text;
  };
  const featureName = (featureKey: string) => {
    const nameKey = FEATURE_NAME_KEYS[featureKey];
    return nameKey ? t(nameKey) : featureKey;
  };

  const canManage = canManageFeatures(admin?.role);
  const [items, setItems] = React.useState<AdminFeatureItem[] | null>(null);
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
      const res = await request<AdminFeaturesResponse>(API_PATHS.adminFeatures);
      if (seq !== seqRef.current) return;
      setItems(res.items);
    } catch (error) {
      if (seq !== seqRef.current) return;
      // 401 由 AdminAuthContext 统一处理管理员会话失效。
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

  const applyFeature = React.useCallback((feature: AdminFeatureItem) => {
    setItems((prev) => prev?.map((item) => (item.key === feature.key ? feature : item)) ?? prev);
  }, []);

  const resyncAfterError = React.useCallback(() => {
    // 失败后不以本地乐观值改写状态，后台静默重取真实列表。
    void request<AdminFeaturesResponse>(API_PATHS.adminFeatures)
      .then((res) => setItems(res.items))
      .catch(() => {});
  }, [request]);

  const disableFeature = React.useCallback(async (item: AdminFeatureItem) => {
    if (!canManage || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const res = await request<FeatureResponse>(
        API_PATHS.adminFeature.replace(':key', encodeURIComponent(item.key)),
        { method: 'PATCH', body: { enabled: false } },
      );
      applyFeature(res.feature);
      setNotice(t('updatedNotice'));
    } catch (error) {
      if (!(isApiError(error) && error.status === 401)) {
        setActionError(errorText(error));
        resyncAfterError();
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyFeature, canManage, language, request, resyncAfterError]);

  const openDialog = (kind: DialogState['kind'], item: AdminFeatureItem) => {
    if (!canManage || busyRef.current) return;
    setActionError('');
    setNotice('');
    setDialog({ kind, featureKey: item.key });
  };

  const submitDialog = async () => {
    if (!dialog || !canManage || busyRef.current) return;
    const item = items?.find((entry) => entry.key === dialog.featureKey);
    if (!item) {
      setDialog(null);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const res = dialog.kind === 'approve'
        ? await request<FeatureResponse>(
          API_PATHS.adminFeatureApprove.replace(':key', encodeURIComponent(item.key)),
          { method: 'POST', body: {} },
        )
        : await request<FeatureResponse>(
          API_PATHS.adminFeature.replace(':key', encodeURIComponent(item.key)),
          { method: 'PATCH', body: { enabled: true } },
        );
      applyFeature(res.feature);
      setNotice(dialog.kind === 'approve' ? t('approvedNotice') : t('updatedNotice'));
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

  const selected = dialog ? items?.find((entry) => entry.key === dialog.featureKey) : undefined;
  const selectedName = selected ? featureName(selected.key) : '';

  return (
    <div className="animate-fade-in min-w-0">
      <PageHeader
        title={t('title')}
        description={t('subtitle')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
              className="h-9 rounded-lg border border-input bg-card px-2 text-[12.5px]"
            >
              <option value="zh">中文</option>
              <option value="en">English</option>
            </select>
            <Button type="button" variant="outline" size="sm" disabled={loading || busy} onClick={() => void load()}>
              {t('refresh')}
            </Button>
          </div>
        }
      />

      {!canManage && admin ? (
        <p className="mb-4 rounded-xl border border-border bg-secondary/50 px-3.5 py-2.5 text-[12.5px] text-muted-foreground" data-testid="features-readonly-notice">
          {t('readOnly')}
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
          <p className="font-semibold">{t('loadErrorTitle')}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{errorMessage(loadErrorCode)}</p>
          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
            {t('retry')}
          </Button>
        </Card>
      ) : loading && !items ? (
        <p role="status" className="text-[13px] text-muted-foreground">{t('loading')}</p>
      ) : !items || items.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">{t('empty')}</p>
      ) : (
        <div className="space-y-3" data-testid="features-list">
          {items.map((item) => {
            const approvalRecorded = Boolean(item.approvedBy && item.approvedAt);
            const needsApprovalFirst = item.requiresApproval && !approvalRecorded;
            return (
              <Card key={item.key} data-testid={`feature-row-${item.key}`} className="min-w-0 space-y-3 p-4">
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[15px] font-bold break-all">{featureName(item.key)}</h2>
                      <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11.5px] break-all">{item.key}</code>
                    </div>
                    <p className="text-[13px] break-words text-muted-foreground">{item.description}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={item.enabled ? 'success' : 'secondary'}>
                      {t(item.enabled ? 'enabled' : 'disabled')}
                    </Badge>
                    {item.requiresApproval ? (
                      <Badge variant="warning">{t('requiresApproval')}</Badge>
                    ) : (
                      <Badge variant="outline">{t('noApprovalNeeded')}</Badge>
                    )}
                    {item.requiresApproval ? (
                      <Badge variant={approvalRecorded ? 'success' : 'destructive'}>
                        {t(approvalRecorded ? 'approvedBadge' : 'unapprovedBadge')}
                      </Badge>
                    ) : null}
                  </div>
                </div>

                <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-[12.5px] sm:grid-cols-3">
                  <div className="min-w-0">
                    <dt className="text-muted-foreground">{t('approvedBy')}</dt>
                    <dd className="break-all font-mono text-[11.5px]">{item.approvedBy ?? '—'}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-muted-foreground">{t('approvedAt')}</dt>
                    <dd className="break-words">{item.approvedAt ? formatDateTime(item.approvedAt, language) : '—'}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-muted-foreground">{t('updatedAt')}</dt>
                    <dd className="break-words">{formatDateTime(item.updatedAt, language)}</dd>
                  </div>
                </dl>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {canManage ? (
                    needsApprovalFirst ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => openDialog('approve', item)}
                      >
                        {t('approve')}
                      </Button>
                    ) : item.enabled ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => void disableFeature(item)}
                      >
                        {t('disable')}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => openDialog('enable', item)}
                      >
                        {t('enable')}
                      </Button>
                    )
                  ) : (
                    <span className="text-[12px] text-muted-foreground">{t('noActions')}</span>
                  )}
                </div>
              </Card>
            );
          })}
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
        title={dialog?.kind === 'approve' ? t('confirmApproveTitle') : t('confirmEnableTitle')}
        description={
          dialog && selected ? (
            <div className="space-y-2">
              <p>
                {t(dialog.kind === 'approve' ? 'confirmApproveBody' : 'confirmEnableBody', {
                  name: selectedName,
                  key: selected.key,
                })}
              </p>
              {dialog.kind === 'approve' ? <p>{t('approveNote')}</p> : null}
              {dialog.kind === 'enable' && selected.key === 'v04.rewards' ? (
                <p>{t('confirmEnableRewards')}</p>
              ) : null}
            </div>
          ) : null
        }
        confirmLabel={dialog?.kind === 'approve' ? t('submitApprove') : t('submitEnable')}
        cancelLabel={t('cancel')}
        destructive={false}
        loading={busy}
        error={dialog ? (actionError || null) : null}
        onConfirm={() => void submitDialog()}
      />
    </div>
  );
}
