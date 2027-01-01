import * as React from 'react';
import {
  API_PATHS,
  COSMETIC_ASSET_KEYS,
  COSMETIC_TYPES,
  type AdminCosmeticItem,
  type AdminCosmeticResponse,
  type AdminCosmeticsResponse,
  type AdminGrantCosmeticResponse,
  type CosmeticType,
  type CreateCosmeticRequest,
} from '@hash-play/shared-types';
import { PageHeader } from '@admin/components/PageHeader';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card } from '@admin/components/ui/card';
import { Input } from '@admin/components/ui/input';
import { Label } from '@admin/components/ui/label';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { isApiError } from '@admin/lib/api';
import { errorMessage, errorText } from '@admin/lib/errors';
import { canWrite } from '@admin/lib/utils';

const CODE_RE = /^[a-z0-9_]{1,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TYPE_LABELS: Record<CosmeticType, string> = {
  avatar: '头像',
  frame: '头像框',
  badge: '徽章',
};

type DialogState =
  | { kind: 'toggle'; code: string; enabled: boolean; name: string }
  | { kind: 'create'; body: CreateCosmeticRequest; name: string }
  | { kind: 'member'; code: string; memberOnly: boolean; name: string }
  | { kind: 'grant'; userId: string; cosmeticCode: string };

export function AdminCosmeticsPage() {
  const { request, admin } = useAdminAuth();
  const canManage = canWrite(admin?.role);

  const [items, setItems] = React.useState<AdminCosmeticItem[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadErrorCode, setLoadErrorCode] = React.useState<string | null>(null);
  const [dialog, setDialog] = React.useState<DialogState | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [formError, setFormError] = React.useState('');
  const busyRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const [code, setCode] = React.useState('');
  const [type, setType] = React.useState<CosmeticType>('avatar');
  const [name, setName] = React.useState('');
  const [nameKey, setNameKey] = React.useState('');
  const [assetKey, setAssetKey] = React.useState<string>(COSMETIC_ASSET_KEYS.avatar[0]);
  const [sortOrder, setSortOrder] = React.useState('');

  const [grantUserId, setGrantUserId] = React.useState('');
  const [grantCode, setGrantCode] = React.useState('');

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setLoadErrorCode(null);
    try {
      const res = await request<AdminCosmeticsResponse>(API_PATHS.adminCosmetics);
      if (seq !== seqRef.current) return;
      setItems(res.items);
    } catch (error) {
      if (seq !== seqRef.current) return;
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

  const resyncAfterError = React.useCallback(() => {
    void request<AdminCosmeticsResponse>(API_PATHS.adminCosmetics)
      .then((res) => setItems(res.items))
      .catch(() => {});
  }, [request]);

  const handleTypeChange = (next: CosmeticType) => {
    setType(next);
    setAssetKey(COSMETIC_ASSET_KEYS[next][0]);
  };

  const submitCreate = () => {
    if (!canManage || busyRef.current) return;
    setFormError('');
    setActionError('');
    setNotice('');
    const trimCode = code.trim();
    const trimName = name.trim();
    const trimNameKey = nameKey.trim();
    if (!CODE_RE.test(trimCode)) {
      setFormError('code 需为 1–64 位小写字母、数字或下划线');
      return;
    }
    if (!trimName || !trimNameKey) {
      setFormError('请填写名称与名称 key');
      return;
    }
    if (!(COSMETIC_ASSET_KEYS[type] as readonly string[]).includes(assetKey)) {
      setFormError('assetKey 必须从内置白名单中选择');
      return;
    }
    const body: CreateCosmeticRequest = {
      code: trimCode,
      type,
      name: trimName,
      nameKey: trimNameKey,
      assetKey,
    };
    if (sortOrder.trim() !== '') {
      const n = Number(sortOrder);
      if (!Number.isInteger(n) || n < 0 || n > 1000000) {
        setFormError('排序需为 0–1000000 的整数');
        return;
      }
      body.sortOrder = n;
    }
    setDialog({ kind: 'create', body, name: trimName });
  };

  const submitGrant = () => {
    if (!canManage || busyRef.current) return;
    setFormError('');
    setActionError('');
    setNotice('');
    const userId = grantUserId.trim();
    if (!UUID_RE.test(userId)) {
      setFormError('用户 ID 需为 UUID');
      return;
    }
    if (!CODE_RE.test(grantCode)) {
      setFormError('请选择要发放的装饰');
      return;
    }
    setDialog({ kind: 'grant', userId, cosmeticCode: grantCode });
  };

  const submitDialog = async () => {
    if (!dialog || !canManage || busyRef.current) return;
    const target = dialog;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      if (target.kind === 'toggle') {
        const res = await request<AdminCosmeticResponse>(
          API_PATHS.adminCosmetic.replace(':code', encodeURIComponent(target.code)),
          { method: 'PATCH', body: { enabled: target.enabled } },
        );
        setItems((prev) =>
          prev ? prev.map((entry) => (entry.code === res.item.code ? res.item : entry)) : prev,
        );
        setNotice(target.enabled ? '装饰已启用。' : '装饰已停用。');
      } else if (target.kind === 'member') {
        const res = await request<AdminCosmeticResponse>(
          API_PATHS.adminCosmetic.replace(':code', encodeURIComponent(target.code)),
          { method: 'PATCH', body: { memberOnly: target.memberOnly } },
        );
        setItems((prev) =>
          prev ? prev.map((entry) => (entry.code === res.item.code ? res.item : entry)) : prev,
        );
        setNotice(target.memberOnly ? '已设为会员专属。' : '已取消会员专属。');
      } else if (target.kind === 'create') {
        const res = await request<AdminCosmeticResponse>(API_PATHS.adminCosmetics, {
          method: 'POST',
          body: target.body,
        });
        setItems((prev) => {
          if (!prev) return [res.item];
          const next = prev.some((entry) => entry.code === res.item.code)
            ? prev.map((entry) => (entry.code === res.item.code ? res.item : entry))
            : [...prev, res.item];
          return next.sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
        });
        setCode('');
        setName('');
        setNameKey('');
        setSortOrder('');
        setNotice('装饰已创建。');
      } else {
        const res = await request<AdminGrantCosmeticResponse>(
          API_PATHS.adminUserCosmetics.replace(':id', encodeURIComponent(target.userId)),
          { method: 'POST', body: { cosmeticCode: target.cosmeticCode } },
        );
        if (res.granted) {
          setItems((prev) =>
            prev
              ? prev.map((entry) =>
                  entry.code === res.cosmeticCode ? { ...entry, ownedCount: entry.ownedCount + 1 } : entry,
                )
              : prev,
          );
          setNotice(`已向用户 ${res.userId} 发放装饰 ${res.cosmeticCode}。`);
        } else {
          setNotice(`用户 ${res.userId} 已拥有装饰 ${res.cosmeticCode}（幂等，未重复发放）。`);
        }
      }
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

  const assetOptions = COSMETIC_ASSET_KEYS[type];

  return (
    <div className="animate-fade-in min-w-0">
      <PageHeader
        title="装饰管理"
        description="管理内置头像、头像框与徽章；assetKey 只能从内置白名单中选择，可向指定用户发放。"
        actions={
          <Button type="button" variant="outline" size="sm" disabled={loading || busy} onClick={() => void load()}>
            刷新列表
          </Button>
        }
      />

      {!canManage && admin ? (
        <p
          className="mb-4 rounded-xl border border-border bg-secondary/50 px-3.5 py-2.5 text-[12.5px] text-muted-foreground"
          data-testid="cosmetics-readonly-notice"
        >
          当前角色只读，可查看装饰目录，但不能创建、启停或发放装饰。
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

      {canManage ? (
        <div className="mb-5 grid gap-4 lg:grid-cols-2">
          <Card className="space-y-3 p-4">
            <h2 className="text-[15px] font-bold">创建装饰</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cosmetic-code">code</Label>
                <Input
                  id="cosmetic-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="avatar_new"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cosmetic-type">类型</Label>
                <select
                  id="cosmetic-type"
                  value={type}
                  onChange={(e) => handleTypeChange(e.target.value as CosmeticType)}
                  className="h-11 w-full rounded-xl border border-input bg-card px-3 text-[14px]"
                >
                  {COSMETIC_TYPES.map((item) => (
                    <option key={item} value={item}>
                      {TYPE_LABELS[item]}（{item}）
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cosmetic-name">名称</Label>
                <Input id="cosmetic-name" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cosmetic-name-key">名称 key</Label>
                <Input
                  id="cosmetic-name-key"
                  value={nameKey}
                  onChange={(e) => setNameKey(e.target.value)}
                  placeholder="cosmetics.avatar_new.name"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cosmetic-asset-key">内置资源（白名单）</Label>
                <select
                  id="cosmetic-asset-key"
                  value={assetKey}
                  onChange={(e) => setAssetKey(e.target.value)}
                  className="h-11 w-full rounded-xl border border-input bg-card px-3 font-mono text-[13px]"
                >
                  {assetOptions.map((key) => (
                    <option key={key} value={key}>
                      {key}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cosmetic-sort">排序（可选）</Label>
                <Input
                  id="cosmetic-sort"
                  type="number"
                  min={0}
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value)}
                />
              </div>
            </div>
            {formError ? (
              <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
                {formError}
              </p>
            ) : null}
            <Button type="button" size="sm" disabled={busy} onClick={submitCreate}>
              创建装饰
            </Button>
          </Card>

          <Card className="space-y-3 p-4">
            <h2 className="text-[15px] font-bold">向用户发放装饰</h2>
            <div className="space-y-1.5">
              <Label htmlFor="grant-user-id">用户 ID（UUID）</Label>
              <Input
                id="grant-user-id"
                value={grantUserId}
                onChange={(e) => setGrantUserId(e.target.value)}
                placeholder="00000000-0000-4000-8000-000000000000"
                className="font-mono text-[13px]"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="grant-cosmetic-code">装饰</Label>
              <select
                id="grant-cosmetic-code"
                value={grantCode}
                onChange={(e) => setGrantCode(e.target.value)}
                className="h-11 w-full rounded-xl border border-input bg-card px-3 font-mono text-[13px]"
              >
                <option value="">请选择装饰</option>
                {(items ?? []).map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.code} · {item.name}
                  </option>
                ))}
              </select>
            </div>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={submitGrant}>
              发放装饰
            </Button>
          </Card>
        </div>
      ) : null}

      {loadErrorCode && !loading ? (
        <Card role="alert" className="p-5">
          <p className="font-semibold">装饰列表读取失败</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{errorMessage(loadErrorCode)}</p>
          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
            重试
          </Button>
        </Card>
      ) : loading && !items ? (
        <p role="status" className="text-[13px] text-muted-foreground">
          加载中…
        </p>
      ) : !items || items.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">暂无装饰</p>
      ) : (
        <div className="space-y-3" data-testid="cosmetics-admin-list">
          {items.map((item) => (
            <Card key={item.code} data-testid={`cosmetic-row-${item.code}`} className="min-w-0 space-y-3 p-4">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[15px] font-bold break-all">{item.name}</h2>
                    <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11.5px] break-all">
                      {item.code}
                    </code>
                    <Badge variant="outline">{TYPE_LABELS[item.type] ?? item.type}</Badge>
                  </div>
                  <p className="text-[12.5px] break-all text-muted-foreground">
                    {item.nameKey} · asset: <span className="font-mono">{item.assetKey}</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={item.enabled ? 'success' : 'secondary'}>{item.enabled ? '已启用' : '已停用'}</Badge>
                  <Badge variant="outline">拥有 {item.ownedCount}</Badge>
                  {item.memberOnly ? <Badge variant="warning">会员专属</Badge> : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted-foreground">
                <span>排序 {item.sortOrder}</span>
                {admin?.role === 'super_admin' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setActionError('');
                      setNotice('');
                      setDialog({ kind: 'member', code: item.code, memberOnly: !item.memberOnly, name: item.name });
                    }}
                  >
                    {item.memberOnly ? '取消会员专属' : '设为会员专属'}
                  </Button>
                ) : null}
                {canManage ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={item.enabled ? 'outline' : 'default'}
                    disabled={busy}
                    onClick={() => {
                      setActionError('');
                      setNotice('');
                      setDialog({ kind: 'toggle', code: item.code, enabled: !item.enabled, name: item.name });
                    }}
                  >
                    {item.enabled ? '停用' : '启用'}
                  </Button>
                ) : (
                  <span>只读</span>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(dialog)}
        onOpenChange={(open) => {
          if (!open && !busyRef.current) {
            setDialog(null);
            setActionError('');
          }
        }}
        title={
          dialog?.kind === 'create'
            ? '确认创建装饰？'
            : dialog?.kind === 'grant'
              ? '确认发放装饰？'
              : dialog?.kind === 'member'
                ? '确认修改会员专属？'
              : dialog?.enabled
                ? '确认启用装饰？'
                : '确认停用装饰？'
        }
        description={
          dialog?.kind === 'create' ? (
            <div className="space-y-2">
              <p>
                将创建「{dialog.body.name}」（{dialog.body.code}），类型 {dialog.body.type}，使用内置资源{' '}
                {dialog.body.assetKey}。
              </p>
            </div>
          ) : dialog?.kind === 'grant' ? (
            <div className="space-y-2">
              <p>
                将向用户 <span className="font-mono">{dialog.userId}</span> 发放装饰{' '}
                <span className="font-mono">{dialog.cosmeticCode}</span>。
              </p>
            </div>
          ) : dialog?.kind === 'member' ? (
            <div className="space-y-2">
              <p>
                {dialog.memberOnly
                  ? `「${dialog.name}」（${dialog.code}）将仅限会员佩戴；未单独获得过它的非会员会回退默认外观。`
                  : `「${dialog.name}」（${dialog.code}）将取消会员专属。`}
              </p>
            </div>
          ) : dialog ? (
            <div className="space-y-2">
              <p>
                将{dialog.enabled ? '启用' : '停用'}「{dialog.name}」（{dialog.code}）。生效状态：
                {dialog.enabled ? '启用' : '停用'}。
              </p>
            </div>
          ) : null
        }
        confirmLabel={
          dialog?.kind === 'create'
            ? '确认创建'
            : dialog?.kind === 'grant'
              ? '确认发放'
              : dialog?.kind === 'member'
                ? '确认修改'
              : dialog?.enabled
                ? '确认启用'
                : '确认停用'
        }
        cancelLabel="取消"
        destructive={false}
        loading={busy}
        error={dialog ? actionError || null : null}
        onConfirm={() => void submitDialog()}
      />
    </div>
  );
}
