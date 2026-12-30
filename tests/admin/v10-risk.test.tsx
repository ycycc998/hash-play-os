// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { RiskAlertItem, RiskRuleItem } from '@hash-play/shared-types';
import { RiskPage } from '@admin/pages/RiskPage';
import { ToastProvider } from '@admin/components/ui/toast';
import { ApiError } from '@admin/lib/api';

const m = vi.hoisted(() => ({ request: vi.fn(), role: 'operator' as string, flags: [] as string[], adminId: 'admin-1' }));
vi.mock('@admin/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({
    request: m.request,
    admin: { id: m.adminId, username: 'admin', role: m.role },
  }),
}));
vi.mock('@admin/contexts/AdminFeatureFlagsContext', () => ({
  useAdminFeatureFlags: () => ({
    enabled: (key: string) => m.flags.includes(key),
    loading: false,
    failed: false,
    reload: () => {},
  }),
}));

function makeRule(overrides: Partial<RiskRuleItem> = {}): RiskRuleItem {
  return {
    code: 'high_frequency_invite',
    threshold: { maxEvents: 10, windowMinutes: 60 },
    severity: 'high',
    action: 'alert_only',
    enabled: true,
    updatedAt: '2026-12-31T01:00:00.000Z',
    ...overrides,
  };
}

function makeAlert(overrides: Partial<RiskAlertItem> = {}): RiskAlertItem {
  return {
    id: 'alert-1',
    userId: 'user-1',
    ruleCode: 'high_frequency_invite',
    severity: 'high',
    evidence: { count: 10, note: '<img src=x onerror="alert(1)"><script>window.__riskXss=1</script>' },
    status: 'open',
    handledBy: null,
    handledAt: null,
    createdAt: '2026-12-31T01:00:00.000Z',
    ...overrides,
  };
}

function writes() {
  return m.request.mock.calls.filter((call) => {
    const method = call[1]?.method ?? 'GET';
    return method !== 'GET';
  });
}

let rules: RiskRuleItem[];
let alerts: RiskAlertItem[];
let actionError: Error | null;

beforeEach(() => {
  vi.resetAllMocks();
  m.role = 'operator';
  m.flags = ['v10.risk'];
  m.adminId = 'admin-1';
  actionError = null;
  rules = [
    makeRule(),
    makeRule({
      code: 'admin_write_denied_burst',
      threshold: { maxDenied: 5, windowMinutes: 10 },
      severity: 'low',
      enabled: true,
    }),
  ];
  alerts = [
    makeAlert(),
    makeAlert({
      id: 'alert-2',
      ruleCode: 'admin_write_denied_burst',
      severity: 'low',
      userId: null,
      evidence: { adminId: 'admin-9', denials: 5 },
      status: 'dismissed',
      handledBy: 'admin-9',
      handledAt: '2026-12-31T02:00:00.000Z',
    }),
  ];
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path === '/api/admin/risk/rules' && (!options || !options.method || options.method === 'GET')) {
      return { items: rules.map((rule) => ({ ...rule })) };
    }
    if (path === '/api/admin/risk/scan' && options?.method === 'POST') {
      if (actionError) throw actionError;
      return { scannedRules: 2, createdAlerts: 1 };
    }
    if (path.startsWith('/api/admin/risk/rules/') && options?.method === 'PATCH') {
      if (actionError) throw actionError;
      const code = path.split('/')[5]!;
      const body = options.body as { enabled: boolean };
      const updated = { ...rules.find((rule) => rule.code === code)!, enabled: body.enabled };
      rules = rules.map((rule) => (rule.code === code ? updated : rule));
      return { rule: updated };
    }
    if (path.startsWith('/api/admin/risk/alerts?') && (!options || !options.method || options.method === 'GET')) {
      const params = new URL(path, 'http://localhost').searchParams;
      const status = params.get('status');
      const severity = params.get('severity');
      const items = alerts.filter(
        (alert) => (!status || alert.status === status) && (!severity || alert.severity === severity),
      );
      return { items: items.map((alert) => ({ ...alert })), page: 1, pageSize: 20, total: items.length };
    }
    if (path.startsWith('/api/admin/risk/alerts/') && options?.method === 'PATCH') {
      if (actionError) throw actionError;
      const id = path.split('/')[5]!;
      const body = options.body as { status: 'confirmed' | 'dismissed' };
      const updated = {
        ...alerts.find((alert) => alert.id === id)!,
        status: body.status,
        handledBy: m.adminId,
        handledAt: '2026-12-31T03:00:00.000Z',
      };
      alerts = alerts.map((alert) => (alert.id === id ? updated : alert));
      return { alert: updated };
    }
    throw new Error(`Unexpected request ${path}`);
  });
});

afterEach(cleanup);

describe('V1.0 M4-F10 后台风控告警处置页（v10.risk）', () => {
  it('flag 关闭：显示未开启且不发请求', async () => {
    m.flags = [];
    render(<ToastProvider><RiskPage /></ToastProvider>);
    expect(await screen.findByText('风控审计未开启')).toBeInTheDocument();
    expect(m.request).not.toHaveBeenCalled();
  });

  it('operator：规则与告警加载、筛选、扫描、告警证据纯文本渲染、确认/误报留原因', async () => {
    render(<ToastProvider><RiskPage /></ToastProvider>);
    await screen.findByTestId('risk-alerts-table');
    expect(m.request).toHaveBeenCalledWith('/api/admin/risk/rules');
    expect(m.request).toHaveBeenCalledWith('/api/admin/risk/alerts?page=1&pageSize=20');
    expect(screen.getByTestId('risk-rule-high_frequency_invite')).toHaveTextContent('maxEvents=10');
    expect(screen.getByTestId('risk-rule-high_frequency_invite')).toHaveTextContent('仅告警');
    expect(screen.getByTestId('risk-rule-status-high_frequency_invite')).toHaveTextContent('已启用');
    // operator 不可启停规则
    expect(screen.queryByTestId('risk-rule-toggle-high_frequency_invite')).not.toBeInTheDocument();
    expect(screen.getByText('仅超级管理员可修改规则启停')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('risk-status-filter'), { target: { value: 'open' } });
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/risk/alerts?page=1&pageSize=20&status=open'),
    );
    expect(screen.queryByTestId('risk-alert-row-alert-2')).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId('risk-status-filter'), { target: { value: '' } });
    fireEvent.change(screen.getByTestId('risk-severity-filter'), { target: { value: 'low' } });
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/risk/alerts?page=1&pageSize=20&severity=low'),
    );
    fireEvent.change(screen.getByTestId('risk-severity-filter'), { target: { value: '' } });
    await screen.findByTestId('risk-alert-row-alert-1');

    // 显式扫描
    fireEvent.click(screen.getByTestId('risk-scan-button'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/risk/scan', { method: 'POST', body: {} }),
    );
    expect(await screen.findByTestId('risk-notice')).toHaveTextContent('新增 1 条告警');

    // 查看告警详情：证据按纯文本渲染防 XSS
    fireEvent.click(screen.getByTestId('risk-alert-view-alert-1'));
    const detail = await screen.findByTestId('risk-alert-detail');
    const evidence = within(detail).getByTestId('risk-alert-evidence');
    expect(evidence.textContent).toContain('<img src=x onerror=');
    expect(evidence.textContent).toContain('window.__riskXss=1');
    expect(detail.querySelectorAll('img')).toHaveLength(0);
    expect(detail.querySelectorAll('script')).toHaveLength(0);
    expect((window as unknown as { __riskXss?: number }).__riskXss).toBeUndefined();

    // 确认告警：弹确认框 + 原因写入审计
    fireEvent.change(screen.getByTestId('risk-note-input'), { target: { value: '人工核实为脚本邀请' } });
    fireEvent.click(screen.getByTestId('risk-confirm-alert'));
    const confirmDialog = await screen.findByRole('dialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: '确认告警' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/risk/alerts/alert-1', {
        method: 'PATCH',
        body: { status: 'confirmed', note: '人工核实为脚本邀请' },
      }),
    );
    expect(await screen.findByTestId('risk-alert-detail-status')).toHaveTextContent('已确认');
    expect(screen.getByTestId('risk-alert-handler')).toHaveTextContent('处理人：我');

    // 标记误报（无原因也可提交）
    fireEvent.click(screen.getByTestId('risk-dismiss-alert'));
    const dismissDialog = await screen.findByRole('dialog');
    fireEvent.click(within(dismissDialog).getByRole('button', { name: '标记误报' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/risk/alerts/alert-1', {
        method: 'PATCH',
        body: { status: 'dismissed' },
      }),
    );
    expect(await screen.findByTestId('risk-alert-detail-status')).toHaveTextContent('已误报');
  });

  it('super_admin：可二次确认启停风控规则并更新状态', async () => {
    m.role = 'super_admin';
    render(<ToastProvider><RiskPage /></ToastProvider>);
    await screen.findByTestId('risk-alerts-table');
    fireEvent.click(screen.getByTestId('risk-rule-toggle-high_frequency_invite'));
    expect(await screen.findByText('确认停用该风控规则？')).toBeInTheDocument();
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认停用' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/risk/rules/high_frequency_invite', {
        method: 'PATCH',
        body: { enabled: false },
      }),
    );
    expect(await screen.findByTestId('risk-rule-status-high_frequency_invite')).toHaveTextContent('已停用');
    expect(screen.getByTestId('risk-rule-toggle-high_frequency_invite')).toHaveTextContent('启用');

    fireEvent.click(screen.getByTestId('risk-rule-toggle-high_frequency_invite'));
    const dialog2 = await screen.findByRole('dialog');
    fireEvent.click(within(dialog2).getByRole('button', { name: '确认启用' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/risk/rules/high_frequency_invite', {
        method: 'PATCH',
        body: { enabled: true },
      }),
    );
    expect(await screen.findByTestId('risk-rule-status-high_frequency_invite')).toHaveTextContent('已启用');
  });

  it('viewer 只读：可看规则与告警，但没有扫描/启停/处置控件且零写请求', async () => {
    m.role = 'viewer';
    render(<ToastProvider><RiskPage /></ToastProvider>);
    await screen.findByTestId('risk-alerts-table');
    expect(screen.getByTestId('risk-readonly-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('risk-scan-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('risk-rule-toggle-high_frequency_invite')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('risk-alert-view-alert-1'));
    await screen.findByTestId('risk-alert-detail');
    expect(screen.queryByTestId('risk-confirm-alert')).not.toBeInTheDocument();
    expect(screen.queryByTestId('risk-dismiss-alert')).not.toBeInTheDocument();
    expect(screen.getByText('只读角色不可处置告警。')).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it('错误码提示：处置 RISK_ALERT_NOT_FOUND 与加载 FEATURE_DISABLED', async () => {
    render(<ToastProvider><RiskPage /></ToastProvider>);
    await screen.findByTestId('risk-alerts-table');
    fireEvent.click(screen.getByTestId('risk-alert-view-alert-1'));
    await screen.findByTestId('risk-alert-detail');
    actionError = new ApiError(404, 'RISK_ALERT_NOT_FOUND');
    fireEvent.click(screen.getByTestId('risk-confirm-alert'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认告警' }));
    expect(await screen.findByTestId('risk-action-error')).toHaveTextContent('未找到该风控告警');
    cleanup();

    m.request.mockRejectedValue(new ApiError(403, 'FEATURE_DISABLED'));
    render(<ToastProvider><RiskPage /></ToastProvider>);
    expect(await screen.findByText('风控审计未开启')).toBeInTheDocument();
    expect(screen.getByText(/v10\.risk/)).toBeInTheDocument();
  });
});
