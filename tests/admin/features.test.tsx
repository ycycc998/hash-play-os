// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AdminFeatureItem } from '@hash-play/shared-types';
import { FeaturesPage } from '@admin/pages/FeaturesPage';
import { featureMessages } from '@admin/lib/features-i18n';
import { ApiError } from '@admin/lib/api';
import { canManageFeatures } from '@admin/lib/utils';

const m = vi.hoisted(() => ({ request: vi.fn(), role: 'super_admin' as string }));
vi.mock('@admin/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({ request: m.request, admin: { role: m.role } }),
}));

const UPDATED_AT = '2026-12-29T02:00:00.000Z';
const APPROVED_AT = '2026-12-29T03:00:00.000Z';
const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function feature(overrides: Partial<AdminFeatureItem> & { key: string }): AdminFeatureItem {
  return {
    description: '说明',
    enabled: false,
    requiresApproval: false,
    approvedBy: null,
    approvedAt: null,
    updatedAt: UPDATED_AT,
    ...overrides,
  };
}

function baseItems(): AdminFeatureItem[] {
  return [
    feature({ key: 'v04.hash_color', description: '哈希猜色玩法说明' }),
    feature({ key: 'v04.achievements', description: '成就说明' }),
    feature({
      key: 'v04.rewards',
      description: '内部虚拟权益；启用前确认无实物与卡券',
      requiresApproval: true,
    }),
  ];
}

function row(key: string): HTMLElement {
  return screen.getByTestId(`feature-row-${key}`);
}

function writes() {
  return m.request.mock.calls.filter((call) => (call[1]?.method ?? 'GET') !== 'GET');
}

function isRead(call: unknown[]): boolean {
  const options = call[1] as { method?: string } | undefined;
  return !options || options.method === undefined || options.method === 'GET';
}

beforeEach(() => {
  vi.clearAllMocks();
  m.role = 'super_admin';
  m.request.mockImplementation(
    async (path: string, options?: { method?: string; body?: unknown }) => {
      if (!options || options.method === undefined || options.method === 'GET') {
        return { items: baseItems() };
      }
      const key = path.split('/')[4];
      const item = baseItems().find((x) => x.key === key)!;
      if (path.endsWith('/approve')) {
        return { feature: { ...item, approvedBy: ADMIN_ID, approvedAt: APPROVED_AT } };
      }
      const body = options.body as { enabled: boolean };
      return { feature: { ...item, enabled: body.enabled } };
    },
  );
});
afterEach(cleanup);

describe('M4-F01 后台功能开关页', () => {
  it('GET /api/admin/features 列表：真实 key、说明、状态、需批准与批准记录', async () => {
    render(<FeaturesPage />);
    await screen.findByTestId('feature-row-v04.rewards');
    expect(m.request).toHaveBeenCalledWith('/api/admin/features');

    const color = row('v04.hash_color');
    expect(within(color).getByRole('heading', { name: '哈希猜色' })).toBeInTheDocument();
    expect(within(color).getByText('v04.hash_color')).toBeInTheDocument();
    expect(within(color).getByText('哈希猜色玩法说明')).toBeInTheDocument();
    expect(within(color).getByText('已关闭')).toBeInTheDocument();
    expect(within(color).getByText('无需批准')).toBeInTheDocument();

    const rewards = row('v04.rewards');
    expect(within(rewards).getByText('需批准')).toBeInTheDocument();
    // 尚无批准记录时明确显示未批准
    expect(within(rewards).getByText('未批准')).toBeInTheDocument();
    expect(within(rewards).getByText('内部虚拟权益；启用前确认无实物与卡券')).toBeInTheDocument();
    // 未批准的 rewards 不能直接启用，只能先批准
    expect(within(rewards).queryByRole('button', { name: '启用' })).not.toBeInTheDocument();
    expect(within(rewards).getByRole('button', { name: '批准' })).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it.each(['operator', 'viewer'])('%s 只读：无写/批准控件，也不发写请求', async (role) => {
    m.role = role;
    render(<FeaturesPage />);
    await screen.findByTestId('feature-row-v04.rewards');
    for (const key of ['v04.hash_color', 'v04.achievements', 'v04.rewards']) {
      expect(within(row(key)).queryByRole('button')).not.toBeInTheDocument();
    }
    expect(screen.getByTestId('features-readonly-notice')).toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    expect(canManageFeatures(role as 'operator' | 'viewer')).toBe(false);
    expect(canManageFeatures('super_admin')).toBe(true);
  });

  it('super_admin 启用前二次确认：取消不请求，确认后按服务端响应更新行', async () => {
    render(<FeaturesPage />);
    await screen.findByTestId('feature-row-v04.achievements');
    fireEvent.click(within(row('v04.achievements')).getByRole('button', { name: '启用' }));

    const dialog = await screen.findByRole('dialog');
    // 二次确认包含功能名称与即将生效状态
    expect(dialog).toHaveTextContent('确认启用功能开关？');
    expect(dialog).toHaveTextContent('成就');
    expect(dialog).toHaveTextContent('v04.achievements');
    expect(dialog).toHaveTextContent('生效状态：启用');
    expect(writes()).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(writes()).toHaveLength(0);
    expect(within(row('v04.achievements')).getByText('已关闭')).toBeInTheDocument();

    fireEvent.click(within(row('v04.achievements')).getByRole('button', { name: '启用' }));
    const again = await screen.findByRole('dialog');
    fireEvent.click(within(again).getByRole('button', { name: '确认启用' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/features/v04.achievements', {
        method: 'PATCH',
        body: { enabled: true },
      }),
    );
    expect(await within(row('v04.achievements')).findByText('已启用')).toBeInTheDocument();
    expect(
      within(row('v04.achievements')).getByRole('button', { name: '停用' }),
    ).toBeInTheDocument();
  });

  it('需批准的 rewards 只能先批准：批准不自动开启，之后仍需确认再 PATCH 启用', async () => {
    render(<FeaturesPage />);
    await screen.findByTestId('feature-row-v04.rewards');
    fireEvent.click(within(row('v04.rewards')).getByRole('button', { name: '批准' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('确认记录批准？');
    expect(dialog).toHaveTextContent('平台内部虚拟权益');
    expect(dialog).toHaveTextContent('批准后开关仍保持关闭，需要再次确认并启用');
    expect(dialog).toHaveTextContent('不代表已完成法律或平台政策审核');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认批准' }));

    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/features/v04.rewards/approve', {
        method: 'POST',
        body: {},
      }),
    );
    // 批准后仍为关闭，且不再需要批准
    await waitFor(() => expect(within(row('v04.rewards')).getByText('已批准')).toBeInTheDocument());
    expect(within(row('v04.rewards')).getByText('已关闭')).toBeInTheDocument();
    expect(within(row('v04.rewards')).queryByText('已启用')).not.toBeInTheDocument();
    expect(within(row('v04.rewards')).getByText(ADMIN_ID)).toBeInTheDocument();
    expect(within(row('v04.rewards')).queryByRole('button', { name: '批准' })).not.toBeInTheDocument();

    fireEvent.click(within(row('v04.rewards')).getByRole('button', { name: '启用' }));
    const confirm = await screen.findByRole('dialog');
    expect(confirm).toHaveTextContent('平台内部非现金虚拟权益');
    fireEvent.click(within(confirm).getByRole('button', { name: '确认启用' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/features/v04.rewards', {
        method: 'PATCH',
        body: { enabled: true },
      }),
    );
    expect(await within(row('v04.rewards')).findByText('已启用')).toBeInTheDocument();
    expect(writes()).toHaveLength(2);
  });

  it('停用直接 PATCH，无需二次确认', async () => {
    m.request.mockImplementation(
      async (_path: string, options?: { method?: string }) => {
        if (!options || options.method === undefined || options.method === 'GET') {
          return {
            items: [feature({ key: 'v04.hash_flip', description: '哈希翻牌', enabled: true })],
          };
        }
        return { feature: feature({ key: 'v04.hash_flip', description: '哈希翻牌', enabled: false }) };
      },
    );
    render(<FeaturesPage />);
    await screen.findByTestId('feature-row-v04.hash_flip');
    expect(within(row('v04.hash_flip')).getByText('已启用')).toBeInTheDocument();
    fireEvent.click(within(row('v04.hash_flip')).getByRole('button', { name: '停用' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/features/v04.hash_flip', {
        method: 'PATCH',
        body: { enabled: false },
      }),
    );
    expect(await within(row('v04.hash_flip')).findByText('已关闭')).toBeInTheDocument();
  });

  it.each([
    ['FEATURE_APPROVAL_REQUIRED', 403, '该功能需先批准才能开启'],
    ['ADMIN_FORBIDDEN', 403, '权限不足：当前角色无法执行此操作'],
    ['FEATURE_FLAG_NOT_FOUND', 404, '功能开关不存在'],
  ])('写入失败 %s：显示错误、不乐观更新并重取列表', async (code, status, message) => {
    let writeAttempts = 0;
    m.request.mockImplementation(
      async (_path: string, options?: { method?: string }) => {
        if (!options || options.method === undefined || options.method === 'GET') {
          return { items: baseItems() };
        }
        writeAttempts += 1;
        throw new ApiError(status, code);
      },
    );
    render(<FeaturesPage />);
    await screen.findByTestId('feature-row-v04.achievements');
    fireEvent.click(within(row('v04.achievements')).getByRole('button', { name: '启用' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认启用' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(within(row('v04.achievements')).getByText('已关闭')).toBeInTheDocument();
    expect(writeAttempts).toBe(1);
    // 失败后重取列表（GET 至少 2 次）
    await waitFor(() =>
      expect(m.request.mock.calls.filter(isRead).length).toBeGreaterThanOrEqual(2),
    );
  });

  it('列表读取失败显示明确错误与重试，不回退成默认开启或静态数据', async () => {
    let attempts = 0;
    m.request.mockImplementation(async () => {
      if (++attempts === 1) throw new ApiError(0, 'NETWORK_ERROR');
      return { items: baseItems() };
    });
    render(<FeaturesPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('功能开关列表读取失败');
    expect(screen.getByRole('alert')).toHaveTextContent('网络连接失败');
    expect(screen.queryByTestId('feature-row-v04.rewards')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByTestId('feature-row-v04.rewards')).toBeInTheDocument();
    expect(within(row('v04.rewards')).getByText('已关闭')).toBeInTheDocument();
  });

  it('中英 key 对齐、可切换英文且无禁词', async () => {
    expect(Object.keys(featureMessages.en)).toEqual(Object.keys(featureMessages.zh));
    const json = JSON.stringify(featureMessages);
    expect(json).not.toMatch(/赔率|奖金|下注|投注|充值|提现/);

    render(<FeaturesPage />);
    await screen.findByTestId('feature-row-v04.rewards');
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'en' } });
    expect(screen.getByRole('heading', { name: 'Feature switches' })).toBeInTheDocument();
    expect(within(row('v04.rewards')).getByText('Approval required')).toBeInTheDocument();
    expect(within(row('v04.rewards')).getByText('Not approved')).toBeInTheDocument();
    expect(within(row('v04.rewards')).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });
});
