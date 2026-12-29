import * as React from 'react';
import {
  API_PATHS,
  REWARD_GRANT_TYPES,
  type AdminRewardItem,
  type AdminRewardRedemptionItem,
  type AdminRewardResponse,
  type AdminRewardsResponse,
  type CreateRewardRequest,
  type Paginated,
  type RewardGrantType,
} from '@hash-play/shared-types';
import { Pagination } from '@admin/components/Pagination';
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
import { canWrite, formatDateTime } from '@admin/lib/utils';

const CODE_RE = /^[a-z0-9_]{1,64}$/;
const GRANT_REF_RE = /^[a-z0-9_.:-]{1,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 20;

const GRANT_TYPE_LABELS: Record<RewardGrantType, string> = {
  cosmetic: '内置装饰',
  title: '称号',
  event_pass: '活动通行标记',
};

type DialogState =
  | { kind: 'toggle'; code: string; enabled: boolean; name: string }
  | { kind: 'create'; body: CreateRewardRequest; name: string };

type AdminRewardRedemptionsResponse = Paginated<AdminRewardRedemptionItem>;

export function AdminRewardsPage() {
  const { request, admin } = useAdminAuth();
  const canManage = canWrite(admin?.role);

  const [items, setItems] = React.useState<AdminRewardItem[] | null>(null);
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
  const [name, setName] = React.useState('');
  const [nameKey, setNameKey] = React.useState('');
  const [descriptionKey, setDescriptionKey] = React.useState('');
  const [costHp, setCostHp] = React.useState('');
  const [grantType, setGrantType] = React.useState<RewardGrantType>('cosmetic');
  const [grantRef, setGrantRef] = React.useState('');
  const [stock, setStock] = React.useState('');
  const [perUserLimit, setPerUserLimit] = React.useState('');
  const [sortOrder, setSortOrder] = React.useState('');

  const [redemptions, setRedemptions] = React.useState<AdminRewardRedemptionsResponse | null>(null);
  const [redemptionsLoading, setRedemptionsLoading] = React.useState(true);
  const [redemptionsErrorCode, setRedemptionsErrorCode] = React.useState<string | null>(null);
  const [page, setPage] = React.useState(1);
  const [filterRewardCode, setFilterRewardCode] = React.useState('');
  const [filterUserId, setFilterUserId] = React.useState('');
  const [appliedFilters, setAppliedFilters] = React.useState({ rewardCode: '', userId: '' });
  const [filterError, setFilterError] = React.useState('');
  const redemptionsSeqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setLoadErrorCode(null);
    try {
      const res = await request<AdminRewardsResponse>(API_PATHS.adminRewards);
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

  const loadRedemptions = React.useCallback(async () => {
    const seq = ++redemptionsSeqRef.current;
    setRedemptionsLoading(true);
    setRedemptionsErrorCode(null);
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (appliedFilters.rewardCode) params.set('rewardCode', appliedFilters.rewardCode);
    if (appliedFilters.userId) params.set('userId', appliedFilters.userId);
    try {
      const res = await request<AdminRewardRedemptionsResponse>(
        `${API_PATHS.adminRewardRedemptions}?${params.toString()}`,
      );
      if (seq !== redemptionsSeqRef.current) return;
      setRedemptions(res);
    } catch (error) {
      if (seq !== redemptionsSeqRef.current) return;
      if (isApiError(error) && error.status === 401) return;
      setRedemptions(null);
      setRedemptionsErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
    } finally {
      if (seq === redemptionsSeqRef.current) setRedemptionsLoading(false);
    }
  }, [appliedFilters, page, request]);

  React.useEffect(() => {
    void loadRedemptions();
  }, [loadRedemptions]);

  const resyncAfterError = React.useCallback(() => {
    void request<AdminRewardsResponse>(API_PATHS.adminRewards)
      .then((res) => setItems(res.items))
      .catch(() => {});
  }, [request]);

  const submitCreate = () => {
    if (!canManage || busyRef.current) return;
    setFormError('');
    setActionError('');
    setNotice('');
    const trimCode = code.trim();
    const trimName = name.trim();
    const trimNameKey = nameKey.trim();
    const trimDescKey = descriptionKey.trim();
    const trimGrantRef = grantRef.trim();
    if (!CODE_RE.test(trimCode)) {
      setFormError('code 需为 1–64 位小写字母、数字或下划线');
      return;
    }
    if (!trimName || !trimNameKey || !trimDescKey) {
      setFormError('请填写名称、名称 key 与描述 key');
      return;
    }
    const cost = Number(costHp);
    if (!Number.isInteger(cost) || cost < 1 || cost > 1000000) {
      setFormError('消耗 HP 需为 1–1000000 的整数');
      return;
    }
    if (!REWARD_GRANT_TYPES.includes(grantType)) {
      setFormError('发放类型无效');
      return;
    }
    if (!GRANT_REF_RE.test(trimGrantRef)) {
      setFormError('grantRef 需匹配 ^[a-z0-9_.:-]{1,64}$');
      return;
    }
    let stockValue: number | null = null;
    if (stock.trim() !== '') {
      const n = Number(stock);
      if (!Number.isInteger(n) || n < 0 || n > 1000000) {
        setFormError('库存需为 0–1000000 的整数');
        return;
      }
      stockValue = n;
    }
    let limitValue: number | null = null;
    if (perUserLimit.trim() !== '') {
      const n = Number(perUserLimit);
      if (!Number.isInteger(n) || n < 1 || n > 1000000) {
        setFormError('个人上限需为 1–1000000 的整数');
        return;
      }
      limitValue = n;
    }
    const body: CreateRewardRequest = {
      code: trimCode,
      name: trimName,
      nameKey: trimNameKey,
      descriptionKey: trimDescKey,
      costHp: cost,
      grantType,
      grantRef: trimGrantRef,
      stock: stockValue,
      perUserLimit: limitValue,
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

  const submitDialog = async () => {
    if (!dialog || !canManage || busyRef.current) return;
    const target = dialog;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      if (target.kind === 'toggle') {
        const res = await request<AdminRewardResponse>(
          API_PATHS.adminReward.replace(':code', encodeURIComponent(target.code)),
          { method: 'PATCH', body: { enabled: target.enabled } },
        );
        setItems((prev) =>
          prev ? prev.map((entry) => (entry.code === res.reward.code ? res.reward : entry)) : prev,
        );
        setNotice(target.enabled ? '内部权益已启用。' : '内部权益已停用。');
      } else {
        const res = await request<AdminRewardResponse>(API_PATHS.adminRewards, {
          method: 'POST',
          body: target.body,
        });
        setItems((prev) => {
          if (!prev) return [res.reward];
          const next = prev.some((entry) => entry.code === res.reward.code)
            ? prev.map((entry) => (entry.code === res.reward.code ? res.reward : entry))
            : [...prev, res.reward];
          return next.sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code));
        });
        setCode('');
        setName('');
        setNameKey('');
        setDescriptionKey('');
        setCostHp('');
        setGrantRef('');
        setStock('');
        setPerUserLimit('');
        setSortOrder('');
        setNotice('内部权益已创建。');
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

  const submitFilters = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const rewardCode = filterRewardCode.trim();
    const userId = filterUserId.trim();
    if (rewardCode && !CODE_RE.test(rewardCode)) {
      setFilterError('权益 code 需为 1–64 位小写字母、数字或下划线');
      return;
    }
    if (userId && !UUID_RE.test(userId)) {
      setFilterError('用户 ID 需为 UUID');
      return;
    }
    setFilterError('');
    setPage(1);
    setAppliedFilters({ rewardCode, userId });
  };

  const resetFilters = () => {
    setFilterRewardCode('');
    setFilterUserId('');
    setFilterError('');
    setPage(1);
    setAppliedFilters({ rewardCode: '', userId: '' });
  };

  return (
    <div className="animate-fade-in min-w-0">
      <PageHeader
        title="权益管理"
        description="管理平台内非现金虚拟权益、启停与兑换记录；不可交易、不可退换现金。管理列表不受业务开关门禁。"
        actions={
          <Button type="button" variant="outline" size="sm" disabled={loading || busy} onClick={() => void load()}>
            刷新列表
          </Button>
        }
      />

      {!canManage && admin ? (
        <p
          className="mb-4 rounded-xl border border-border bg-secondary/50 px-3.5 py-2.5 text-[12.5px] text-muted-foreground"
          data-testid="rewards-readonly-notice"
        >
          当前角色只读，可查看权益配置与兑换记录，但不能创建或启停权益。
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
        <Card className="mb-5 space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold">创建内部权益</h2>
            <p className="text-[12px] text-muted-foreground">
              平台内非现金虚拟权益，不可交易/不可退换现金；grantType 仅支持内置装饰、称号、活动通行标记。
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="reward-code">code</Label>
              <Input id="reward-code" value={code} onChange={(e) => setCode(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reward-name">名称</Label>
              <Input id="reward-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reward-name-key">名称 key</Label>
              <Input
                id="reward-name-key"
                value={nameKey}
                onChange={(e) => setNameKey(e.target.value)}
                placeholder="rewards.code.name"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reward-desc-key">描述 key</Label>
              <Input
                id="reward-desc-key"
                value={descriptionKey}
                onChange={(e) => setDescriptionKey(e.target.value)}
                placeholder="rewards.code.desc"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reward-cost">消耗 HP</Label>
              <Input
                id="reward-cost"
                type="number"
                min={1}
                value={costHp}
                onChange={(e) => setCostHp(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reward-grant-type">发放类型</Label>
              <select
                id="reward-grant-type"
                value={grantType}
                onChange={(e) => setGrantType(e.target.value as RewardGrantType)}
                className="h-11 w-full rounded-xl border border-input bg-card px-3 text-[14px]"
              >
                {REWARD_GRANT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {GRANT_TYPE_LABELS[type]}（{type}）
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reward-grant-ref">grantRef</Label>
              <Input
                id="reward-grant-ref"
                value={grantRef}
                onChange={(e) => setGrantRef(e.target.value)}
                className="font-mono text-[13px]"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reward-stock">库存（留空不限）</Label>
              <Input
                id="reward-stock"
                type="number"
                min={0}
                value={stock}
                onChange={(e) => setStock(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reward-limit">个人上限（留空不限）</Label>
              <Input
                id="reward-limit"
                type="number"
                min={1}
                value={perUserLimit}
                onChange={(e) => setPerUserLimit(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reward-sort">排序（可选）</Label>
              <Input
                id="reward-sort"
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
            创建内部权益
          </Button>
        </Card>
      ) : null}

      <h2 className="mb-3 text-[16px] font-bold">权益列表</h2>
      {loadErrorCode && !loading ? (
        <Card role="alert" className="p-5">
          <p className="font-semibold">权益列表读取失败</p>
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
        <p className="text-[13px] text-muted-foreground">暂无内部权益</p>
      ) : (
        <div className="space-y-3" data-testid="rewards-admin-list">
          {items.map((item) => (
            <Card key={item.code} data-testid={`reward-row-${item.code}`} className="min-w-0 space-y-3 p-4">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[15px] font-bold break-all">{item.name}</h3>
                    <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11.5px] break-all">
                      {item.code}
                    </code>
                    <Badge variant="outline">{GRANT_TYPE_LABELS[item.grantType] ?? item.grantType}</Badge>
                  </div>
                  <p className="text-[12.5px] break-all text-muted-foreground">
                    {item.nameKey} · {item.descriptionKey} · grantRef{' '}
                    <span className="font-mono">{item.grantRef}</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={item.enabled ? 'success' : 'secondary'}>{item.enabled ? '已启用' : '已停用'}</Badge>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[12.5px] sm:grid-cols-4">
                <div>
                  <dt className="text-muted-foreground">消耗</dt>
                  <dd>{item.costHp} HP</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">库存</dt>
                  <dd>{item.stock === null ? '不限' : item.stock}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">个人上限</dt>
                  <dd>{item.perUserLimit === null ? '不限' : item.perUserLimit}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">兑换次数</dt>
                  <dd>{item.redemptionCount}</dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted-foreground">
                <span>排序 {item.sortOrder} · 更新 {formatDateTime(item.updatedAt, 'zh')}</span>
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

      <h2 className="mt-6 mb-3 text-[16px] font-bold">兑换记录</h2>
      <Card className="mb-3 p-4">
        <form className="flex flex-wrap items-end gap-2.5" onSubmit={submitFilters}>
          <div className="space-y-1.5">
            <Label htmlFor="redemption-filter-code">权益 code</Label>
            <Input
              id="redemption-filter-code"
              value={filterRewardCode}
              onChange={(e) => setFilterRewardCode(e.target.value)}
              placeholder="reward_avatar_nova"
              className="h-9 font-mono text-[13px]"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="redemption-filter-user">用户 ID（UUID）</Label>
            <Input
              id="redemption-filter-user"
              value={filterUserId}
              onChange={(e) => setFilterUserId(e.target.value)}
              placeholder="00000000-0000-4000-8000-000000000000"
              className="h-9 font-mono text-[13px]"
            />
          </div>
          <Button type="submit" size="sm">
            查询
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={resetFilters}>
            重置
          </Button>
        </form>
        {filterError ? (
          <p role="alert" className="mt-2 rounded-lg bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
            {filterError}
          </p>
        ) : null}
      </Card>

      {redemptionsErrorCode && !redemptionsLoading ? (
        <Card role="alert" className="p-5">
          <p className="font-semibold">兑换记录读取失败</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{errorMessage(redemptionsErrorCode)}</p>
          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void loadRedemptions()}>
            重试
          </Button>
        </Card>
      ) : redemptionsLoading && !redemptions ? (
        <p role="status" className="text-[13px] text-muted-foreground">
          加载中…
        </p>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]" data-testid="redemptions-table">
              <thead>
                <tr className="border-b border-border/70 text-[12px] text-muted-foreground">
                  <th className="p-3 font-medium">兑换时间</th>
                  <th className="p-3 font-medium">用户</th>
                  <th className="p-3 font-medium">权益 code</th>
                  <th className="p-3 font-medium">消耗 HP</th>
                  <th className="p-3 font-medium">发放</th>
                  <th className="p-3 font-medium">状态</th>
                </tr>
              </thead>
              <tbody>
                {!redemptions || redemptions.items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-muted-foreground">
                      {redemptionsLoading ? '加载中…' : '暂无兑换记录'}
                    </td>
                  </tr>
                ) : (
                  redemptions.items.map((entry) => (
                    <tr key={entry.id} data-testid={`redemption-row-${entry.id}`} className="border-b border-border/50">
                      <td className="p-3 whitespace-nowrap">{formatDateTime(entry.createdAt, 'zh')}</td>
                      <td className="p-3">
                        <div className="font-medium">{entry.userDisplayName}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">{entry.userId}</div>
                      </td>
                      <td className="p-3 font-mono text-[12px]">{entry.rewardCode}</td>
                      <td className="p-3">{entry.costHp} HP</td>
                      <td className="p-3">
                        <div>{GRANT_TYPE_LABELS[entry.grantType] ?? entry.grantType}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">{entry.grantRef}</div>
                      </td>
                      <td className="p-3">{entry.status === 'completed' ? '已完成' : entry.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {redemptions && (
            <Pagination
              page={redemptions.page}
              pageSize={redemptions.pageSize}
              total={redemptions.total}
              disabled={redemptionsLoading}
              onPageChange={(next) => setPage(next)}
            />
          )}
        </Card>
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
            ? '确认创建内部权益？'
            : dialog?.enabled
              ? '确认启用内部权益？'
              : '确认停用内部权益？'
        }
        description={
          dialog?.kind === 'create' ? (
            <div className="space-y-2">
              <p>
                将创建「{dialog.body.name}」（{dialog.body.code}），消耗 {dialog.body.costHp} HP，发放类型{' '}
                {dialog.body.grantType}（{dialog.body.grantRef}）。
              </p>
              <p>平台内非现金虚拟权益，不可交易/不可退换现金。</p>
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
