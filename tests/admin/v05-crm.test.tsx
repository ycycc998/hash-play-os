// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  AdminTagItem,
  AdminUserDetail,
  AdminUserListItem,
  AdminUserNoteItem,
  Paginated,
} from '@hash-play/shared-types';
import { TagsPage } from '@admin/pages/TagsPage';
import { UsersPage } from '@admin/pages/UsersPage';
import { UserDetailPage } from '@admin/pages/UserDetailPage';
import { ToastProvider } from '@admin/components/ui/toast';
import { ApiError } from '@admin/lib/api';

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

const USER_UUID = '22222222-2222-4222-8222-222222222222';

const TAG_SEED: AdminTagItem = {
  code: 'seed_user',
  name: '种子用户',
  color: '#22c55e',
  userCount: 2,
  createdAt: '2026-12-29T01:00:00.000Z',
};
const TAG_ACTIVE: AdminTagItem = {
  code: 'active_player',
  name: '活跃玩家',
  color: null,
  userCount: 1,
  createdAt: '2026-12-29T01:30:00.000Z',
};

function makeUser(overrides: Partial<AdminUserDetail> = {}): AdminUserDetail {
  return {
    id: USER_UUID,
    displayName: 'Bob',
    username: 'bob',
    telegramIdMasked: '30****02',
    status: 'active',
    inviteCode: 'H7K2M9Q4',
    invitedBy: null,
    invitedCount: 1,
    createdAt: '2026-12-29T01:00:00.000Z',
    lastSeenAt: '2026-12-29T02:00:00.000Z',
    languageCode: 'zh',
    nickname: null,
    notifyOptIn: true,
    inviteBoundAt: null,
    invitedByDisplayName: null,
    channel: null,
    level: 2,
    tags: ['seed_user'],
    notes: [],
    ...overrides,
  };
}

function makeNote(overrides: Partial<AdminUserNoteItem> = {}): AdminUserNoteItem {
  return {
    id: 'note-1',
    userId: USER_UUID,
    authorAdminId: 'admin-1',
    authorLabel: 'admin',
    body: '第一次备注',
    createdAt: '2026-12-29T03:00:00.000Z',
    ...overrides,
  };
}

function toListItem(user: AdminUserDetail): AdminUserListItem {
  return {
    id: user.id,
    displayName: user.displayName,
    username: user.username,
    telegramIdMasked: user.telegramIdMasked,
    status: user.status,
    inviteCode: user.inviteCode,
    invitedBy: user.invitedBy,
    invitedCount: user.invitedCount,
    createdAt: user.createdAt,
    lastSeenAt: user.lastSeenAt,
    level: user.level,
    tags: user.tags,
  };
}

function writes() {
  return m.request.mock.calls.filter((call) => {
    const method = call[1]?.method ?? 'GET';
    return method !== 'GET';
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  m.role = 'operator';
  m.flags = ['v05.crm'];
});

afterEach(cleanup);

describe('M4-F05 后台用户标签管理页', () => {
  let tags: AdminTagItem[];

  beforeEach(() => {
    tags = [TAG_SEED, TAG_ACTIVE].map((tag) => ({ ...tag }));
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === '/api/admin/tags' && (!options || !options.method || options.method === 'GET')) {
        return { items: tags.map((tag) => ({ ...tag })) };
      }
      if (path === '/api/admin/tags' && options?.method === 'POST') {
        const body = options.body as { name: string };
        if (body.name === '已存在') throw new ApiError(409, 'TAG_ALREADY_EXISTS');
        const created: AdminTagItem = {
          code: 'new_tag',
          name: body.name,
          color: null,
          userCount: 0,
          createdAt: '2026-12-29T04:00:00.000Z',
        };
        tags = [...tags, created];
        return { tag: created };
      }
      if (path.startsWith('/api/admin/tags/') && options?.method === 'DELETE') {
        const code = decodeURIComponent(path.split('/')[4]!);
        tags = tags.filter((tag) => tag.code !== code);
        return { deleted: true, code, removedLinks: 3 };
      }
      throw new Error(`Unexpected request ${path}`);
    });
  });

  it('flag 关闭：显示未开启，不发任何请求', async () => {
    m.flags = [];
    render(<ToastProvider><TagsPage /></ToastProvider>);
    expect(await screen.findByText('用户标签未开启')).toBeInTheDocument();
    expect(screen.getByText(/v05\.crm/)).toBeInTheDocument();
    expect(m.request).not.toHaveBeenCalled();
  });

  it('operator：列表展示真实关联人数；创建标签 POST /api/admin/tags 并追加；重名 409 提示', async () => {
    render(<ToastProvider><TagsPage /></ToastProvider>);
    await screen.findByTestId('tag-row-seed_user');
    expect(m.request).toHaveBeenCalledWith('/api/admin/tags');
    expect(screen.getByTestId('tag-row-seed_user')).toHaveTextContent('种子用户');
    expect(screen.getByTestId('tag-row-seed_user')).toHaveTextContent('2');
    expect(screen.getByTestId('tag-row-active_player')).toHaveTextContent('active_player');

    fireEvent.change(screen.getByTestId('tag-name-input'), { target: { value: '  新标签  ' } });
    fireEvent.click(screen.getByRole('button', { name: /创建标签/ }));
    expect(await screen.findByTestId('tag-row-new_tag')).toHaveTextContent('新标签');
    expect(m.request).toHaveBeenCalledWith('/api/admin/tags', {
      method: 'POST',
      body: { name: '新标签' },
    });

    fireEvent.change(screen.getByTestId('tag-name-input'), { target: { value: '已存在' } });
    fireEvent.click(screen.getByRole('button', { name: /创建标签/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('该标签名称已存在');
  });

  it('空名称不发请求；删除需二次确认并显示解除关联数', async () => {
    render(<ToastProvider><TagsPage /></ToastProvider>);
    await screen.findByTestId('tag-row-seed_user');
    const before = writes().length;
    fireEvent.click(screen.getByRole('button', { name: /创建标签/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('标签名称需为 1–32 个字符');
    expect(writes().length).toBe(before);

    fireEvent.click(screen.getByTestId('tag-delete-seed_user'));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('确认删除该用户标签？');
    expect(dialog).toHaveTextContent('种子用户');
    expect(dialog).toHaveTextContent('关联 2 位用户');
    expect(writes().length).toBe(before);

    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(writes().length).toBe(before);

    fireEvent.click(screen.getByTestId('tag-delete-seed_user'));
    const again = await screen.findByRole('dialog');
    fireEvent.click(within(again).getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(screen.queryByTestId('tag-row-seed_user')).not.toBeInTheDocument());
    expect(m.request).toHaveBeenCalledWith('/api/admin/tags/seed_user', { method: 'DELETE' });
    const statuses = await screen.findAllByRole('status');
    expect(statuses.some((el) => el.textContent?.includes('解除 3 个用户关联'))).toBe(true);
  });

  it('viewer 只读：无创建表单与删除按钮，不发写请求', async () => {
    m.role = 'viewer';
    render(<ToastProvider><TagsPage /></ToastProvider>);
    await screen.findByTestId('tag-row-seed_user');
    expect(screen.getByTestId('tags-readonly-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('tag-name-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tag-delete-seed_user')).not.toBeInTheDocument();
    expect(writes()).toHaveLength(0);
  });
});

describe('M4-F05 用户列表：按标签/等级筛选 + 等级/标签列', () => {
  let users: AdminUserListItem[];

  beforeEach(() => {
    users = [
      toListItem(makeUser({ tags: ['seed_user'] })),
      toListItem(makeUser({ id: 'user-2', displayName: 'Alice', level: 5, tags: ['seed_user', 'active_player'] })),
    ];
    m.request.mockImplementation(async (path: string, options?: { method?: string }) => {
      if (!options || !options.method || options.method === 'GET') {
        if (path === '/api/admin/tags') return { items: [TAG_SEED, TAG_ACTIVE] };
        if (path.startsWith('/api/admin/users')) {
          const params = new URL(path, 'http://localhost').searchParams;
          let result = users;
          if (params.get('tag') === 'seed_user') result = users.filter((u) => u.tags.includes('seed_user'));
          if (params.get('level') === '5') result = users.filter((u) => u.level === 5);
          const res: Paginated<AdminUserListItem> = {
            items: result,
            page: 1,
            pageSize: 20,
            total: result.length,
          };
          return res;
        }
      }
      throw new Error(`Unexpected request ${path}`);
    });
  });

  function mountUsers() {
    return render(
      <MemoryRouter initialEntries={['/users']}>
        <Routes>
          <Route path="/users" element={<UsersPage />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it('crm 开启：加载标签下拉，按标签与等级筛选写入 URL 与请求参数，展示等级与标签列', async () => {
    mountUsers();
    await screen.findByTestId('users-table');
    await waitFor(() => expect(screen.getByTestId('user-tag-filter')).toHaveTextContent('种子用户'));
    expect(m.request.mock.calls.some((call) => call[0] === '/api/admin/tags')).toBe(true);
    expect(screen.getByTestId(`user-level-${USER_UUID}`)).toHaveTextContent('L2');
    expect(screen.getByTestId(`user-tags-${USER_UUID}`)).toHaveTextContent('seed_user');
    expect(screen.getByTestId('user-tags-user-2')).toHaveTextContent('active_player');

    fireEvent.change(screen.getByTestId('user-tag-filter'), { target: { value: 'active_player' } });
    await waitFor(() =>
      expect(
        m.request.mock.calls.some((call) => call[0].includes('/api/admin/users?') && call[0].includes('tag=active_player')),
      ).toBe(true),
    );

    fireEvent.change(screen.getByTestId('user-level-filter'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: /搜索/ }));
    await waitFor(() =>
      expect(
        m.request.mock.calls.some(
          (call) =>
            call[0].includes('/api/admin/users?') &&
            call[0].includes('tag=active_player') &&
            call[0].includes('level=5'),
        ),
      ).toBe(true),
    );

    fireEvent.change(screen.getByTestId('user-level-filter'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /搜索/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('等级需为 1–1000 的整数');
  });

  it('crm 关闭：不请求标签、不渲染筛选与新增列', async () => {
    m.flags = [];
    mountUsers();
    await screen.findByTestId('users-table');
    expect(m.request.mock.calls.some((call) => call[0] === '/api/admin/tags')).toBe(false);
    expect(screen.queryByTestId('user-tag-filter')).not.toBeInTheDocument();
    expect(screen.queryByTestId('user-level-filter')).not.toBeInTheDocument();
    expect(screen.queryByTestId(`user-level-${USER_UUID}`)).not.toBeInTheDocument();
    const usersCall = m.request.mock.calls.find((call) => call[0].startsWith('/api/admin/users?'));
    expect(usersCall?.[0]).toBe('/api/admin/users?page=1&pageSize=20');
  });
});

describe('M4-F05 用户详情：标签分配与备注', () => {
  let detail: AdminUserDetail;
  let notes: AdminUserNoteItem[];
  let tags: AdminTagItem[];

  beforeEach(() => {
    detail = makeUser();
    notes = [makeNote()];
    tags = [TAG_SEED, TAG_ACTIVE];
    m.request.mockImplementation(async (path: string, options?: { method?: string; body?: unknown }) => {
      if (path === `/api/admin/users/${USER_UUID}` && (!options || !options.method || options.method === 'GET')) {
        return { user: detail };
      }
      if (path === '/api/admin/tags' && (!options || !options.method || options.method === 'GET')) {
        return { items: tags };
      }
      if (path === `/api/admin/users/${USER_UUID}/notes` && (!options || !options.method || options.method === 'GET')) {
        return { items: notes };
      }
      if (path === `/api/admin/users/${USER_UUID}/tags` && options?.method === 'PUT') {
        const body = options.body as { tags: string[] };
        detail = { ...detail, tags: body.tags };
        return { userId: USER_UUID, tags: body.tags };
      }
      if (path === `/api/admin/users/${USER_UUID}/notes` && options?.method === 'POST') {
        const body = options.body as { body: string };
        const created = makeNote({ id: 'note-new', body: body.body, authorLabel: 'operator' });
        notes = [created, ...notes];
        return { note: created };
      }
      throw new Error(`Unexpected request ${path}`);
    });
  });

  function mountDetail() {
    return render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/users/${USER_UUID}`]}>
          <Routes>
            <Route path="/users/:id" element={<UserDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );
  }

  it('operator：加载标签与备注，分配标签 PUT、添加备注 POST（含隐私提示），内容按纯文本渲染', async () => {
    mountDetail();
    await screen.findByTestId('user-tags-card');
    await screen.findByTestId('user-tag-option-seed_user');
    expect(m.request).toHaveBeenCalledWith('/api/admin/tags');
    expect(m.request).toHaveBeenCalledWith(`/api/admin/users/${USER_UUID}/notes`);
    expect(screen.getByTestId('user-tag-option-seed_user')).toHaveTextContent('种子用户');
    expect(await screen.findByTestId('user-note-note-1')).toHaveTextContent('第一次备注');
    expect(screen.getByTestId('user-notes-privacy-hint')).toHaveTextContent('请勿填写证件号/手机号等敏感信息');

    // 勾选 active_player 后保存 → PUT 排序后的完整标签集合
    fireEvent.click(within(screen.getByTestId('user-tag-option-active_player')).getByRole('checkbox'));
    fireEvent.click(screen.getByTestId('user-tags-save'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith(`/api/admin/users/${USER_UUID}/tags`, {
        method: 'PUT',
        body: { tags: ['active_player', 'seed_user'] },
      }),
    );
    expect((await screen.findAllByText('用户标签已保存')).length).toBeGreaterThan(0);

    // 备注：空提交不请求；合法提交 POST 并展示（XSS 纯文本）
    fireEvent.click(screen.getByTestId('user-note-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('备注需为 1–2000 个字符');
    const xss = '<script>window.__adminXss=1</script> 备注';
    fireEvent.change(screen.getByTestId('user-note-input'), { target: { value: xss } });
    fireEvent.click(screen.getByTestId('user-note-submit'));
    await waitFor(() =>
      expect(m.request).toHaveBeenCalledWith(`/api/admin/users/${USER_UUID}/notes`, {
        method: 'POST',
        body: { body: xss },
      }),
    );
    const note = await screen.findByTestId('user-note-note-new');
    expect(note.textContent).toContain('<script>window.__adminXss=1</script> 备注');
    expect(note.querySelectorAll('script')).toHaveLength(0);
    expect((window as unknown as { __adminXss?: number }).__adminXss).toBeUndefined();
  });

  it('viewer 只读：可看标签与备注，但无写控件且不发 PUT/POST', async () => {
    m.role = 'viewer';
    mountDetail();
    await screen.findByTestId('user-tags-card');
    await screen.findByTestId('user-note-note-1');
    expect(screen.queryByTestId('user-tags-save')).not.toBeInTheDocument();
    expect(screen.queryByTestId('user-note-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('user-note-submit')).not.toBeInTheDocument();
    expect(screen.getByTestId('user-tags-card')).toHaveTextContent('只读角色');
    expect(writes()).toHaveLength(0);
  });

  it('crm 关闭：不渲染标签/备注区块，也不请求 tags/notes', async () => {
    m.flags = [];
    mountDetail();
    await screen.findByTestId('masked-telegram-id');
    expect(screen.queryByTestId('user-tags-card')).not.toBeInTheDocument();
    expect(screen.queryByTestId('user-notes-card')).not.toBeInTheDocument();
    expect(m.request.mock.calls.map((call) => call[0])).toEqual([`/api/admin/users/${USER_UUID}`]);
  });
});
