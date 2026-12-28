import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { API_PATHS, type AdminUserListItem, type Paginated, type UserStatus } from '@hash-play/shared-types';
import { ChevronRight, Search, UserRoundX, X } from 'lucide-react';
import { PageHeader } from '@admin/components/PageHeader';
import { Pagination } from '@admin/components/Pagination';
import { EmptyTable, ErrorState, TableSkeleton } from '@admin/components/States';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card } from '@admin/components/ui/card';
import { Input } from '@admin/components/ui/input';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { isApiError } from '@admin/lib/api';
import { USER_STATUS_LABELS } from '@admin/lib/labels';
import { formatDateTime } from '@admin/lib/utils';

const PAGE_SIZE = 20;

function parsePage(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

function parseStatus(raw: string | null): UserStatus | '' {
  return raw === 'active' || raw === 'banned' ? raw : '';
}

export function UsersPage() {
  const { request } = useAdminAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const page = parsePage(searchParams.get('page'));
  const search = (searchParams.get('q') ?? '').trim().slice(0, 64);
  const status = parseStatus(searchParams.get('status'));

  const [searchInput, setSearchInput] = React.useState(search);
  const [data, setData] = React.useState<Paginated<AdminUserListItem> | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const seqRef = React.useRef(0);

  React.useEffect(() => {
    setSearchInput(search);
  }, [search]);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    try {
      const res = await request<Paginated<AdminUserListItem>>(`${API_PATHS.adminUsers}?${params.toString()}`);
      if (seq !== seqRef.current) return;
      setData(res);
    } catch (error) {
      if (seq !== seqRef.current) return;
      if (!(isApiError(error) && error.status === 401)) {
        setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
      }
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [page, request, search, status]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const patchParams = (patch: { page?: number; q?: string; status?: UserStatus | '' }) => {
    const next = new URLSearchParams(searchParams);
    if (patch.q !== undefined) {
      const value = patch.q.trim();
      if (value) next.set('q', value);
      else next.delete('q');
      next.delete('page');
    }
    if (patch.status !== undefined) {
      if (patch.status) next.set('status', patch.status);
      else next.delete('status');
      next.delete('page');
    }
    if (patch.page !== undefined) {
      if (patch.page <= 1) next.delete('page');
      else next.set('page', String(patch.page));
    }
    setSearchParams(next, { replace: true });
  };

  const onSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    patchParams({ q: searchInput.slice(0, 64) });
  };

  const clearFilters = () => {
    setSearchInput('');
    setSearchParams({}, { replace: true });
  };

  const hasFilters = Boolean(search || status);
  const total = data?.total ?? 0;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="用户管理"
        description="查看已注册用户、搜索与筛选，并进入详情页执行封禁 / 解封。"
        actions={
          data && !errorCode ? (
            <span className="rounded-full bg-secondary px-3 py-1 text-[12.5px] font-medium text-secondary-foreground">
              共 {total} 位用户
            </span>
          ) : undefined
        }
      />

      <Card className="mb-4">
        <form
          className="flex flex-wrap items-center gap-2.5 p-3.5"
          onSubmit={onSearchSubmit}
          role="search"
        >
          <div className="relative min-w-[240px] flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              data-testid="user-search-input"
              name="search"
              type="search"
              maxLength={64}
              placeholder="搜索昵称 / 名字 / username / 邀请码 / 完整 Telegram ID"
              className="h-10 bg-background pl-9"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="搜索用户"
            />
          </div>

          <select
            data-testid="user-status-filter"
            aria-label="按状态筛选"
            value={status}
            onChange={(e) => patchParams({ status: e.target.value as UserStatus | '' })}
            className="h-10 rounded-xl border border-input bg-background px-3 text-[13px] font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            <option value="">全部状态</option>
            <option value="active">{USER_STATUS_LABELS.active}</option>
            <option value="banned">{USER_STATUS_LABELS.banned}</option>
          </select>

          <Button type="submit" size="sm" className="h-10 px-4">
            <Search aria-hidden="true" />
            搜索
          </Button>

          {hasFilters && (
            <Button type="button" variant="ghost" size="sm" className="h-10" onClick={clearFilters}>
              <X aria-hidden="true" />
              清除筛选
            </Button>
          )}
        </form>
      </Card>

      {errorCode && !loading ? (
        <ErrorState code={errorCode} onRetry={() => void load()} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-[13px]" data-testid="users-table">
              <thead>
                <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                  <th className="px-4 py-3 font-medium">用户</th>
                  <th className="px-4 py-3 font-medium">Telegram ID（脱敏）</th>
                  <th className="px-4 py-3 font-medium">邀请码</th>
                  <th className="px-4 py-3 font-medium">已邀请人数</th>
                  <th className="px-4 py-3 font-medium">状态</th>
                  <th className="px-4 py-3 font-medium">注册时间</th>
                  <th className="px-4 py-3 font-medium">最近活跃</th>
                  <th className="px-4 py-3 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {loading && !data && (
                  <tr>
                    <td colSpan={8} className="p-0">
                      <TableSkeleton rows={6} cols={6} />
                    </td>
                  </tr>
                )}

                {loading && data && (
                  <tr>
                    <td colSpan={8} className="border-b border-border/60 px-4 py-2 text-[12px] text-muted-foreground">
                      正在刷新列表…
                    </td>
                  </tr>
                )}

                {!loading && data && data.items.length === 0 && (
                  <EmptyTable colSpan={8}>
                    <div className="flex flex-col items-center gap-2">
                      <UserRoundX className="size-8 text-muted-foreground/50" aria-hidden="true" />
                      <span>{hasFilters ? '没有符合筛选条件的用户' : '暂无注册用户'}</span>
                      {hasFilters && (
                        <Button type="button" variant="outline" size="sm" className="mt-1" onClick={clearFilters}>
                          清除筛选条件
                        </Button>
                      )}
                    </div>
                  </EmptyTable>
                )}

                {!loading &&
                  data?.items.map((user) => (
                    <tr
                      key={user.id}
                      className="border-b border-border/50 transition-colors last:border-0 hover:bg-secondary/30"
                    >
                      <td className="px-4 py-3">
                        <Link
                          to={`/users/${user.id}`}
                          className="font-semibold text-foreground hover:text-primary hover:underline"
                        >
                          {user.displayName}
                        </Link>
                        <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                          {user.username ? `@${user.username}` : '未设置用户名'}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-[12px] whitespace-nowrap">
                        {user.telegramIdMasked}
                      </td>
                      <td className="px-4 py-3 font-mono text-[12px] tracking-wider">{user.inviteCode}</td>
                      <td className="px-4 py-3 tabular-nums">{user.invitedCount}</td>
                      <td className="px-4 py-3">
                        <Badge variant={user.status === 'banned' ? 'destructive' : 'success'}>
                          {USER_STATUS_LABELS[user.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-[12px] whitespace-nowrap text-muted-foreground">
                        {formatDateTime(user.createdAt, 'zh')}
                      </td>
                      <td className="px-4 py-3 text-[12px] whitespace-nowrap text-muted-foreground">
                        {formatDateTime(user.lastSeenAt, 'zh')}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button asChild variant="ghost" size="sm">
                          <Link to={`/users/${user.id}`}>
                            查看详情
                            <ChevronRight aria-hidden="true" />
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          {data && !errorCode && (
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              disabled={loading}
              onPageChange={(next) => patchParams({ page: next })}
            />
          )}
        </Card>
      )}
    </div>
  );
}
