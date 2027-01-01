import * as React from 'react';
import {
  API_PATHS,
  THIRD_PARTY_FLAG,
  THIRD_PARTY_MAX_DAILY_HP_CAP,
  normalizeThirdPartyOrigin,
  type AdminThirdPartyAppsResponse,
  type ApproveThirdPartyAppResponse,
  type CreateThirdPartyAppRequest,
  type ThirdPartyApp,
  type ThirdPartyAppSecretResponse,
  type UpdateThirdPartyAppRequest,
  type UpdateThirdPartyAppResponse,
} from '@hash-play/shared-types';
import { Lock, Plus, RefreshCw } from 'lucide-react';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { FeatureLoadingCard } from '@admin/components/FeatureGate';
import { PageHeader } from '@admin/components/PageHeader';
import { EmptyTable, ErrorState, TableSkeleton } from '@admin/components/States';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent } from '@admin/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@admin/components/ui/dialog';
import { Input } from '@admin/components/ui/input';
import { Label } from '@admin/components/ui/label';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { useAdminFeatureFlags } from '@admin/contexts/AdminFeatureFlagsContext';
import { isApiError } from '@admin/lib/api';
import { errorText } from '@admin/lib/errors';
import { canManageFeatures, formatDateTime } from '@admin/lib/utils';

export const ORIGIN_CHANGE_WARNING = '修改域名会清除审批、停用应用并更换密钥，旧密钥立即失效';

const APP_CODE_REGEX = /^[a-z][a-z0-9_]{1,31}$/;
const ICON_KEY_REGEX = /^[a-z0-9_-]{1,32}$/;
const NAME_KEY_REGEX = /^[A-Za-z0-9_.-]{1,96}$/;

function appPath(template: string, code: string): string {
  return template.replace(':code', encodeURIComponent(code));
}

/** 仅「需审批，默认关闭」说明：不发请求、不加载任何外部资源。 */
function Placeholder() {
  return (
    <div className="animate-fade-in">
      <Card data-testid="third-party-placeholder">
        <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
          <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-warning/15 text-warning">
            <Lock className="size-5" aria-hidden="true" />
          </span>
          <h1 className="text-[16px] font-semibold">第三方游戏接入：需审批，默认关闭</h1>
          <p className="max-w-md text-[13px] leading-relaxed text-muted-foreground">
            功能开关 {THIRD_PARTY_FLAG} 须由超级管理员在「功能开关」页批准并开启后才可管理第三方应用。仅限免费娱乐。
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export function ThirdPartyAppsPage() {
  const flags = useAdminFeatureFlags();
  const enabled = flags.enabled(THIRD_PARTY_FLAG);
  if (flags.loading && !enabled) return <FeatureLoadingCard />;
  if (!enabled) return <Placeholder />;
  return <ThirdPartyAppsInner />;
}

interface FormState {
  code: string;
  name: string;
  nameKey: string;
  originUrl: string;
  iconKey: string;
  sortOrder: string;
  dailyHpCap: string;
}

const EMPTY_FORM: FormState = { code: '', name: '', nameKey: '', originUrl: '', iconKey: '', sortOrder: '', dailyHpCap: '0' };

type Pending =
  | { kind: 'create'; body: CreateThirdPartyAppRequest }
  | { kind: 'update'; app: ThirdPartyApp; body: UpdateThirdPartyAppRequest }
  | { kind: 'approve' | 'enable' | 'disable' | 'rotate'; app: ThirdPartyApp };

function confirmCopy(pending: Pending): { title: string; description: string; label: string; destructive: boolean } {
  switch (pending.kind) {
    case 'create':
      return {
        title: '确认创建第三方应用',
        description: `将创建 ${pending.body.name}（${pending.body.code}），域名 ${pending.body.originUrl}。创建后默认未审批、未启用，密钥只展示一次。`,
        label: '确认创建',
        destructive: false,
      };
    case 'update':
      return pending.body.originUrl !== undefined
        ? {
            title: '确认修改域名',
            description: `${ORIGIN_CHANGE_WARNING}。（${pending.app.originUrl} → ${pending.body.originUrl}）`,
            label: '确认修改',
            destructive: true,
          }
        : { title: '确认保存修改', description: `将保存对 ${pending.app.name} 的修改。`, label: '确认保存', destructive: false };
    case 'approve':
      return {
        title: '确认审批应用',
        description: `审批 ${pending.app.name}（${pending.app.originUrl}）。审批不会自动启用。`,
        label: '确认审批',
        destructive: false,
      };
    case 'enable':
      return { title: '确认启用应用', description: `启用后 ${pending.app.name} 将出现在游戏大厅。`, label: '确认启用', destructive: false };
    case 'disable':
      return { title: '确认停用应用', description: `停用后 ${pending.app.name} 立即从大厅下架。`, label: '确认停用', destructive: true };
    case 'rotate':
      return { title: '确认轮换密钥', description: `${pending.app.name} 的旧密钥立即失效，新密钥只展示一次。`, label: '确认轮换', destructive: true };
  }
}

/** 表单校验；返回错误文案或规范化后的字段。 */
function readForm(form: FormState): { error: string } | { values: CreateThirdPartyAppRequest } {
  const code = form.code.trim();
  if (!APP_CODE_REGEX.test(code)) return { error: '应用编码需以小写字母开头，2–32 位小写字母、数字或下划线' };
  const name = form.name.trim();
  if (name.length < 1 || name.length > 64) return { error: '应用名称需为 1–64 个字符' };
  const originUrl = normalizeThirdPartyOrigin(form.originUrl);
  if (!originUrl) return { error: '域名需为 https://host[:port]，不含路径、参数、IP 或 localhost' };
  const values: CreateThirdPartyAppRequest = { code, name, originUrl };
  const nameKey = form.nameKey.trim();
  if (nameKey) {
    if (!NAME_KEY_REGEX.test(nameKey)) return { error: '文案 key 仅支持字母、数字、点、下划线和连字符' };
    values.nameKey = nameKey;
  }
  const iconKey = form.iconKey.trim();
  if (iconKey) {
    if (!ICON_KEY_REGEX.test(iconKey)) return { error: '图标 key 需为 1–32 位小写字母、数字、下划线或连字符' };
    values.iconKey = iconKey;
  }
  const sortOrder = form.sortOrder.trim();
  if (sortOrder) {
    if (!/^\d{1,4}$/.test(sortOrder)) return { error: '排序需为 0–9999 的整数' };
    values.sortOrder = Number(sortOrder);
  }
  const cap = form.dailyHpCap.trim();
  if (!/^\d{1,2}$/.test(cap) || Number(cap) > THIRD_PARTY_MAX_DAILY_HP_CAP) {
    return { error: `每日 HP 上限需为 0–${THIRD_PARTY_MAX_DAILY_HP_CAP} 的整数` };
  }
  values.dailyHpCap = Number(cap);
  return { values };
}

function ThirdPartyAppsInner() {
  const { request, admin } = useAdminAuth();
  const writable = canManageFeatures(admin?.role);
  const [items, setItems] = React.useState<ThirdPartyApp[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  /** editing：null=关闭表单；'new'=创建；否则为正在编辑的应用 */
  const [editing, setEditing] = React.useState<ThirdPartyApp | 'new' | null>(null);
  const [form, setForm] = React.useState<FormState>(EMPTY_FORM);
  const [formError, setFormError] = React.useState('');
  const [pending, setPending] = React.useState<Pending | null>(null);
  /** 明文密钥只存在这份内存状态里，弹窗关闭即清除 */
  const [secret, setSecret] = React.useState<{ name: string; value: string } | null>(null);
  const [copied, setCopied] = React.useState(false);
  const seqRef = React.useRef(0);
  const busyRef = React.useRef(false);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    try {
      const res = await request<AdminThirdPartyAppsResponse>(API_PATHS.adminThirdPartyApps);
      if (seq === seqRef.current) setItems(res.items);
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
    return () => {
      seqRef.current += 1;
    };
  }, [load]);

  // 开关未批准/已关闭（以服务端判定为准）：回到占位页
  if (errorCode === 'FEATURE_DISABLED' || errorCode === 'FEATURE_APPROVAL_REQUIRED') return <Placeholder />;

  const openForm = (target: ThirdPartyApp | 'new') => {
    setFormError('');
    setActionError('');
    setNotice('');
    setEditing(target);
    setForm(
      target === 'new'
        ? EMPTY_FORM
        : {
            code: target.code,
            name: target.name,
            nameKey: target.nameKey,
            originUrl: target.originUrl,
            iconKey: target.iconKey,
            sortOrder: String(target.sortOrder),
            dailyHpCap: String(target.dailyHpCap),
          },
    );
  };

  const ask = (next: Pending) => {
    setActionError('');
    setNotice('');
    setPending(next);
  };

  const submitForm = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!writable || !editing) return;
    const result = readForm(editing === 'new' ? form : { ...form, nameKey: '' });
    if ('error' in result) {
      setFormError(result.error);
      return;
    }
    setFormError('');
    const values = result.values;
    if (editing === 'new') {
      ask({ kind: 'create', body: values });
      return;
    }
    // 只提交变化字段：域名未变就不带 originUrl
    const body: UpdateThirdPartyAppRequest = {};
    if (values.name !== editing.name) body.name = values.name;
    if (values.originUrl !== editing.originUrl) body.originUrl = values.originUrl;
    if (values.iconKey !== undefined && values.iconKey !== editing.iconKey) body.iconKey = values.iconKey;
    if (values.sortOrder !== undefined && values.sortOrder !== editing.sortOrder) body.sortOrder = values.sortOrder;
    if (values.dailyHpCap !== editing.dailyHpCap) body.dailyHpCap = values.dailyHpCap;
    if (Object.keys(body).length === 0) {
      setFormError('没有任何修改');
      return;
    }
    ask({ kind: 'update', app: editing, body });
  };

  const run = async () => {
    if (!pending || !writable || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    try {
      let next: ThirdPartyApp;
      let newSecret: string | undefined;
      let done: string;
      if (pending.kind === 'create') {
        const res = await request<ThirdPartyAppSecretResponse>(API_PATHS.adminThirdPartyApps, { method: 'POST', body: pending.body });
        next = res.app;
        newSecret = res.secret;
        done = '应用已创建（未审批、未启用）';
      } else if (pending.kind === 'approve') {
        const res = await request<ApproveThirdPartyAppResponse>(appPath(API_PATHS.adminThirdPartyAppApprove, pending.app.code), { method: 'POST', body: {} });
        next = res.app;
        done = '应用已审批';
      } else if (pending.kind === 'rotate') {
        const res = await request<ThirdPartyAppSecretResponse>(appPath(API_PATHS.adminThirdPartyAppRotateSecret, pending.app.code), { method: 'POST', body: {} });
        next = res.app;
        newSecret = res.secret;
        done = '密钥已轮换';
      } else {
        const body: UpdateThirdPartyAppRequest = pending.kind === 'update' ? pending.body : { enabled: pending.kind === 'enable' };
        const res = await request<UpdateThirdPartyAppResponse>(appPath(API_PATHS.adminThirdPartyApp, pending.app.code), { method: 'PATCH', body });
        next = res.app;
        newSecret = res.secret;
        done = pending.kind === 'update' ? '修改已保存' : pending.kind === 'enable' ? '应用已启用' : '应用已停用';
      }
      if (newSecret) {
        setCopied(false);
        setSecret({ name: next.name, value: newSecret });
      }
      setItems((prev) =>
        prev?.some((item) => item.code === next.code) ? prev.map((item) => (item.code === next.code ? next : item)) : [...(prev ?? []), next],
      );
      setNotice(`${done}：${next.name}（${next.code}）`);
      setPending(null);
      setEditing(null);
    } catch (error) {
      setPending(null);
      if (isApiError(error) && error.status === 401) return;
      const code = isApiError(error) ? error.code : 'UNKNOWN';
      const message =
        isApiError(error) && error.status === 409
          ? '应用编码已存在'
          : code === 'VALIDATION_ERROR'
            ? `${errorText(error)}（请确认域名已加入服务端 THIRD_PARTY_ORIGIN_ALLOWLIST）`
            : errorText(error);
      if (editing) setFormError(message);
      else setActionError(message);
      // 结果不确定（如网络中断）时以服务端列表为准
      void load();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const copy = pending ? confirmCopy(pending) : null;
  const field = (key: keyof FormState, label: string, extra: React.ComponentProps<'input'> = {}) => (
    <div className="space-y-1">
      <Label htmlFor={`tp-${key}`}>{label}</Label>
      <Input id={`tp-${key}`} value={form[key]} onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))} {...extra} />
    </div>
  );

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="第三方接入"
        description="仅限免费娱乐的第三方小游戏。新应用默认未审批、未启用；密钥只展示一次。"
        actions={
          <>
            <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
              <RefreshCw aria-hidden="true" />
              刷新
            </Button>
            {writable && (
              <Button type="button" size="sm" onClick={() => openForm('new')}>
                <Plus aria-hidden="true" />
                新建应用
              </Button>
            )}
          </>
        }
      />
      {!writable && (
        <p className="mb-3 text-[13px] text-muted-foreground" data-testid="third-party-readonly">
          当前角色只读；仅超级管理员可创建、审批、启停和轮换密钥。
        </p>
      )}
      {notice && (
        <p role="status" className="mb-3 rounded-lg bg-success/10 px-3 py-2 text-[13px] text-success">
          {notice}
        </p>
      )}
      {actionError && (
        <p role="alert" className="mb-3 rounded-lg bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
          {actionError}
        </p>
      )}
      {errorCode ? (
        <ErrorState code={errorCode} onRetry={() => void load()} />
      ) : (
        <Card>
          {items === null ? (
            <TableSkeleton />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-[13px]">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    {['应用', '域名', '状态', '日 HP 上限', '审批时间', '操作'].map((head) => (
                      <th key={head} className="px-4 py-3 font-medium">{head}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 && <EmptyTable colSpan={6}>还没有第三方应用</EmptyTable>}
                  {items.map((item) => (
                    <tr key={item.code} data-testid={`third-party-row-${item.code}`} className="border-b border-border/60 align-top">
                      <td className="px-4 py-3">
                        <div className="font-semibold">{item.name}</div>
                        <div className="text-muted-foreground">{item.code}</div>
                      </td>
                      <td className="px-4 py-3 break-all">{item.originUrl}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          <Badge variant={item.approvedAt ? 'success' : 'warning'}>{item.approvedAt ? '已审批' : '未审批'}</Badge>
                          <Badge variant={item.enabled ? 'success' : 'secondary'}>{item.enabled ? '已启用' : '已停用'}</Badge>
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums">{item.dailyHpCap}</td>
                      <td className="px-4 py-3">{item.approvedAt ? formatDateTime(item.approvedAt, 'zh') : '—'}</td>
                      <td className="px-4 py-3">
                        {writable ? (
                          <div className="flex flex-wrap gap-1.5">
                            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => openForm(item)}>编辑</Button>
                            {!item.approvedAt && (
                              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => ask({ kind: 'approve', app: item })}>审批</Button>
                            )}
                            {item.enabled ? (
                              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => ask({ kind: 'disable', app: item })}>停用</Button>
                            ) : (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy || !item.approvedAt}
                                title={item.approvedAt ? undefined : '须先审批'}
                                onClick={() => ask({ kind: 'enable', app: item })}
                              >
                                启用
                              </Button>
                            )}
                            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => ask({ kind: 'rotate', app: item })}>轮换密钥</Button>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">只读</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {writable && (
        <Dialog open={editing !== null && pending === null} onOpenChange={(open) => { if (!open) setEditing(null); }}>
          <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editing === 'new' ? '新建第三方应用' : '编辑第三方应用'}</DialogTitle>
              <DialogDescription>域名须为 https 且在服务端白名单内。</DialogDescription>
            </DialogHeader>
            <form className="mt-4 space-y-3" onSubmit={submitForm} noValidate>
              {field('code', '应用编码', { disabled: editing !== 'new' })}
              {field('name', '应用名称')}
              {editing === 'new' && field('nameKey', '文案 key（可选）')}
              {field('originUrl', '应用域名', { placeholder: 'https://partner.example.com' })}
              {field('iconKey', '图标 key（可选）', { placeholder: 'third_party' })}
              {field('sortOrder', '排序（可选）', { inputMode: 'numeric' })}
              {field('dailyHpCap', `每用户每日 HP 上限（0–${THIRD_PARTY_MAX_DAILY_HP_CAP}，0 = 不发分）`, { inputMode: 'numeric' })}
              {formError && (
                <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{formError}</p>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>取消</Button>
                <Button type="submit">{editing === 'new' ? '创建' : '保存'}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {copy && (
        <ConfirmDialog
          open
          onOpenChange={(open) => { if (!open) setPending(null); }}
          title={copy.title}
          description={copy.description}
          confirmLabel={copy.label}
          destructive={copy.destructive}
          loading={busy}
          onConfirm={() => void run()}
        />
      )}

      {secret && (
        <Dialog open onOpenChange={(open) => { if (!open) setSecret(null); }}>
          <DialogContent
            className="max-w-md"
            onInteractOutside={(e) => e.preventDefault()}
            onEscapeKeyDown={(e) => e.preventDefault()}
          >
            <DialogHeader>
              <DialogTitle>请立即保存密钥</DialogTitle>
              <DialogDescription>
                {secret.name} 的密钥只展示这一次，关闭后无法再次查看。请交给对方服务端保存，切勿放入前端代码。
              </DialogDescription>
            </DialogHeader>
            <code data-testid="third-party-secret" className="mt-4 block rounded-lg bg-secondary px-3 py-2 font-mono text-[13px] break-all select-all">
              {secret.value}
            </code>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => void navigator.clipboard?.writeText(secret.value).then(() => setCopied(true)).catch(() => setCopied(false))}
              >
                {copied ? '已复制' : '复制密钥'}
              </Button>
              <Button type="button" onClick={() => setSecret(null)}>我已保存，关闭</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
