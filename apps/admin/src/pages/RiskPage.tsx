import * as React from 'react';
import {
  API_PATHS,
  RISK_ALERT_STATUSES,
  RISK_SEVERITIES,
  type AdminRiskAlertResponse,
  type AdminRiskAlertsResponse,
  type AdminRiskRuleResponse,
  type AdminRiskRulesResponse,
  type AdminRiskScanResponse,
  type RiskAlertItem,
  type RiskAlertStatus,
  type RiskRuleItem,
  type RiskSeverity,
} from '@hash-play/shared-types';
import { AlertTriangle, Play, RefreshCw, ShieldAlert } from 'lucide-react';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { FeatureDisabledCard, FeatureLoadingCard } from '@admin/components/FeatureGate';
import { PageHeader } from '@admin/components/PageHeader';
import { Pagination } from '@admin/components/Pagination';
import { EmptyTable, ErrorState, TableSkeleton } from '@admin/components/States';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent } from '@admin/components/ui/card';
import { Label } from '@admin/components/ui/label';
import { Textarea } from '@admin/components/ui/textarea';
import { useToast } from '@admin/components/ui/toast';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { useAdminFeatureFlags } from '@admin/contexts/AdminFeatureFlagsContext';
import { isApiError } from '@admin/lib/api';
import { errorText } from '@admin/lib/errors';
import {
  RISK_ACTION_LABELS,
  RISK_ALERT_STATUS_BADGE,
  RISK_ALERT_STATUS_LABELS,
  RISK_SEVERITY_BADGE,
  RISK_SEVERITY_LABELS,
  adminRiskAlertPath,
  adminRiskRulePath,
} from '@admin/lib/v10';
import { canManageFeatures, canWrite, cn, formatDateTime } from '@admin/lib/utils';

const PAGE_SIZE = 20;
const NOTE_MAX = 200;

/** V1.0 M4-F10：后台风控告警处置页（受 v10.risk 门禁；默认仅告警不自动封禁，viewer 只读）。 */
export function RiskPage() {
  const flags = useAdminFeatureFlags();
  const enabled = flags.enabled('v10.risk');
  if (flags.loading && !enabled) return <FeatureLoadingCard />;
  if (!enabled) return <FeatureDisabledCard title="风控审计" flagKey="v10.risk" />;
  return <RiskPageInner />;
}

function RiskPageInner() {
  const { request, admin } = useAdminAuth();
  const { toast } = useToast();
  const writable = canWrite(admin?.role);
  const canToggleRules = canManageFeatures(admin?.role);

  const [rules, setRules] = React.useState<RiskRuleItem[] | null>(null);
  const [alerts, setAlerts] = React.useState<AdminRiskAlertsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState<RiskAlertStatus | ''>('');
  const [severityFilter, setSeverityFilter] = React.useState<RiskSeverity | ''>('');
  const [page, setPage] = React.useState(1);

  const [notice, setNotice] = React.useState('');
  const [actionError, setActionError] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const [selectedAlertId, setSelectedAlertId] = React.useState<string | null>(null);
  const [note, setNote] = React.useState('');
  const [confirmAction, setConfirmAction] = React.useState<{
    alert: RiskAlertItem;
    status: 'confirmed' | 'dismissed';
  } | null>(null);
  const [ruleDialog, setRuleDialog] = React.useState<{ rule: RiskRuleItem; nextEnabled: boolean } | null>(null);

  const busyRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (statusFilter) params.set('status', statusFilter);
    if (severityFilter) params.set('severity', severityFilter);
    try {
      const [rulesRes, alertsRes] = await Promise.all([
        request<AdminRiskRulesResponse>(API_PATHS.adminRiskRules),
        request<AdminRiskAlertsResponse>(`${API_PATHS.adminRiskAlerts}?${params.toString()}`),
      ]);
      if (seq !== seqRef.current) return;
      setRules(rulesRes.items);
      setAlerts(alertsRes);
    } catch (error) {
      if (seq !== seqRef.current) return;
      if (isApiError(error) && error.status === 401) return;
      setRules(null);
      setAlerts(null);
      setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [page, request, severityFilter, statusFilter]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const items = alerts?.items ?? [];
  const selectedAlert = items.find((item) => item.id === selectedAlertId) ?? null;

  const applyAlert = (alert: RiskAlertItem) => {
    setAlerts((prev) =>
      prev ? { ...prev, items: prev.items.map((item) => (item.id === alert.id ? alert : item)) } : prev,
    );
  };

  const confirmRuleToggle = async () => {
    if (!ruleDialog || busyRef.current) return;
    const { rule, nextEnabled } = ruleDialog;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const res = await request<AdminRiskRuleResponse>(adminRiskRulePath(rule.code), {
        method: 'PATCH',
        body: { enabled: nextEnabled },
      });
      setRules((prev) => (prev ? prev.map((item) => (item.code === res.rule.code ? res.rule : item)) : prev));
      setRuleDialog(null);
      setNotice(`已${nextEnabled ? '启用' : '停用'}规则 ${res.rule.code}`);
      toast('规则已更新', 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setRuleDialog(null);
      setActionError(errorText(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const runScan = async () => {
    if (!writable || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const res = await request<AdminRiskScanResponse>(API_PATHS.adminRiskScan, {
        method: 'POST',
        body: {},
      });
      setNotice(`扫描完成：共 ${res.scannedRules} 条启用规则，新增 ${res.createdAlerts} 条告警`);
      await load();
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setActionError(errorText(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const confirmAlertAction = async () => {
    if (!confirmAction || busyRef.current) return;
    const { alert, status } = confirmAction;
    const trimmed = note.trim();
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const res = await request<AdminRiskAlertResponse>(adminRiskAlertPath(alert.id), {
        method: 'PATCH',
        body: { status, ...(trimmed ? { note: trimmed } : {}) },
      });
      applyAlert(res.alert);
      setConfirmAction(null);
      setSelectedAlertId(res.alert.id);
      setNote('');
      setNotice(status === 'confirmed' ? '已确认该风控告警' : '已将该告警标记为误报');
      toast('告警已处置', 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setConfirmAction(null);
      setActionError(errorText(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="风控审计"
        description="风控规则启停与告警处置（默认仅告警，不自动封禁）。告警来自真实事实表扫描；处置会记录处理人、时间与原因，并写入审计日志。"
        actions={
          <div className="flex flex-wrap gap-2">
            {writable && (
              <Button type="button" size="sm" disabled={busy || loading} data-testid="risk-scan-button" onClick={() => void runScan()}>
                <Play aria-hidden="true" />
                立即扫描
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
              <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
              刷新
            </Button>
          </div>
        }
      />

      {!writable && (
        <p
          data-testid="risk-readonly-notice"
          className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-[13px] text-warning"
        >
          当前账号为只读角色（viewer），可以查看风控规则与告警，但不能扫描或处置告警。
        </p>
      )}

      {notice && (
        <p role="status" data-testid="risk-notice" className="mb-4 rounded-xl bg-success/10 px-3.5 py-2.5 text-[13px] text-success">
          {notice}
        </p>
      )}
      {actionError && (
        <p role="alert" data-testid="risk-action-error" className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive">
          {actionError}
        </p>
      )}

      {loading && !rules && !alerts ? (
        <Card>
          <TableSkeleton rows={5} cols={6} />
        </Card>
      ) : errorCode ? (
        <ErrorState
          code={errorCode}
          title={errorCode === 'FEATURE_DISABLED' ? '风控审计未开启' : undefined}
          description={
            errorCode === 'FEATURE_DISABLED'
              ? '功能开关 v10.risk 当前为关闭状态，由超级管理员开启后即可查看。'
              : undefined
          }
          onRetry={() => void load()}
        />
      ) : (
        <>
          <Card className="mb-5 overflow-hidden" data-testid="risk-rules-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
              <h2 className="text-[14px] font-semibold">风控规则（{rules?.length ?? 0}）</h2>
              {!canToggleRules && (
                <span className="text-[12px] text-muted-foreground">仅超级管理员可修改规则启停</span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-[13px]" data-testid="risk-rules-table">
                <thead>
                  <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                    <th className="px-4 py-3 font-medium">规则</th>
                    <th className="px-4 py-3 font-medium">阈值</th>
                    <th className="px-4 py-3 font-medium">严重级</th>
                    <th className="px-4 py-3 font-medium">动作</th>
                    <th className="px-4 py-3 font-medium">状态</th>
                    <th className="px-4 py-3 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {(rules ?? []).map((rule) => (
                    <tr key={rule.code} data-testid={`risk-rule-${rule.code}`} className="border-b border-border/50 last:border-0">
                      <td className="px-4 py-3 font-mono text-[12.5px]">{rule.code}</td>
                      <td className="px-4 py-3 font-mono text-[12px] break-all">
                        {Object.entries(rule.threshold)
                          .map(([key, value]) => `${key}=${value}`)
                          .join(' · ')}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={RISK_SEVERITY_BADGE[rule.severity]}>
                          {RISK_SEVERITY_LABELS[rule.severity]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">{RISK_ACTION_LABELS[rule.action]}</td>
                      <td className="px-4 py-3">
                        <Badge variant={rule.enabled ? 'success' : 'secondary'} data-testid={`risk-rule-status-${rule.code}`}>
                          {rule.enabled ? '已启用' : '已停用'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canToggleRules ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            data-testid={`risk-rule-toggle-${rule.code}`}
                            onClick={() => setRuleDialog({ rule, nextEnabled: !rule.enabled })}
                          >
                            {rule.enabled ? '停用' : '启用'}
                          </Button>
                        ) : (
                          <span className="text-[12px] text-muted-foreground">只读</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="mb-4">
            <div className="flex flex-wrap items-center gap-2.5 p-3.5">
              <label htmlFor="risk-status-filter" className="text-[12.5px] text-muted-foreground">
                状态
              </label>
              <select
                id="risk-status-filter"
                data-testid="risk-status-filter"
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value as RiskAlertStatus | '');
                  setPage(1);
                  setSelectedAlertId(null);
                }}
                className="h-10 rounded-xl border border-input bg-background px-3 text-[13px] font-medium text-foreground"
              >
                <option value="">全部状态</option>
                {RISK_ALERT_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {RISK_ALERT_STATUS_LABELS[value]}
                  </option>
                ))}
              </select>
              <label htmlFor="risk-severity-filter" className="text-[12.5px] text-muted-foreground">
                严重级
              </label>
              <select
                id="risk-severity-filter"
                data-testid="risk-severity-filter"
                value={severityFilter}
                onChange={(event) => {
                  setSeverityFilter(event.target.value as RiskSeverity | '');
                  setPage(1);
                  setSelectedAlertId(null);
                }}
                className="h-10 rounded-xl border border-input bg-background px-3 text-[13px] font-medium text-foreground"
              >
                <option value="">全部严重级</option>
                {RISK_SEVERITIES.map((value) => (
                  <option key={value} value={value}>
                    {RISK_SEVERITY_LABELS[value]}
                  </option>
                ))}
              </select>
              {alerts && (
                <span className="ml-auto rounded-full bg-secondary px-3 py-1 text-[12px] font-medium text-secondary-foreground">
                  共 {alerts.total} 条
                </span>
              )}
            </div>
          </Card>

          <Card className="mb-5 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-[13px]" data-testid="risk-alerts-table">
                <thead>
                  <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                    <th className="px-4 py-3 font-medium">规则</th>
                    <th className="px-4 py-3 font-medium">严重级</th>
                    <th className="px-4 py-3 font-medium">关联用户</th>
                    <th className="px-4 py-3 font-medium">证据摘要（纯文本）</th>
                    <th className="px-4 py-3 font-medium">状态</th>
                    <th className="px-4 py-3 font-medium">创建时间</th>
                    <th className="px-4 py-3 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 && (
                    <EmptyTable colSpan={7}>
                      <div className="flex flex-col items-center gap-2">
                        <ShieldAlert className="size-8 text-muted-foreground/50" aria-hidden="true" />
                        <span>暂无风控告警</span>
                      </div>
                    </EmptyTable>
                  )}
                  {items.map((alert) => (
                    <tr
                      key={alert.id}
                      data-testid={`risk-alert-row-${alert.id}`}
                      className={cn(
                        'border-b border-border/50 last:border-0 hover:bg-secondary/25',
                        selectedAlertId === alert.id && 'bg-secondary/40',
                      )}
                    >
                      <td className="px-4 py-3 font-mono text-[12.5px]">{alert.ruleCode}</td>
                      <td className="px-4 py-3">
                        <Badge variant={RISK_SEVERITY_BADGE[alert.severity]}>
                          {RISK_SEVERITY_LABELS[alert.severity]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11.5px] break-all">{alert.userId ?? '—（系统）'}</td>
                      <td className="max-w-[300px] px-4 py-3">
                        <span className="line-clamp-2 font-mono text-[11.5px] break-all">
                          {JSON.stringify(alert.evidence)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={RISK_ALERT_STATUS_BADGE[alert.status]} data-testid={`risk-alert-status-${alert.id}`}>
                          {RISK_ALERT_STATUS_LABELS[alert.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-[12px] whitespace-nowrap text-muted-foreground">
                        {formatDateTime(alert.createdAt, 'zh')}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          data-testid={`risk-alert-view-${alert.id}`}
                          onClick={() => {
                            setSelectedAlertId(alert.id);
                            setNote('');
                            setActionError('');
                          }}
                        >
                          查看/处置
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {alerts && (
              <Pagination
                page={alerts.page}
                pageSize={alerts.pageSize}
                total={alerts.total}
                disabled={loading}
                onPageChange={(next) => {
                  setPage(next);
                  setSelectedAlertId(null);
                }}
              />
            )}
          </Card>

          {selectedAlert && (
            <Card data-testid="risk-alert-detail" className="mb-5">
              <CardContent className="space-y-4 p-4.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-bold">告警详情</h2>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">
                      规则：{selectedAlert.ruleCode} · 创建于 {formatDateTime(selectedAlert.createdAt, 'zh')}
                      {selectedAlert.handledAt ? ` · 处置于 ${formatDateTime(selectedAlert.handledAt, 'zh')}` : ''}
                    </p>
                  </div>
                  <Badge variant={RISK_ALERT_STATUS_BADGE[selectedAlert.status]} data-testid="risk-alert-detail-status">
                    {RISK_ALERT_STATUS_LABELS[selectedAlert.status]}
                  </Badge>
                </div>

                <div className="rounded-xl border border-border/70 bg-secondary/35 px-3.5 py-3">
                  <div className="mb-1 text-[12px] text-muted-foreground">证据（纯文本）</div>
                  <pre
                    data-testid="risk-alert-evidence"
                    className="overflow-x-auto font-mono text-[12px] leading-relaxed break-all whitespace-pre-wrap"
                  >
                    {JSON.stringify(selectedAlert.evidence, null, 2)}
                  </pre>
                </div>

                {selectedAlert.handledBy && (
                  <p className="text-[12px] text-muted-foreground" data-testid="risk-alert-handler">
                    处理人：{selectedAlert.handledBy === admin?.id ? '我' : selectedAlert.handledBy}
                  </p>
                )}

                {writable ? (
                  <div className="space-y-2 border-t border-border/60 pt-3.5">
                    <Label htmlFor="risk-note">处置原因（可选，最多 {NOTE_MAX} 字）</Label>
                    <Textarea
                      id="risk-note"
                      data-testid="risk-note-input"
                      rows={2}
                      maxLength={NOTE_MAX}
                      disabled={busy}
                      placeholder="例如：已人工核实为正常邀请 / 误报原因"
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        data-testid="risk-confirm-alert"
                        onClick={() => setConfirmAction({ alert: selectedAlert, status: 'confirmed' })}
                      >
                        <AlertTriangle aria-hidden="true" />
                        确认告警
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        data-testid="risk-dismiss-alert"
                        onClick={() => setConfirmAction({ alert: selectedAlert, status: 'dismissed' })}
                      >
                        标记误报
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[12.5px] text-muted-foreground">只读角色不可处置告警。</p>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null);
        }}
        title={confirmAction?.status === 'dismissed' ? '确认标记为误报？' : '确认该风控告警？'}
        description={
          confirmAction
            ? `规则：${confirmAction.alert.ruleCode} · 严重级：${RISK_SEVERITY_LABELS[confirmAction.alert.severity]}。确认后写入处理人、处理时间与审计日志（默认仅告警，不会自动封禁用户）。`
            : ''
        }
        confirmLabel={confirmAction?.status === 'dismissed' ? '标记误报' : '确认告警'}
        loading={busy}
        error={actionError || null}
        onConfirm={() => void confirmAlertAction()}
      />

      <ConfirmDialog
        open={ruleDialog !== null}
        onOpenChange={(open) => {
          if (!open) setRuleDialog(null);
        }}
        title={ruleDialog?.nextEnabled ? '确认启用该风控规则？' : '确认停用该风控规则？'}
        description={
          ruleDialog
            ? `规则：${ruleDialog.rule.code}。停用后扫描不会再生成该规则的新告警，已有告警保留。`
            : ''
        }
        confirmLabel={ruleDialog?.nextEnabled ? '确认启用' : '确认停用'}
        loading={busy}
        onConfirm={() => void confirmRuleToggle()}
      />
    </div>
  );
}
