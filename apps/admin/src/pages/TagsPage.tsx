import * as React from 'react';
import {
  API_PATHS,
  type AdminTagItem,
  type AdminTagResponse,
  type AdminTagsResponse,
  type DeleteAdminTagResponse,
} from '@hash-play/shared-types';
import { Plus, RefreshCw, Tag, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { FeatureDisabledCard, FeatureLoadingCard } from '@admin/components/FeatureGate';
import { PageHeader } from '@admin/components/PageHeader';
import { EmptyTable, ErrorState, TableSkeleton } from '@admin/components/States';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent } from '@admin/components/ui/card';
import { Input } from '@admin/components/ui/input';
import { Label } from '@admin/components/ui/label';
import { useToast } from '@admin/components/ui/toast';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { useAdminFeatureFlags } from '@admin/contexts/AdminFeatureFlagsContext';
import { isApiError } from '@admin/lib/api';
import { errorText } from '@admin/lib/errors';
import { adminTagPath } from '@admin/lib/v05';
import { canWrite, cn, formatDateTime } from '@admin/lib/utils';

const SAFE_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function TagColorDot({ color }: { color: string | null }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-2.5 shrink-0 rounded-full bg-muted-foreground/40"
      style={color && SAFE_COLOR_RE.test(color) ? { backgroundColor: color } : undefined}
    />
  );
}

export function TagsPage() {
  const flags = useAdminFeatureFlags();
  const enabled = flags.enabled('v05.crm');
  if (flags.loading && !enabled) return <FeatureLoadingCard />;
  if (!enabled) return <FeatureDisabledCard title="用户标签" flagKey="v05.crm" />;
  return <TagsPageInner />;
}

function TagsPageInner() {
  const { request, admin } = useAdminAuth();
  const { toast } = useToast();
  const writable = canWrite(admin?.role);

  const [items, setItems] = React.useState<AdminTagItem[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [name, setName] = React.useState('');
  const [formError, setFormError] = React.useState('');
  const [actionError, setActionError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const [pendingDelete, setPendingDelete] = React.useState<AdminTagItem | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState('');
  const busyRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    try {
      const res = await request<AdminTagsResponse>(API_PATHS.adminTags);
      if (seq !== seqRef.current) return;
      setItems(res.items);
    } catch (error) {
      if (seq !== seqRef.current) return;
      if (isApiError(error) && error.status === 401) return;
      setItems(null);
      setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [request]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!writable || busyRef.current) return;
    setFormError('');
    setActionError('');
    setNotice('');
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 32) {
      setFormError('标签名称需为 1–32 个字符');
      return;
    }
    if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
      setFormError('标签名称不能包含控制字符');
      return;
    }
    busyRef.current = true;
    setCreating(true);
    try {
      const res = await request<AdminTagResponse>(API_PATHS.adminTags, {
        method: 'POST',
        body: { name: trimmed },
      });
      setItems((prev) =>
        [...(prev ?? []), res.tag].sort((a, b) => a.code.localeCompare(b.code)),
      );
      setName('');
      setNotice(`已创建标签「${res.tag.name}」（${res.tag.code}）`);
      toast('标签已创建', 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setActionError(errorText(error));
    } finally {
      busyRef.current = false;
      setCreating(false);
    }
  };

  const handleDelete = async () => {
    if (!writable || !pendingDelete || busyRef.current) return;
    busyRef.current = true;
    setDeleting(true);
    setDeleteError('');
    try {
      const res = await request<DeleteAdminTagResponse>(adminTagPath(pendingDelete.code), {
        method: 'DELETE',
      });
      setItems((prev) => prev?.filter((item) => item.code !== pendingDelete.code) ?? prev);
      setNotice(`已删除标签「${pendingDelete.name}」，解除 ${res.removedLinks} 个用户关联`);
      toast('标签已删除', 'success');
      setPendingDelete(null);
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setPendingDelete(null);
        return;
      }
      setDeleteError(errorText(error));
    } finally {
      busyRef.current = false;
      setDeleting(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="用户标签"
        description="创建运营标签并在用户详情页分配给用户；人数为真实关联数，标签不保存任何隐私信息。"
        actions={
          <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
            <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
            刷新
          </Button>
        }
      />

      {!writable && (
        <p
          data-testid="tags-readonly-notice"
          className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-[13px] text-warning"
        >
          当前账号为只读角色（viewer），可以查看标签列表，但不能创建或删除标签。
        </p>
      )}

      {writable && (
        <Card className="mb-4">
          <CardContent className="p-4.5">
            <form onSubmit={(event) => void handleCreate(event)} noValidate className="space-y-3">
              <Label htmlFor="tag-name">新建标签</Label>
              <div className="flex flex-wrap items-start gap-2">
                <Input
                  id="tag-name"
                  data-testid="tag-name-input"
                  maxLength={32}
                  placeholder="标签名称（1–32 个字符，例如 活跃玩家）"
                  className="h-10 min-w-[220px] flex-1"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    if (formError) setFormError('');
                  }}
                />
                <Button type="submit" size="sm" className="h-10 px-4" disabled={creating}>
                  <Plus aria-hidden="true" />
                  {creating ? '创建中…' : '创建标签'}
                </Button>
              </div>
              <p className="text-[12px] text-muted-foreground">
                标签编码由名称自动派生（小写字母与下划线），重名将被拒绝。
              </p>
              {formError && (
                <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                  {formError}
                </p>
              )}
              {actionError && (
                <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                  {actionError}
                </p>
              )}
            </form>
          </CardContent>
        </Card>
      )}

      {notice && (
        <p role="status" className="mb-4 rounded-xl bg-success/10 px-3.5 py-2.5 text-[13px] text-success">
          {notice}
        </p>
      )}

      {loading && !items ? (
        <Card>
          <TableSkeleton rows={4} cols={4} />
        </Card>
      ) : errorCode ? (
        <ErrorState code={errorCode} onRetry={() => void load()} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-[13px]" data-testid="tags-table">
              <thead>
                <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                  <th className="px-4 py-3 font-medium">标签名称</th>
                  <th className="px-4 py-3 font-medium">标签编码</th>
                  <th className="px-4 py-3 text-right font-medium">关联用户数</th>
                  <th className="px-4 py-3 font-medium">创建时间</th>
                  {writable && <th className="px-4 py-3 text-right font-medium">操作</th>}
                </tr>
              </thead>
              <tbody>
                {items && items.length === 0 && (
                  <EmptyTable colSpan={writable ? 5 : 4}>
                    <div className="flex flex-col items-center gap-2">
                      <Tag className="size-8 text-muted-foreground/50" aria-hidden="true" />
                      <span>暂无用户标签，创建后即可在用户详情页分配</span>
                    </div>
                  </EmptyTable>
                )}
                {items?.map((item) => (
                  <tr
                    key={item.code}
                    data-testid={`tag-row-${item.code}`}
                    className="border-b border-border/50 last:border-0 hover:bg-secondary/25"
                  >
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-2 font-medium">
                        <TagColorDot color={item.color} />
                        {item.name}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className="font-mono">
                        {item.code}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{item.userCount}</td>
                    <td className="px-4 py-3 text-[12px] whitespace-nowrap text-muted-foreground">
                      {formatDateTime(item.createdAt, 'zh')}
                    </td>
                    {writable && (
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          data-testid={`tag-delete-${item.code}`}
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => {
                            setDeleteError('');
                            setPendingDelete(item);
                          }}
                        >
                          <Trash2 aria-hidden="true" />
                          删除
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!deleting && !open) {
            setPendingDelete(null);
            setDeleteError('');
          }
        }}
        title="确认删除该用户标签？"
        description={
          pendingDelete ? (
            <span>
              即将删除标签「<strong className="font-semibold text-foreground">{pendingDelete.name}</strong>」
              （{pendingDelete.code}）。该标签当前关联 {pendingDelete.userCount} 位用户，删除后会同时解除全部关联，且不可恢复。
            </span>
          ) : null
        }
        confirmLabel={deleting ? '删除中…' : '确认删除'}
        destructive
        loading={deleting}
        error={deleteError || null}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
