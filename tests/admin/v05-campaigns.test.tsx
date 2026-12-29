// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  AdminCampaignItem,
  AdminCosmeticItem,
  MessageTemplateItem,
  NotificationDispatchItem,
} from '@hash-play/shared-types';
import { CampaignsPage } from '@admin/pages/CampaignsPage';
import {
  MessagesPage,
  buildAudiencePreviewPath,
  describeAudienceFilter,
  mergeAudienceFilters,
} from '@admin/pages/MessagesPage';
import { ToastProvider } from '@admin/components/ui/toast';
import { ApiError } from '@admin/lib/api';
import { phnomPenhInputFromIso } from '@admin/lib/v05';

const m = vi.hoisted(() => ({ request: vi.fn(), role: 'operator' as string, flags: [] as string[] }));
vi.mock('@admin/contexts/AdminAuthContext', () => ({
  useAdminAuth: () => ({ request: m.request, admin: { role: m.role } }),
}));
vi.mock('@admin/contexts/AdminFeatureFlagsContext', () => ({
  useAdminFeatureFlags: () => ({
    enabled: (key: string) => m.flags.includes(key),
    loading: false,
    failed: false,
    reload: () => {},
  }),
}));

function writes() {
  return m.request.mock.calls.filter((call) => {
    const method = call[1]?.method ?? 'GET';
    return method !== 'GET';
  });
}

function makeCosmetic(overrides: Partial<AdminCosmeticItem> = {}): AdminCosmeticItem {
  return {
    code: 'frame_gold',
    type: 'frame',
    name: '黄金头像框',
    nameKey: 'cosmetics.frame_gold.name',
    assetKey: 'frame_gold',
    enabled: true,
    sortOrder: 10,
    ownedCount: 0,
    ...overrides,
  };
}

function makeCampaign(overrides: Partial<AdminCampaignItem> = {}): AdminCampaignItem {
  return {
    code: 'weekly_signin',
    name: '每周签到',
    nameKey: null,
    descriptionKey: null,
    startsAt: '2026-12-20T00:00:00.000Z',
    endsAt: '2027-01-05T00:00:00.000Z',
    rewardHp: 5,
    rewardXp: 10,
    rewardCosmeticCode: 'frame_gold',
    status: 'active',
    joined: false,
    joinedAt: null,
    claimedAt: null,
    enabled: false,
    participantCount: 3,
    claimedCount: 2,
    createdAt: '2026-12-19T00:00:00.000Z',
    ...overrides,
  };
}

function makeTemplate(overrides: Partial<MessageTemplateItem> = {}): MessageTemplateItem {
  return {
    code: 'campaign_launch',
    titleKey: 'notifications.campaignLaunchTitle',
    body: '新活动上线啦',
    audienceFilter: { levelMin: 2 },
    createdAt: '2026-12-29T01:00:00.000Z',
    ...overrides,
  };
}

afterEach(cleanup);

describe('M4-F06 后台活动配置页', () => {
  let campaigns: AdminCampaignItem[];

  beforeEach(() => {
    vi.resetAllMocks();
    m.role = 'operator';
    m.flags = ['v05.campaigns'];
    campaigns = [makeCampaign()];
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/admin/campaigns' && (!options || !options.method || options.method === 'GET')) {
        return { items: campaigns.map((item) => ({ ...item })) };
      }
      if (path === '/api/admin/cosmetics' && (!options || !options.method || options.method === 'GET')) {
        return {
          items: [
            makeCosmetic(),
            makeCosmetic({ code: 'badge_veteran', type: 'badge', name: '资深挑战者徽章', assetKey: 'badge_veteran' }),
          ],
        };
      }
      if (path === '/api/admin/campaigns' && options?.method === 'POST') {
        const body = options.body as Record<string, unknown>;
        if (body.name === '冲突') throw new ApiError(400, 'VALIDATION_ERROR');
        const created: AdminCampaignItem = makeCampaign({
          code: String(body.code),
          name: String(body.name),
          startsAt: String(body.startsAt),
          endsAt: String(body.endsAt),
          rewardHp: Number(body.rewardHp),
          rewardXp: Number(body.rewardXp),
          rewardCosmeticCode: (body.rewardCosmeticCode as string | null) ?? null,
          enabled: Boolean(body.enabled),
          participantCount: 0,
          claimedCount: 0,
        });
        campaigns = [created, ...campaigns];
        return { campaign: created };
      }
      if (path.startsWith('/api/admin/campaigns/') && options?.method === 'PATCH') {
        const code = decodeURIComponent(path.split('/')[4]!);
        const patch = options.body as Partial<AdminCampaignItem>;
        const existing = campaigns.find((item) => item.code === code)!;
        const updated = { ...existing, ...patch };
        campaigns = campaigns.map((item) => (item.code === code ? updated : item));
        return { campaign: updated };
      }
      throw new Error(`Unexpected request ${path}`);
    });
  });

  it('flag 关闭：显示未开启且不发请求', async () => {
    m.flags = [];
    render(<ToastProvider><CampaignsPage /></ToastProvider>);
    expect(await screen.findByText('活动管理未开启')).toBeInTheDocument();
    expect(m.request).not.toHaveBeenCalled();
  });

  it('operator：列表展示活动状态、启停、真实参与/领取计数与固定奖励', async () => {
    render(<ToastProvider><CampaignsPage /></ToastProvider>);
    await screen.findByTestId('admin-campaign-weekly_signin');
    const card = screen.getByTestId('admin-campaign-weekly_signin');
    expect(card).toHaveTextContent('每周签到');
    expect(within(card).getByTestId('admin-campaign-status-weekly_signin')).toHaveTextContent('进行中');
    expect(within(card).getByTestId('admin-campaign-enabled-weekly_signin')).toHaveTextContent('已停用');
    expect(card).toHaveTextContent('3 / 2');
    expect(card).toHaveTextContent('+5 HP');
    expect(card).toHaveTextContent('+10 XP');
    expect(card).toHaveTextContent('黄金头像框');
    expect(m.request).toHaveBeenCalledWith('/api/admin/cosmetics');
  });

  it('新建活动：二次确认后 POST 固定字段，时间按 UTC+7 转 UTC，装饰来自白名单下拉', async () => {
    render(<ToastProvider><CampaignsPage /></ToastProvider>);
    await screen.findByTestId('admin-campaign-weekly_signin');
    await waitFor(() =>
      expect(screen.getByTestId('campaign-cosmetic-select')).toHaveTextContent('黄金头像框'),
    );
    fireEvent.change(screen.getByTestId('campaign-code-input'), { target: { value: 'new_campaign' } });
    fireEvent.change(screen.getByTestId('campaign-name-input'), { target: { value: '新活动' } });
    fireEvent.change(screen.getByTestId('campaign-start-input'), { target: { value: '2026-12-29T10:00' } });
    fireEvent.change(screen.getByTestId('campaign-end-input'), { target: { value: '2027-01-05T10:00' } });
    fireEvent.change(screen.getByTestId('campaign-hp-input'), { target: { value: '5' } });
    fireEvent.change(screen.getByTestId('campaign-xp-input'), { target: { value: '10' } });
    fireEvent.change(screen.getByTestId('campaign-cosmetic-select'), { target: { value: 'frame_gold' } });
    fireEvent.click(screen.getByTestId('campaign-enabled-checkbox'));
    fireEvent.click(screen.getByTestId('campaign-submit'));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('确认创建该活动？');
    expect(dialog).toHaveTextContent('新活动');
    expect(writes()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(writes()).toHaveLength(0);

    fireEvent.click(screen.getByTestId('campaign-submit'));
    const again = await screen.findByRole('dialog');
    fireEvent.click(within(again).getByRole('button', { name: '确认创建' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/campaigns', {
        method: 'POST',
        body: {
          name: '新活动',
          nameKey: null,
          descriptionKey: null,
          startsAt: '2026-12-29T03:00:00.000Z',
          endsAt: '2027-01-05T03:00:00.000Z',
          rewardHp: 5,
          rewardXp: 10,
          rewardCosmeticCode: 'frame_gold',
          code: 'new_campaign',
          enabled: true,
        },
      }),
    );
    expect(await screen.findByTestId('admin-campaign-new_campaign')).toBeInTheDocument();
    expect(screen.getByTestId('campaign-code-input')).toHaveValue('');
  });

  it('表单校验：时间窗倒置 / 非法奖励 / 非法 code 不发请求；接口 400 在确认框内提示', async () => {
    render(<ToastProvider><CampaignsPage /></ToastProvider>);
    await screen.findByTestId('admin-campaign-weekly_signin');
    const before = writes().length;

    fireEvent.change(screen.getByTestId('campaign-code-input'), { target: { value: 'Bad-Code' } });
    fireEvent.change(screen.getByTestId('campaign-name-input'), { target: { value: '验证券' } });
    fireEvent.change(screen.getByTestId('campaign-start-input'), { target: { value: '2026-12-29T10:00' } });
    fireEvent.change(screen.getByTestId('campaign-end-input'), { target: { value: '2026-12-30T10:00' } });
    fireEvent.click(screen.getByTestId('campaign-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('code 需为 1–64 位小写字母、数字或下划线');

    fireEvent.change(screen.getByTestId('campaign-code-input'), { target: { value: 'valid_code' } });
    fireEvent.change(screen.getByTestId('campaign-end-input'), { target: { value: '2026-12-28T10:00' } });
    fireEvent.click(screen.getByTestId('campaign-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('结束时间必须晚于开始时间');

    fireEvent.change(screen.getByTestId('campaign-end-input'), { target: { value: '2026-12-30T10:00' } });
    fireEvent.change(screen.getByTestId('campaign-hp-input'), { target: { value: '-1' } });
    fireEvent.click(screen.getByTestId('campaign-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('HP / XP 奖励需为 0–1000000 的非负整数');
    expect(writes().length).toBe(before);

    fireEvent.change(screen.getByTestId('campaign-hp-input'), { target: { value: '0' } });
    fireEvent.change(screen.getByTestId('campaign-name-input'), { target: { value: '冲突' } });
    fireEvent.click(screen.getByTestId('campaign-submit'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认创建' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('提交的内容不符合要求');
    expect(writes()).toHaveLength(before + 1);
  });

  it('启停需二次确认（取消零写），编辑沿用 UTC+7 并 PATCH 不含 code/enabled', async () => {
    render(<ToastProvider><CampaignsPage /></ToastProvider>);
    await screen.findByTestId('admin-campaign-weekly_signin');
    await waitFor(() =>
      expect(screen.getByTestId('campaign-cosmetic-select')).toHaveTextContent('黄金头像框'),
    );

    fireEvent.click(screen.getByTestId('admin-campaign-toggle-weekly_signin'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('确认启用该活动？');
    expect(writes()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(writes()).toHaveLength(0);

    fireEvent.click(screen.getByTestId('admin-campaign-toggle-weekly_signin'));
    const confirm = await screen.findByRole('dialog');
    fireEvent.click(within(confirm).getByRole('button', { name: '确认启用' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/campaigns/weekly_signin', {
        method: 'PATCH',
        body: { enabled: true },
      }),
    );
    expect(await screen.findByTestId('admin-campaign-enabled-weekly_signin')).toHaveTextContent('已启用');

    fireEvent.click(screen.getByTestId('admin-campaign-edit-weekly_signin'));
    expect(screen.getByTestId('campaign-code-input')).toBeDisabled();
    expect(screen.getByTestId('campaign-code-input')).toHaveValue('weekly_signin');
    expect(screen.getByTestId('campaign-start-input')).toHaveValue(phnomPenhInputFromIso('2026-12-20T00:00:00.000Z'));
    fireEvent.change(screen.getByTestId('campaign-hp-input'), { target: { value: '8' } });
    fireEvent.click(screen.getByTestId('campaign-submit'));
    const editDialog = await screen.findByRole('dialog');
    expect(editDialog).toHaveTextContent('确认保存活动修改？');
    fireEvent.click(within(editDialog).getByRole('button', { name: '确认保存' }));
    await waitFor(() => {
      const patchCall = m.request.mock.calls.find(
        (call) => call[0] === '/api/admin/campaigns/weekly_signin' && call[1]?.method === 'PATCH' && 'name' in (call[1].body as object),
      );
      expect(patchCall).toBeTruthy();
      const body = patchCall![1].body as Record<string, unknown>;
      expect(body.rewardHp).toBe(8);
      expect(body.startsAt).toBe('2026-12-20T00:00:00.000Z');
      expect(body.endsAt).toBe('2027-01-05T00:00:00.000Z');
      expect(body.rewardCosmeticCode).toBe('frame_gold');
      expect('code' in body).toBe(false);
      expect('enabled' in body).toBe(false);
    });
  });

  it('viewer 只读：无创建/编辑/启停控件，仅 GET 活动列表', async () => {
    m.role = 'viewer';
    render(<ToastProvider><CampaignsPage /></ToastProvider>);
    await screen.findByTestId('admin-campaign-weekly_signin');
    expect(screen.getByTestId('campaigns-readonly-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('campaign-code-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('admin-campaign-edit-weekly_signin')).not.toBeInTheDocument();
    expect(screen.queryByTestId('admin-campaign-toggle-weekly_signin')).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/admin/campaigns']);
  });
});

describe('M4-F06 后台消息模板与派发页', () => {
  let templates: MessageTemplateItem[];
  let audiences: Record<string, number>;
  let dispatchFailures: Array<Error | null>;
  let lastDispatchBodies: Array<Record<string, unknown>>;
  let usersRequireCrm: boolean;

  beforeEach(() => {
    vi.resetAllMocks();
    m.role = 'operator';
    m.flags = ['v05.campaigns'];
    templates = [makeTemplate()];
    audiences = {};
    dispatchFailures = [];
    lastDispatchBodies = [];
    usersRequireCrm = false;
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/admin/notifications/templates' && (!options || !options.method || options.method === 'GET')) {
        return { items: templates.map((item) => ({ ...item })) };
      }
      if (path === '/api/admin/notifications/templates' && options?.method === 'POST') {
        const body = options.body as {
          code: string;
          titleKey: string;
          body: string;
          audienceFilter?: { levelMin?: number; levelMax?: number };
        };
        if (body.code === 'dup') throw new ApiError(409, 'TEMPLATE_ALREADY_EXISTS');
        const created: MessageTemplateItem = {
          code: body.code,
          titleKey: body.titleKey,
          body: body.body,
          audienceFilter: body.audienceFilter ?? {},
          createdAt: '2026-12-29T06:00:00.000Z',
        };
        templates = [created, ...templates];
        return { template: created };
      }
      if (path.startsWith('/api/admin/users?')) {
        const params = new URL(path, 'http://localhost').searchParams;
        if (usersRequireCrm && (params.has('minLevel') || params.has('maxLevel'))) {
          throw new ApiError(403, 'FEATURE_DISABLED');
        }
        const key = `${params.get('minLevel') ?? ''}-${params.get('maxLevel') ?? ''}`;
        const total = audiences[key] ?? 1234;
        return { items: [], page: 1, pageSize: 1, total };
      }
      if (path === '/api/admin/notifications/dispatch' && options?.method === 'POST') {
        const body = options.body as Record<string, unknown>;
        lastDispatchBodies.push(body);
        const failure = dispatchFailures.shift();
        if (failure) throw failure;
        const dispatch: NotificationDispatchItem = {
          id: 'dispatch-1',
          templateCode: String(body.templateCode),
          adminId: 'admin-1',
          idempotencyKey: String(body.idempotencyKey),
          total: 1234,
          enqueuedCount: 1000,
          skippedCount: 234,
          createdAt: '2026-12-29T06:10:00.000Z',
        };
        return { dispatch };
      }
      throw new Error(`Unexpected request ${path}`);
    });
  });

  it('flag 关闭：显示未开启且不发请求', async () => {
    m.flags = [];
    render(<ToastProvider><MessagesPage /></ToastProvider>);
    expect(await screen.findByText('消息派发未开启')).toBeInTheDocument();
    expect(m.request).not.toHaveBeenCalled();
  });

  it('operator：模板列表、创建模板（含等级筛选校验）与重复 409 提示', async () => {
    render(<ToastProvider><MessagesPage /></ToastProvider>);
    await screen.findByTestId('template-row-campaign_launch');
    const row = screen.getByTestId('template-row-campaign_launch');
    expect(row).toHaveTextContent('campaign_launch');
    expect(row).toHaveTextContent('新活动上线啦');
    expect(row).toHaveTextContent('等级 ≥ 2');

    fireEvent.change(screen.getByTestId('template-code-input'), { target: { value: 'new_template' } });
    fireEvent.change(screen.getByTestId('template-title-key-input'), { target: { value: 'notifications.newTitle' } });
    fireEvent.change(screen.getByTestId('template-body-input'), { target: { value: '  模板正文  ' } });
    fireEvent.change(screen.getByLabelText('受众最低等级（可选）'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('受众最高等级（可选）'), { target: { value: '5' } });
    fireEvent.click(screen.getByTestId('template-submit'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/notifications/templates', {
        method: 'POST',
        body: {
          code: 'new_template',
          titleKey: 'notifications.newTitle',
          body: '模板正文',
          audienceFilter: { levelMin: 2, levelMax: 5 },
        },
      }),
    );
    expect(await screen.findByTestId('template-row-new_template')).toHaveTextContent('等级 2–5');

    fireEvent.change(screen.getByTestId('template-code-input'), { target: { value: 'dup' } });
    fireEvent.change(screen.getByTestId('template-title-key-input'), { target: { value: 'k' } });
    fireEvent.change(screen.getByTestId('template-body-input'), { target: { value: 'b' } });
    fireEvent.click(screen.getByTestId('template-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('该模板编码已存在');

    const writesBefore = writes().length;
    fireEvent.change(screen.getByTestId('template-code-input'), { target: { value: 'bad_filter' } });
    fireEvent.change(screen.getByTestId('template-title-key-input'), { target: { value: 'k' } });
    fireEvent.change(screen.getByTestId('template-body-input'), { target: { value: 'b' } });
    fireEvent.change(screen.getByLabelText('受众最低等级（可选）'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('受众最高等级（可选）'), { target: { value: '2' } });
    fireEvent.click(screen.getByTestId('template-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('最低等级不能高于最高等级');
    expect(writes().length).toBe(writesBefore);
  });

  it('派发前预览受众人数并二次确认；使用同一 idempotencyKey，成功后轮换 key 并展示真实计数', async () => {
    render(<ToastProvider><MessagesPage /></ToastProvider>);
    await screen.findByTestId('template-row-campaign_launch');
    await waitFor(() =>
      expect(screen.getByTestId('dispatch-template-select')).toHaveValue('campaign_launch'),
    );
    fireEvent.click(screen.getByTestId('dispatch-preview-button'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/users?page=1&pageSize=1&status=active&minLevel=2'),
    );
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('确认派发站内消息？');
    expect(within(dialog).getByTestId('preview-audience-count')).toHaveTextContent('1234');
    const keyShown = within(dialog).getByTestId('preview-idempotency-key').textContent ?? '';
    expect(keyShown.length).toBeGreaterThan(8);
    expect(dialog).toHaveTextContent('notify_opt_in');
    expect(writes()).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: '确认派发' }));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/notifications/dispatch', {
        method: 'POST',
        body: { templateCode: 'campaign_launch', idempotencyKey: keyShown },
      }),
    );
    expect(await screen.findByTestId('dispatch-result')).toBeInTheDocument();
    expect(screen.getByTestId('dispatch-total')).toHaveTextContent('1234');
    expect(screen.getByTestId('dispatch-enqueued')).toHaveTextContent('1000');
    expect(screen.getByTestId('dispatch-skipped')).toHaveTextContent('234');
    expect((screen.getByTestId('dispatch-idempotency-input') as HTMLInputElement).value).not.toBe(keyShown);
  });

  it('受众筛选合并：目标等级写入 targetFilter；矛盾筛选提示且不发请求；预览 403 有明确说明', async () => {
    render(<ToastProvider><MessagesPage /></ToastProvider>);
    await screen.findByTestId('template-row-campaign_launch');
    await waitFor(() =>
      expect(screen.getByTestId('dispatch-template-select')).toHaveValue('campaign_launch'),
    );
    fireEvent.change(screen.getByLabelText('目标最低等级（可选，与模板筛选合并）'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('目标最高等级（可选，与模板筛选合并）'), { target: { value: '4' } });
    fireEvent.click(screen.getByTestId('dispatch-preview-button'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith('/api/admin/users?page=1&pageSize=1&status=active&minLevel=3&maxLevel=4'),
    );
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认派发' }));
    await waitFor(() =>
      expect(lastDispatchBodies[0]).toEqual({
        templateCode: 'campaign_launch',
        idempotencyKey: expect.any(String),
        targetFilter: { levelMin: 3, levelMax: 4 },
      }),
    );

    cleanup();
    render(<ToastProvider><MessagesPage /></ToastProvider>);
    await screen.findByTestId('template-row-campaign_launch');
    await waitFor(() =>
      expect(screen.getByTestId('dispatch-template-select')).toHaveValue('campaign_launch'),
    );
    const before = m.request.mock.calls.length;
    fireEvent.change(screen.getByLabelText('目标最高等级（可选，与模板筛选合并）'), { target: { value: '1' } });
    fireEvent.click(screen.getByTestId('dispatch-preview-button'));
    expect(await screen.findByRole('alert')).toHaveTextContent('筛选条件冲突：合并后的最低等级高于最高等级');
    expect(m.request.mock.calls.length).toBe(before);
  });

  it('预览受众人数受 v05.crm 门禁（403 FEATURE_DISABLED）时给出明确说明且不派发', async () => {
    usersRequireCrm = true;
    render(<ToastProvider><MessagesPage /></ToastProvider>);
    await screen.findByTestId('template-row-campaign_launch');
    await waitFor(() =>
      expect(screen.getByTestId('dispatch-template-select')).toHaveValue('campaign_launch'),
    );
    fireEvent.click(screen.getByTestId('dispatch-preview-button'));
    expect(await screen.findByRole('alert')).toHaveTextContent('受 v05.crm 门禁');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });

  it('派发失败重试复用同一 idempotencyKey；409 IDEMPOTENCY_CONFLICT 在弹窗内展示', async () => {
    dispatchFailures = [new ApiError(0, 'NETWORK_ERROR'), null];
    render(<ToastProvider><MessagesPage /></ToastProvider>);
    await screen.findByTestId('template-row-campaign_launch');
    await waitFor(() =>
      expect(screen.getByTestId('dispatch-template-select')).toHaveValue('campaign_launch'),
    );
    fireEvent.click(screen.getByTestId('dispatch-preview-button'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认派发' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('网络连接失败');
    fireEvent.click(within(dialog).getByRole('button', { name: '确认派发' }));
    await waitFor(() => expect(lastDispatchBodies).toHaveLength(2));
    expect(lastDispatchBodies[0]!.idempotencyKey).toBe(lastDispatchBodies[1]!.idempotencyKey);
    expect(await screen.findByTestId('dispatch-result')).toBeInTheDocument();

    cleanup();
    dispatchFailures = [new ApiError(409, 'IDEMPOTENCY_CONFLICT')];
    lastDispatchBodies = [];
    render(<ToastProvider><MessagesPage /></ToastProvider>);
    await screen.findByTestId('template-row-campaign_launch');
    await waitFor(() =>
      expect(screen.getByTestId('dispatch-template-select')).toHaveValue('campaign_launch'),
    );
    fireEvent.click(screen.getByTestId('dispatch-preview-button'));
    const conflictDialog = await screen.findByRole('dialog');
    fireEvent.click(within(conflictDialog).getByRole('button', { name: '确认派发' }));
    expect(await within(conflictDialog).findByRole('alert')).toHaveTextContent('请求标识已用于其他挑战');
    expect(screen.queryByTestId('dispatch-result')).not.toBeInTheDocument();
  });

  it('viewer 只读：无创建表单与派发入口，不发送写请求', async () => {
    m.role = 'viewer';
    render(<ToastProvider><MessagesPage /></ToastProvider>);
    await screen.findByTestId('template-row-campaign_launch');
    expect(screen.getByTestId('messages-readonly-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('template-code-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dispatch-preview-button')).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
    expect(m.request.mock.calls.map((call) => call[0])).toEqual(['/api/admin/notifications/templates']);
  });

  it('受众筛选工具函数', () => {
    expect(mergeAudienceFilters({ levelMin: 2, levelMax: 5 }, { levelMin: 3 })).toEqual({
      merged: { levelMin: 3, levelMax: 5 },
    });
    expect(mergeAudienceFilters({ levelMin: 2 }, { levelMax: 1 }).error).toContain('筛选条件冲突');
    expect(describeAudienceFilter({})).toBe('全部等级');
    expect(describeAudienceFilter({ levelMin: 3 })).toBe('等级 ≥ 3');
    expect(describeAudienceFilter({ levelMax: 4 })).toBe('等级 ≤ 4');
    expect(buildAudiencePreviewPath({ levelMin: 2, levelMax: 5 })).toBe(
      '/api/admin/users?page=1&pageSize=1&status=active&minLevel=2&maxLevel=5',
    );
  });
});
