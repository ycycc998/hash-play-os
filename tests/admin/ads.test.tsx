// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { adMessages } from '@admin/lib/ads-i18n';
import { AdsPage } from '@admin/pages/AdsPage';

const m = vi.hoisted(() => ({ request: vi.fn(), role: 'super_admin' as string, flags: [] as string[] }));
vi.mock('@admin/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({ request: m.request, admin: { id: 'a1', username: 'admin', role: m.role } }),
}));
vi.mock('@admin/contexts/AdminFeatureFlagsContext', () => ({
  useAdminFeatureFlags: () => ({ enabled: (key: string) => m.flags.includes(key), loading: false, failed: false, reload: () => {} }),
}));

const writes = () => m.request.mock.calls.filter((call) => call[1]?.method);
const placement = {
  code: 'home_banner', slotType: 'banner', provider: 'none', dailyCap: 0, enabled: false,
  config: {}, updatedAt: '2027-01-02T00:00:00.000Z', updatedBy: 'root',
};
const dialog = () => within(screen.getByRole('dialog'));
const row = async () => within(await screen.findByTestId('ad-row-home_banner'));

beforeEach(() => {
  vi.resetAllMocks();
  m.role = 'super_admin';
  m.flags = ['v10.ads'];
  m.request.mockImplementation(async (path: string) =>
    path.startsWith('/api/admin/ads/stats')
      ? { days: 7, items: [{ code: 'home_banner', impressions: 0, completes: 0, skips: 0, uniqueUsers: 0 }] }
      : { items: [placement] });
});
afterEach(cleanup);

describe('M4-F11 广告位后台页', () => {
  it('开关关闭：仅占位、零请求、无脚本或内嵌框', () => {
    m.flags = [];
    const { container } = render(<AdsPage />);
    expect(screen.getByTestId('ads-placeholder').textContent).toContain('需审批，默认关闭');
    expect(container.querySelector('script, iframe, img, a')).toBeNull();
    expect(m.request).not.toHaveBeenCalled();
  });

  it('接口返回未审批时回到占位页', async () => {
    const { ApiError } = await import('@admin/lib/api');
    m.request.mockRejectedValue(new ApiError(403, 'FEATURE_APPROVAL_REQUIRED', 'x'));
    render(<AdsPage />);
    expect(await screen.findByTestId('ads-placeholder')).toBeTruthy();
  });

  it('列表含更新人，统计空态为 0，可切换范围', async () => {
    render(<AdsPage />);
    expect((await screen.findByTestId('ad-row-home_banner')).textContent).toContain('root');
    expect(screen.getByTestId('ads-total-impressions').textContent).toContain('0');
    fireEvent.change(screen.getByLabelText('统计范围'), { target: { value: '30' } });
    await waitFor(() => expect(m.request).toHaveBeenCalledWith('/api/admin/ads/stats?days=30'));
  });

  it.each(['viewer', 'operator'])('%s 只读', async (role) => {
    m.role = role;
    render(<AdsPage />);
    expect((await row()).queryByRole('button')).toBeNull();
    expect(screen.queryByRole('button', { name: '关停全部广告位' })).toBeNull();
    expect(writes()).toHaveLength(0);
  });

  it('启用须二次确认；取消不发请求', async () => {
    render(<AdsPage />);
    fireEvent.click((await row()).getByRole('button', { name: '启用' }));
    fireEvent.click(dialog().getByRole('button', { name: '取消' }));
    expect(writes()).toHaveLength(0);
    fireEvent.click((await row()).getByRole('button', { name: '启用' }));
    fireEvent.click(dialog().getByRole('button', { name: '确认' }));
    await waitFor(() => expect(writes()).toEqual([['/api/admin/ads/placements/home_banner', { method: 'PATCH', body: { enabled: true } }]]));
  });

  it('一键关停须二次确认', async () => {
    render(<AdsPage />);
    fireEvent.click(await screen.findByRole('button', { name: '关停全部广告位' }));
    expect(writes()).toHaveLength(0);
    fireEvent.click(dialog().getByRole('button', { name: '确认' }));
    await waitFor(() => expect(writes()).toEqual([['/api/admin/ads/kill-switch', { method: 'POST', body: {} }]]));
  });

  it('编辑：拒绝非法值与链接；确认后提交', async () => {
    render(<AdsPage />);
    fireEvent.click((await row()).getByRole('button', { name: '编辑' }));
    const cap = screen.getByLabelText('每人每日展示上限');
    const note = screen.getByLabelText('中文声明（纯文本，不含链接）');
    const save = () => fireEvent.click(screen.getByRole('button', { name: '保存' }));
    for (const value of ['', '-1', '101', '1.5']) {
      fireEvent.change(cap, { target: { value } });
      save();
      expect(screen.queryByRole('dialog')).toBeNull();
    }
    fireEvent.change(cap, { target: { value: '3' } });
    for (const value of [
      'see https://x.example', 't.me/some_channel', 'bet365.com', '//a.example/x.js',
      'javascript:alert(1)', 'data:text/html,hi', '[点此](a.example)', '<b>x</b>',
    ]) {
      fireEvent.change(note, { target: { value } });
      save();
      expect(screen.queryByRole('dialog'), value).toBeNull();
    }
    expect(screen.getByText(adMessages.zh.invalidDisclaimer)).toBeTruthy();
    fireEvent.change(note, { target: { value: '站内推广' } });
    fireEvent.click(screen.getByLabelText('zh'));
    save();
    fireEvent.click(dialog().getByRole('button', { name: '确认' }));
    await waitFor(() => expect(writes()).toEqual([[
      '/api/admin/ads/placements/home_banner',
      { method: 'PATCH', body: { dailyCap: 3, provider: 'none', config: { languages: ['zh'], disclaimer: '站内推广' } } },
    ]]));
  });

  it('中英声明两个输入框：回填已有值、英文同样校验、一起提交', async () => {
    m.request.mockImplementation(async (path: string) =>
      path.startsWith('/api/admin/ads/stats')
        ? { days: 7, items: [] }
        : { items: [{ ...placement, config: { disclaimer: '旧声明', disclaimerEn: 'Old note.' } }] });
    render(<AdsPage />);
    fireEvent.click((await row()).getByRole('button', { name: '编辑' }));
    const note = screen.getByLabelText<HTMLInputElement>(adMessages.zh.disclaimer);
    const noteEn = screen.getByLabelText<HTMLInputElement>(adMessages.zh.disclaimerEn);
    expect([note.value, noteEn.value]).toEqual(['旧声明', 'Old note.']);
    const save = () => fireEvent.click(screen.getByRole('button', { name: '保存' }));
    for (const value of ['see https://x.example', 'bet365.com', '<b>x</b>', 'a'.repeat(201)]) {
      fireEvent.change(noteEn, { target: { value } });
      save();
      expect(screen.queryByRole('dialog'), value).toBeNull();
      expect(screen.getByRole('alert').textContent).toBe(adMessages.zh.invalidDisclaimerEn);
    }
    fireEvent.change(note, { target: { value: ' 站内推广 ' } });
    fireEvent.change(noteEn, { target: { value: ' In-house promotion. ' } });
    save();
    fireEvent.click(dialog().getByRole('button', { name: '确认' }));
    await waitFor(() => expect(writes()).toEqual([[
      '/api/admin/ads/placements/home_banner',
      { method: 'PATCH', body: { dailyCap: 0, provider: 'none', config: { languages: [], disclaimer: '站内推广', disclaimerEn: 'In-house promotion.' } } },
    ]]));
  });

  it('启用被服务端以声明不全拒绝时显示中文原因', async () => {
    const { ApiError } = await import('@admin/lib/api');
    const { ERROR_MESSAGES } = await import('@admin/lib/errors');
    render(<AdsPage />);
    const enable = (await row()).getByRole('button', { name: '启用' });
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (options?.method) throw new ApiError(400, 'AD_DISCLAIMER_REQUIRED', 'x');
      return path.startsWith('/api/admin/ads/stats') ? { days: 7, items: [] } : { items: [placement] };
    });
    fireEvent.click(enable);
    fireEvent.click(dialog().getByRole('button', { name: '确认' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(ERROR_MESSAGES.AD_DISCLAIMER_REQUIRED));
  });

  it('zh/en 逐键对齐且无空文案', () => {
    expect(Object.keys(adMessages.en)).toEqual(Object.keys(adMessages.zh));
    for (const text of [...Object.values(adMessages.zh), ...Object.values(adMessages.en)]) expect(text.trim()).not.toBe('');
  });
});
