// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ThirdPartyApp } from '@hash-play/shared-types';
import { ORIGIN_CHANGE_WARNING, ThirdPartyAppsPage } from '@admin/pages/ThirdPartyAppsPage';
import { ApiError } from '@admin/lib/api';

const m = vi.hoisted(() => ({ request: vi.fn(), role: 'super_admin' as string, flags: [] as string[] }));
vi.mock('@admin/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({ request: m.request, admin: { id: 'a1', username: 'admin', role: m.role } }),
}));
vi.mock('@admin/contexts/AdminFeatureFlagsContext', () => ({
  useAdminFeatureFlags: () => ({ enabled: (key: string) => m.flags.includes(key), loading: false, failed: false, reload: () => {} }),
}));

const SECRET = 'f'.repeat(64);
const app = (over: Partial<ThirdPartyApp> = {}): ThirdPartyApp => ({
  code: 'partner_one', name: 'Partner', nameKey: 'thirdParty.partner_one.name', originUrl: 'https://partner.example.com',
  iconKey: 'third_party', sortOrder: 100, enabled: false, dailyHpCap: 0, allowedScopes: ['session_completed'],
  approvedBy: null, approvedAt: null, createdBy: 'a1', createdAt: '2027-01-02T00:00:00Z', updatedAt: '2027-01-02T00:00:00Z', ...over,
});
const approved = { approvedBy: 'a1', approvedAt: '2027-01-02T00:00:00Z' };

let list: ThirdPartyApp[];
const writes = () => m.request.mock.calls.filter((call) => (call[1]?.method ?? 'GET') !== 'GET');
const row = (code = 'partner_one') => screen.findByTestId(`third-party-row-${code}`);
const click = (name: string, scope: HTMLElement = document.body) => fireEvent.click(within(scope).getByRole('button', { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const secretShown = () => screen.queryByTestId('third-party-secret');

beforeEach(() => {
  vi.resetAllMocks();
  m.role = 'super_admin';
  m.flags = ['v10.third_party'];
  list = [app()];
  m.request.mockImplementation(async (path: string, options?: { method?: string; body?: Record<string, unknown> }) => {
    const method = options?.method ?? 'GET';
    if (method === 'GET') return { items: list };
    if (path === '/api/admin/third-party-apps') return { app: app({ code: 'new_app', name: 'New App' }), secret: SECRET };
    if (path.endsWith('/approve')) return { app: app(approved) };
    if (path.endsWith('/rotate-secret')) return { app: list[0], secret: SECRET };
    const body = options!.body!;
    return { app: { ...list[0], ...body }, ...(body.originUrl ? { secret: SECRET } : {}) };
  });
});
afterEach(cleanup);

describe('M4-F11 后台第三方接入页', () => {
  it('开关关闭：仅占位、零请求', () => {
    m.flags = [];
    render(<ThirdPartyAppsPage />);
    expect(screen.getByTestId('third-party-placeholder').textContent).toContain('需审批，默认关闭');
    expect(m.request).not.toHaveBeenCalled();
    expect(document.querySelector('script, iframe')).toBeNull();
  });

  it('服务端判定未批准：回到占位', async () => {
    m.request.mockRejectedValue(new ApiError(403, 'FEATURE_APPROVAL_REQUIRED'));
    render(<ThirdPartyAppsPage />);
    expect(await screen.findByTestId('third-party-placeholder')).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  it.each(['viewer', 'operator'])('%s 只读：有列表、无写按钮、零写请求', async (role) => {
    m.role = role;
    render(<ThirdPartyAppsPage />);
    expect((await row()).textContent).toContain('https://partner.example.com');
    expect(within(await row()).queryByRole('button')).toBeNull();
    expect(screen.queryByRole('button', { name: '新建应用' })).toBeNull();
    expect(screen.getByTestId('third-party-readonly')).toBeTruthy();
    expect(writes()).toHaveLength(0);
  });

  it('创建：二次确认后 POST，密钥只展示一次', async () => {
    render(<ThirdPartyAppsPage />);
    await row();
    click('新建应用');
    type('应用编码', 'new_app');
    type('应用名称', 'New App');
    type('应用域名', 'https://new.example.com/');
    click('创建');
    expect(writes()).toHaveLength(0);
    click('确认创建');
    expect((await screen.findByTestId('third-party-secret')).textContent).toBe(SECRET);
    expect(writes()).toEqual([['/api/admin/third-party-apps', { method: 'POST', body: { code: 'new_app', name: 'New App', originUrl: 'https://new.example.com', dailyHpCap: 0 } }]]);
    click('我已保存，关闭');
    await waitFor(() => expect(secretShown()).toBeNull());
    expect(document.body.textContent).not.toContain(SECRET);
    expect(JSON.stringify({ ...localStorage })).not.toContain(SECRET);
  });

  it('非法域名在前端拦截；重复编码映射文案', async () => {
    m.request.mockImplementation(async (_path: string, options?: { method?: string }) => {
      if (options?.method) throw new ApiError(409, 'BAD_REQUEST');
      return { items: list };
    });
    render(<ThirdPartyAppsPage />);
    await row();
    click('新建应用');
    type('应用编码', 'partner_one');
    type('应用名称', 'Dup');
    type('应用域名', 'http://localhost');
    click('创建');
    expect(screen.getByRole('alert').textContent).toContain('https://');
    type('应用域名', 'https://partner.example.com');
    click('创建');
    click('确认创建');
    expect((await screen.findByText('应用编码已存在')).getAttribute('role')).toBe('alert');
    expect(secretShown()).toBeNull();
  });

  it('审批、启用、停用、轮换都经二次确认', async () => {
    render(<ThirdPartyAppsPage />);
    expect((within(await row()).getByRole('button', { name: '启用' }) as HTMLButtonElement).disabled).toBe(true);
    click('审批', await row());
    expect(writes()).toHaveLength(0);
    click('确认审批');
    await waitFor(async () => expect((await row()).textContent).toContain('已审批'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    click('启用', await row());
    click('确认启用');
    await waitFor(() => expect(writes()).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes()[1]).toEqual(['/api/admin/third-party-apps/partner_one', { method: 'PATCH', body: { enabled: true } }]);
  });

  it('停用与轮换密钥', async () => {
    list = [app({ ...approved, enabled: true })];
    render(<ThirdPartyAppsPage />);
    click('轮换密钥', await row());
    expect(writes()).toHaveLength(0);
    click('确认轮换');
    expect(await screen.findByTestId('third-party-secret')).toBeTruthy();
    click('我已保存，关闭');
    await waitFor(() => expect(secretShown()).toBeNull());
    click('停用', await row());
    click('确认停用');
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]![1].body).toEqual({ enabled: false });
  });

  it('改域名：确认文案出现，取消不发请求；确认后展示新密钥', async () => {
    list = [app({ ...approved, enabled: true })];
    render(<ThirdPartyAppsPage />);
    click('编辑', await row());
    type('应用域名', 'https://next.example.com');
    click('保存');
    expect(screen.getByRole('dialog').textContent).toContain(ORIGIN_CHANGE_WARNING);
    expect(ORIGIN_CHANGE_WARNING).toBe('修改域名会清除审批、停用应用并更换密钥，旧密钥立即失效');
    click('取消', screen.getByRole('dialog'));
    expect(writes()).toHaveLength(0);
    click('保存');
    click('确认修改');
    expect(await screen.findByTestId('third-party-secret')).toBeTruthy();
    expect(writes()).toEqual([['/api/admin/third-party-apps/partner_one', { method: 'PATCH', body: { originUrl: 'https://next.example.com' } }]]);
  });

  it('只改名称：不带 originUrl、不提示改域名、无密钥弹窗', async () => {
    render(<ThirdPartyAppsPage />);
    click('编辑', await row());
    type('应用名称', 'Renamed');
    click('保存');
    expect(screen.getByRole('dialog').textContent).not.toContain(ORIGIN_CHANGE_WARNING);
    click('确认保存');
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]![1].body).toEqual({ name: 'Renamed' });
    expect(secretShown()).toBeNull();
  });

  it('页面与大厅第三方源码无禁词、无外部脚本', () => {
    for (const file of [
      'apps/admin/src/pages/ThirdPartyAppsPage.tsx',
      'apps/web/src/components/ThirdPartyFrame.tsx',
      'apps/web/src/components/ThirdPartyGameCard.tsx',
      'apps/web/src/lib/thirdParty.ts',
    ]) {
      const source = readFileSync(file, 'utf8');
      expect(source).not.toMatch(/提现|兑换现金|充值|下注|押注|赔率|奖金|返现|返佣|投注/);
      expect(source).not.toMatch(/<script|createElement\(['"]script/);
    }
  });
});
