import * as React from 'react';
import {
  API_PATHS,
  type AdminCampaignItem,
  type AdminCampaignResponse,
  type AdminCampaignsResponse,
  type AdminCosmeticsResponse,
  type CreateCampaignRequest,
  type UpdateCampaignRequest,
} from '@hash-play/shared-types';
import { CalendarClock, Megaphone, Pencil, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { FeatureDisabledCard, FeatureLoadingCard } from '@admin/components/FeatureGate';
import { PageHeader } from '@admin/components/PageHeader';
import { ErrorState, TableSkeleton } from '@admin/components/States';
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
import {
  CAMPAIGN_STATUS_BADGE,
  CAMPAIGN_STATUS_LABELS,
  adminCampaignPath,
  isValidV05Code,
  isoFromPhnomPenhInput,
  phnomPenhInputFromIso,
} from '@admin/lib/v05';
import { canWrite, cn, formatDateTime } from '@admin/lib/utils';

interface CampaignFormState {
  code: string;
  name: string;
  nameKey: string;
  descriptionKey: string;
  startsAt: string;
  endsAt: string;
  rewardHp: string;
  rewardXp: string;
  rewardCosmeticCode: string;
  enabled: boolean;
}

const EMPTY_FORM: CampaignFormState = {
  code: '',
  name: '',
  nameKey: '',
  descriptionKey: '',
  startsAt: '',
  endsAt: '',
  rewardHp: '0',
  rewardXp: '0',
  rewardCosmeticCode: '',
  enabled: false,
};

type PendingAction =
  | { kind: 'create'; payload: CreateCampaignRequest; label: string }
  | { kind: 'edit'; code: string; payload: UpdateCampaignRequest; label: string }
  | { kind: 'toggle'; item: AdminCampaignItem };

function parseNonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 0 || n > 1_000_000) return null;
  return n;
}

function toForm(item: AdminCampaignItem): CampaignFormState {
  return {
    code: item.code,
    name: item.name,
    nameKey: item.nameKey ?? '',
    descriptionKey: item.descriptionKey ?? '',
    startsAt: phnomPenhInputFromIso(item.startsAt),
    endsAt: phnomPenhInputFromIso(item.endsAt),
    rewardHp: String(item.rewardHp),
    rewardXp: String(item.rewardXp),
    rewardCosmeticCode: item.rewardCosmeticCode ?? '',
    enabled: item.enabled,
  };
}

export function CampaignsPage() {
  const flags = useAdminFeatureFlags();
  const enabled = flags.enabled('v05.campaigns');
  if (flags.loading && !enabled) return <FeatureLoadingCard />;
  if (!enabled) return <FeatureDisabledCard title="活动管理" flagKey="v05.campaigns" />;
  return <CampaignsPageInner />;
}

function CampaignsPageInner() {
  const { request, admin } = useAdminAuth();
  const { toast } = useToast();
  const writable = canWrite(admin?.role);

  const [items, setItems] = React.useState<AdminCampaignItem[] | null>(null);
  const [cosmetics, setCosmetics] = React.useState<Array<{ code: string; name: string }>>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [form, setForm] = React.useState<CampaignFormState>(EMPTY_FORM);
  const [editingCode, setEditingCode] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState('');
  const [actionError, setActionError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [pending, setPending] = React.useState<PendingAction | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [dialogError, setDialogError] = React.useState('');
  const busyRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    try {
      const res = await request<AdminCampaignsResponse>(API_PATHS.adminCampaigns);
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

  const loadCosmetics = React.useCallback(async () => {
    if (!writable) return;
    try {
      const res = await request<AdminCosmeticsResponse>(API_PATHS.adminCosmetics);
      setCosmetics(res.items.map((item) => ({ code: item.code, name: item.name })));
    } catch {
      /* 装饰白名单读取失败时下拉仅保留「不发放装饰」，不阻塞活动列表 */
    }
  }, [request, writable]);

  React.useEffect(() => {
    void load();
    void loadCosmetics();
  }, [load, loadCosmetics]);

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingCode(null);
    setFormError('');
  };

  const validateForm = (): { payload?: CreateCampaignRequest | UpdateCampaignRequest; error?: string } => {
    const name = form.name.trim();
    if (!name || name.length > 64) return { error: '活动名称需为 1–64 个字符' };
    if (/[\u0000-\u001f\u007f]/.test(name)) return { error: '活动名称不能包含控制字符' };
    if (!editingCode) {
      if (!isValidV05Code(form.code.trim())) {
        return { error: 'code 需为 1–64 位小写字母、数字或下划线' };
      }
    }
    const startsAt = isoFromPhnomPenhInput(form.startsAt);
    const endsAt = isoFromPhnomPenhInput(form.endsAt);
    if (!startsAt || !endsAt) return { error: '请填写开始时间与结束时间' };
    if (Date.parse(endsAt) <= Date.parse(startsAt)) return { error: '结束时间必须晚于开始时间' };
    const rewardHp = parseNonNegativeInt(form.rewardHp);
    const rewardXp = parseNonNegativeInt(form.rewardXp);
    if (rewardHp === null || rewardXp === null) {
      return { error: 'HP / XP 奖励需为 0–1000000 的非负整数' };
    }
    const cosmeticCode = form.rewardCosmeticCode.trim();
    if (cosmeticCode && !cosmetics.some((item) => item.code === cosmeticCode)) {
      return { error: '装饰奖励必须从已有内置装饰白名单中选择' };
    }
    const nameKey = form.nameKey.trim();
    const descriptionKey = form.descriptionKey.trim();
    if (nameKey.length > 128 || descriptionKey.length > 128) {
      return { error: '名称 key / 描述 key 最长 128 个字符' };
    }
    const base: UpdateCampaignRequest = {
      name,
      nameKey: nameKey || null,
      descriptionKey: descriptionKey || null,
      startsAt,
      endsAt,
      rewardHp,
      rewardXp,
      rewardCosmeticCode: cosmeticCode || null,
    };
    if (editingCode) return { payload: base };
    return { payload: { ...base, code: form.code.trim(), enabled: form.enabled } };
  };

  const submitForm = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!writable || busyRef.current) return;
    setActionError('');
    setNotice('');
    const result = validateForm();
    if (result.error || !result.payload) {
      setFormError(result.error ?? '表单校验失败');
      return;
    }
    setFormError('');
    if (editingCode) {
      setDialogError('');
      setPending({
        kind: 'edit',
        code: editingCode,
        payload: result.payload as UpdateCampaignRequest,
        label: form.name.trim(),
      });
    } else {
      setDialogError('');
      setPending({
        kind: 'create',
        payload: result.payload as CreateCampaignRequest,
        label: form.name.trim(),
      });
    }
  };

  const confirmPending = async () => {
    if (!pending || !writable || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setDialogError('');
    try {
      if (pending.kind === 'toggle') {
        const res = await request<AdminCampaignResponse>(adminCampaignPath(pending.item.code), {
          method: 'PATCH',
          body: { enabled: !pending.item.enabled },
        });
        setItems((prev) =>
          prev ? prev.map((entry) => (entry.code === res.campaign.code ? res.campaign : entry)) : prev,
        );
        setNotice(res.campaign.enabled ? `已启用活动「${res.campaign.name}」` : `已停用活动「${res.campaign.name}」`);
        toast(res.campaign.enabled ? '活动已启用' : '活动已停用', 'success');
      } else if (pending.kind === 'create') {
        const res = await request<AdminCampaignResponse>(API_PATHS.adminCampaigns, {
          method: 'POST',
          body: pending.payload,
        });
        setItems((prev) => [res.campaign, ...(prev ?? [])]);
        setNotice(`已创建活动「${res.campaign.name}」（${res.campaign.code}）`);
        toast('活动已创建', 'success');
        resetForm();
      } else {
        const res = await request<AdminCampaignResponse>(adminCampaignPath(pending.code), {
          method: 'PATCH',
          body: pending.payload,
        });
        setItems((prev) =>
          prev ? prev.map((entry) => (entry.code === res.campaign.code ? res.campaign : entry)) : prev,
        );
        setNotice(`已更新活动「${res.campaign.name}」`);
        toast('活动已更新', 'success');
        resetForm();
      }
      setPending(null);
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setPending(null);
        return;
      }
      const message = errorText(error);
      setDialogError(message);
      setActionError(message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const cosmeticLabel = (code: string | null) => {
    if (!code) return '不发放装饰';
    const found = cosmetics.find((item) => item.code === code);
    return found ? `${found.name}（${code}）` : code;
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="活动管理"
        description="创建定时活动并配置固定 HP / XP / 白名单内置装饰奖励；活动奖励仅限固定的平台内娱乐奖励。"
        actions={
          <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
            <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
            刷新
          </Button>
        }
      />

      {!writable && (
        <p
          data-testid="campaigns-readonly-notice"
          className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-[13px] text-warning"
        >
          当前账号为只读角色（viewer），可以查看活动配置与参与统计，但不能新建、编辑或启停活动。
        </p>
      )}

      {notice && (
        <p role="status" className="mb-4 rounded-xl bg-success/10 px-3.5 py-2.5 text-[13px] text-success">
          {notice}
        </p>
      )}
      {actionError && !pending && (
        <p role="alert" className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive">
          {actionError}
        </p>
      )}

      {writable && (
        <Card className="mb-5">
          <CardContent className="p-4.5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[14px] font-semibold">
                <Megaphone className="size-4 text-primary" aria-hidden="true" />
                {editingCode ? `编辑活动（${editingCode}）` : '新建活动'}
              </h2>
              {editingCode && (
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={resetForm}>
                  <RotateCcw aria-hidden="true" />
                  取消编辑
                </Button>
              )}
            </div>
            <form onSubmit={submitForm} noValidate className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="campaign-code">活动编码 code</Label>
                  <Input
                    id="campaign-code"
                    data-testid="campaign-code-input"
                    maxLength={64}
                    placeholder="小写字母 / 数字 / 下划线，如 weekly_signin"
                    disabled={Boolean(editingCode) || busy}
                    value={form.code}
                    onChange={(event) => setForm((prev) => ({ ...prev, code: event.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="campaign-name">活动名称</Label>
                  <Input
                    id="campaign-name"
                    data-testid="campaign-name-input"
                    maxLength={64}
                    placeholder="1–64 个字符"
                    disabled={busy}
                    value={form.name}
                    onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="campaign-name-key">名称 key（可选）</Label>
                  <Input
                    id="campaign-name-key"
                    maxLength={128}
                    placeholder="如 campaigns.weekly.name"
                    disabled={busy}
                    value={form.nameKey}
                    onChange={(event) => setForm((prev) => ({ ...prev, nameKey: event.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="campaign-desc-key">描述 key（可选）</Label>
                  <Input
                    id="campaign-desc-key"
                    maxLength={128}
                    placeholder="如 campaigns.weekly.desc"
                    disabled={busy}
                    value={form.descriptionKey}
                    onChange={(event) => setForm((prev) => ({ ...prev, descriptionKey: event.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="campaign-start">开始时间（Asia/Phnom_Penh，UTC+7）</Label>
                  <Input
                    id="campaign-start"
                    data-testid="campaign-start-input"
                    type="datetime-local"
                    disabled={busy}
                    value={form.startsAt}
                    onChange={(event) => setForm((prev) => ({ ...prev, startsAt: event.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="campaign-end">结束时间（Asia/Phnom_Penh，UTC+7）</Label>
                  <Input
                    id="campaign-end"
                    data-testid="campaign-end-input"
                    type="datetime-local"
                    disabled={busy}
                    value={form.endsAt}
                    onChange={(event) => setForm((prev) => ({ ...prev, endsAt: event.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="campaign-hp">固定 HP 奖励</Label>
                  <Input
                    id="campaign-hp"
                    data-testid="campaign-hp-input"
                    type="number"
                    min={0}
                    max={1000000}
                    step={1}
                    disabled={busy}
                    value={form.rewardHp}
                    onChange={(event) => setForm((prev) => ({ ...prev, rewardHp: event.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="campaign-xp">固定 XP 奖励</Label>
                  <Input
                    id="campaign-xp"
                    data-testid="campaign-xp-input"
                    type="number"
                    min={0}
                    max={1000000}
                    step={1}
                    disabled={busy}
                    value={form.rewardXp}
                    onChange={(event) => setForm((prev) => ({ ...prev, rewardXp: event.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="campaign-cosmetic">装饰奖励（白名单）</Label>
                  <select
                    id="campaign-cosmetic"
                    data-testid="campaign-cosmetic-select"
                    disabled={busy}
                    value={form.rewardCosmeticCode}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, rewardCosmeticCode: event.target.value }))
                    }
                    className="h-11 w-full rounded-xl border border-input bg-card px-3 text-[14px] text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"
                  >
                    <option value="">不发放装饰</option>
                    {cosmetics.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.name}（{item.code}）
                      </option>
                    ))}
                  </select>
                </div>
                {!editingCode && (
                  <div className="flex items-end">
                    <label className="flex h-11 cursor-pointer items-center gap-2 text-[13px]">
                      <input
                        type="checkbox"
                        data-testid="campaign-enabled-checkbox"
                        checked={form.enabled}
                        disabled={busy}
                        onChange={(event) => setForm((prev) => ({ ...prev, enabled: event.target.checked }))}
                        className="size-4 accent-[var(--primary)]"
                      />
                      创建后立即启用
                    </label>
                  </div>
                )}
              </div>
              <p className="text-[12px] leading-relaxed text-muted-foreground">
                时间按 Asia/Phnom_Penh（UTC+7）填写与展示，存储为 UTC；奖励仅限固定的 HP / XP 与已有内置装饰，不接受其他字段。
              </p>
              {formError && (
                <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                  {formError}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="sm" disabled={busy} data-testid="campaign-submit">
                  <Plus aria-hidden="true" />
                  {editingCode ? '保存修改' : '新建活动'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {loading && !items ? (
        <Card>
          <TableSkeleton rows={4} cols={5} />
        </Card>
      ) : errorCode ? (
        <ErrorState
          code={errorCode}
          title={errorCode === 'FEATURE_DISABLED' ? '活动管理未开启' : undefined}
          onRetry={() => void load()}
        />
      ) : items && items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-[13px] text-muted-foreground">
            暂无活动，{writable ? '请在上方表单创建第一个活动' : '当前没有可查看的活动配置'}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3" data-testid="campaigns-admin-list">
          {items?.map((item) => (
            <Card key={item.code} data-testid={`admin-campaign-${item.code}`}>
              <CardContent className="space-y-3 p-4.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[15px] font-bold break-words">{item.name}</h3>
                      <Badge variant="outline" className="font-mono">
                        {item.code}
                      </Badge>
                    </div>
                    {item.nameKey && (
                      <p className="mt-0.5 font-mono text-[11.5px] text-muted-foreground">{item.nameKey}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={CAMPAIGN_STATUS_BADGE[item.status]} data-testid={`admin-campaign-status-${item.code}`}>
                      {CAMPAIGN_STATUS_LABELS[item.status]}
                    </Badge>
                    <Badge variant={item.enabled ? 'success' : 'secondary'} data-testid={`admin-campaign-enabled-${item.code}`}>
                      {item.enabled ? '已启用' : '已停用'}
                    </Badge>
                  </div>
                </div>

                <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-[12.5px] sm:grid-cols-3">
                  <div>
                    <dt className="text-muted-foreground">时间窗（Asia/Phnom_Penh）</dt>
                    <dd className="mt-0.5 flex items-center gap-1.5 break-words">
                      <CalendarClock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      {formatDateTime(item.startsAt, 'zh')} ~ {formatDateTime(item.endsAt, 'zh')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">奖励（固定 HP / XP / 装饰）</dt>
                    <dd className="mt-0.5 flex flex-wrap gap-1.5">
                      <Badge variant="accent">+{item.rewardHp} HP</Badge>
                      <Badge variant="accent">+{item.rewardXp} XP</Badge>
                      {item.rewardCosmeticCode && (
                        <Badge variant="outline">{cosmeticLabel(item.rewardCosmeticCode)}</Badge>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">参与 / 已领取（真实计数）</dt>
                    <dd className="mt-0.5 tabular-nums">
                      {item.participantCount} / {item.claimedCount}
                    </dd>
                  </div>
                </dl>

                {writable && (
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      data-testid={`admin-campaign-edit-${item.code}`}
                      onClick={() => {
                        setActionError('');
                        setNotice('');
                        setFormError('');
                        setForm(toForm(item));
                        setEditingCode(item.code);
                      }}
                    >
                      <Pencil aria-hidden="true" />
                      编辑
                    </Button>
                    <Button
                      type="button"
                      variant={item.enabled ? 'outline' : 'default'}
                      size="sm"
                      disabled={busy}
                      data-testid={`admin-campaign-toggle-${item.code}`}
                      onClick={() => {
                        setDialogError('');
                        setPending({ kind: 'toggle', item });
                      }}
                    >
                      {item.enabled ? '停用' : '启用'}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!busy && !open) {
            setPending(null);
            setDialogError('');
          }
        }}
        title={
          pending?.kind === 'toggle'
            ? pending.item.enabled
              ? '确认停用该活动？'
              : '确认启用该活动？'
            : pending?.kind === 'create'
              ? '确认创建该活动？'
              : '确认保存活动修改？'
        }
        description={
          pending?.kind === 'toggle' ? (
            <span>
              即将{pending.item.enabled ? '停用' : '启用'}活动「
              <strong className="font-semibold text-foreground">{pending.item.name}</strong>」（
              {pending.item.code}）。{pending.item.enabled ? '停用后用户端不再展示，且无法参与。' : '启用后用户端将按时间窗展示该活动并允许参与。'}
            </span>
          ) : pending ? (
            <span>
              即将提交活动「<strong className="font-semibold text-foreground">{pending.label}</strong>」的配置：奖励仅限固定
              HP / XP 与白名单内置装饰，保存后会写入审计日志。
            </span>
          ) : null
        }
        confirmLabel={
          busy
            ? '提交中…'
            : pending?.kind === 'toggle'
              ? pending.item.enabled
                ? '确认停用'
                : '确认启用'
              : pending?.kind === 'create'
                ? '确认创建'
                : '确认保存'
        }
        destructive={pending?.kind === 'toggle' && pending.item.enabled === true}
        loading={busy}
        error={dialogError || null}
        onConfirm={() => void confirmPending()}
      />
    </div>
  );
}
