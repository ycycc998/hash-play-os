import * as React from 'react';
import {
  API_PATHS,
  type AdminUserListItem,
  type CreateMessageTemplateRequest,
  type DispatchNotificationResponse,
  type MessageAudienceFilter,
  type MessageTemplateItem,
  type MessageTemplateResponse,
  type MessageTemplatesResponse,
  type NotificationDispatchItem,
  type Paginated,
} from '@hash-play/shared-types';
import { Info, Plus, RefreshCw, Send } from 'lucide-react';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { FeatureDisabledCard, FeatureLoadingCard } from '@admin/components/FeatureGate';
import { PageHeader } from '@admin/components/PageHeader';
import { ErrorState, TableSkeleton } from '@admin/components/States';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent } from '@admin/components/ui/card';
import { Input } from '@admin/components/ui/input';
import { Label } from '@admin/components/ui/label';
import { Textarea } from '@admin/components/ui/textarea';
import { useToast } from '@admin/components/ui/toast';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { useAdminFeatureFlags } from '@admin/contexts/AdminFeatureFlagsContext';
import { isApiError } from '@admin/lib/api';
import { errorText } from '@admin/lib/errors';
import { isValidV05Code } from '@admin/lib/v05';
import { canWrite, cn, formatDateTime } from '@admin/lib/utils';

const MAX_DISPATCH_RECIPIENTS = 5000;
const TEMPLATE_BODY_MAX = 2000;

function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `dispatch-${crypto.randomUUID()}`;
  }
  return `dispatch-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function parseLevelInput(raw: string): { value?: number; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  if (!/^\d+$/.test(trimmed)) return { error: '等级需为正整数' };
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < 1 || n > 1000) return { error: '等级需为 1–1000 的整数' };
  return { value: n };
}

export function mergeAudienceFilters(
  templateFilter: MessageAudienceFilter,
  targetFilter: MessageAudienceFilter,
): { merged: MessageAudienceFilter; error?: string } {
  const minCandidates = [templateFilter.levelMin, targetFilter.levelMin].filter(
    (v): v is number => typeof v === 'number',
  );
  const maxCandidates = [templateFilter.levelMax, targetFilter.levelMax].filter(
    (v): v is number => typeof v === 'number',
  );
  const merged: MessageAudienceFilter = {};
  if (minCandidates.length > 0) merged.levelMin = Math.max(...minCandidates);
  if (maxCandidates.length > 0) merged.levelMax = Math.min(...maxCandidates);
  if (
    merged.levelMin !== undefined &&
    merged.levelMax !== undefined &&
    merged.levelMin > merged.levelMax
  ) {
    return { merged, error: '筛选条件冲突：合并后的最低等级高于最高等级' };
  }
  return { merged };
}

export function describeAudienceFilter(filter: MessageAudienceFilter): string {
  const { levelMin, levelMax } = filter;
  if (levelMin === undefined && levelMax === undefined) return '全部等级';
  if (levelMin !== undefined && levelMax !== undefined) return `等级 ${levelMin}–${levelMax}`;
  if (levelMin !== undefined) return `等级 ≥ ${levelMin}`;
  return `等级 ≤ ${levelMax}`;
}

export function buildAudiencePreviewPath(merged: MessageAudienceFilter): string {
  const params = new URLSearchParams({ page: '1', pageSize: '1', status: 'active' });
  if (merged.levelMin !== undefined) params.set('minLevel', String(merged.levelMin));
  if (merged.levelMax !== undefined) params.set('maxLevel', String(merged.levelMax));
  return `${API_PATHS.adminUsers}?${params.toString()}`;
}

export function MessagesPage() {
  const flags = useAdminFeatureFlags();
  const enabled = flags.enabled('v05.campaigns');
  if (flags.loading && !enabled) return <FeatureLoadingCard />;
  if (!enabled) return <FeatureDisabledCard title="消息派发" flagKey="v05.campaigns" />;
  return <MessagesPageInner />;
}

interface PreviewState {
  template: MessageTemplateItem;
  merged: MessageAudienceFilter;
  targetFilter: MessageAudienceFilter;
  audienceCount: number;
}

function MessagesPageInner() {
  const { request, admin } = useAdminAuth();
  const { toast } = useToast();
  const writable = canWrite(admin?.role);

  const [templates, setTemplates] = React.useState<MessageTemplateItem[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);

  const [code, setCode] = React.useState('');
  const [titleKey, setTitleKey] = React.useState('');
  const [body, setBody] = React.useState('');
  const [audienceMin, setAudienceMin] = React.useState('');
  const [audienceMax, setAudienceMax] = React.useState('');
  const [formError, setFormError] = React.useState('');
  const [actionError, setActionError] = React.useState('');
  const [creating, setCreating] = React.useState(false);

  const [selectedCode, setSelectedCode] = React.useState('');
  const [targetMin, setTargetMin] = React.useState('');
  const [targetMax, setTargetMax] = React.useState('');
  const [idempotencyKey, setIdempotencyKey] = React.useState(() => newIdempotencyKey());
  const [previewError, setPreviewError] = React.useState('');
  const [previewing, setPreviewing] = React.useState(false);
  const [preview, setPreview] = React.useState<PreviewState | null>(null);
  const [dispatching, setDispatching] = React.useState(false);
  const [dialogError, setDialogError] = React.useState('');
  const [dispatchResult, setDispatchResult] = React.useState<NotificationDispatchItem | null>(null);
  const [notice, setNotice] = React.useState('');

  const busyRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    try {
      const res = await request<MessageTemplatesResponse>(API_PATHS.adminNotificationTemplates);
      if (seq !== seqRef.current) return;
      setTemplates(res.items);
      setSelectedCode((prev) =>
        prev && res.items.some((item) => item.code === prev) ? prev : (res.items[0]?.code ?? ''),
      );
    } catch (error) {
      if (seq !== seqRef.current) return;
      if (isApiError(error) && error.status === 401) return;
      setTemplates(null);
      setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [request]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const handleCreateTemplate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!writable || busyRef.current) return;
    setFormError('');
    setActionError('');
    setNotice('');
    const trimCode = code.trim();
    const trimTitleKey = titleKey.trim();
    const normalizedBody = body.replace(/\r\n?/g, '\n').trim();
    if (!isValidV05Code(trimCode)) {
      setFormError('模板编码需为 1–64 位小写字母、数字或下划线');
      return;
    }
    if (!trimTitleKey || trimTitleKey.length > 128) {
      setFormError('标题 key 需为 1–128 个字符');
      return;
    }
    if (normalizedBody.length < 1 || normalizedBody.length > TEMPLATE_BODY_MAX) {
      setFormError(`模板正文需为 1–${TEMPLATE_BODY_MAX} 个字符`);
      return;
    }
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalizedBody)) {
      setFormError('模板正文包含控制字符');
      return;
    }
    const minRes = parseLevelInput(audienceMin);
    const maxRes = parseLevelInput(audienceMax);
    if (minRes.error || maxRes.error) {
      setFormError(minRes.error ?? maxRes.error ?? '等级筛选无效');
      return;
    }
    if (minRes.value !== undefined && maxRes.value !== undefined && minRes.value > maxRes.value) {
      setFormError('最低等级不能高于最高等级');
      return;
    }
    const filter: MessageAudienceFilter = {};
    if (minRes.value !== undefined) filter.levelMin = minRes.value;
    if (maxRes.value !== undefined) filter.levelMax = maxRes.value;
    const payload: CreateMessageTemplateRequest = {
      code: trimCode,
      titleKey: trimTitleKey,
      body: normalizedBody,
      ...(Object.keys(filter).length > 0 ? { audienceFilter: filter } : {}),
    };
    busyRef.current = true;
    setCreating(true);
    try {
      const res = await request<MessageTemplateResponse>(API_PATHS.adminNotificationTemplates, {
        method: 'POST',
        body: payload,
      });
      setTemplates((prev) => [res.template, ...(prev ?? [])]);
      setSelectedCode((prev) => prev || res.template.code);
      setCode('');
      setTitleKey('');
      setBody('');
      setAudienceMin('');
      setAudienceMax('');
      setNotice(`已创建模板「${res.template.code}」`);
      toast('模板已创建', 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setActionError(errorText(error));
    } finally {
      busyRef.current = false;
      setCreating(false);
    }
  };

  const handlePreview = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!writable || previewing || !templates) return;
    setPreviewError('');
    setDialogError('');
    setNotice('');
    const template = templates.find((item) => item.code === selectedCode);
    if (!template) {
      setPreviewError('请先选择消息模板');
      return;
    }
    const minRes = parseLevelInput(targetMin);
    const maxRes = parseLevelInput(targetMax);
    if (minRes.error || maxRes.error) {
      setPreviewError(minRes.error ?? maxRes.error ?? '等级筛选无效');
      return;
    }
    if (minRes.value !== undefined && maxRes.value !== undefined && minRes.value > maxRes.value) {
      setPreviewError('目标最低等级不能高于最高等级');
      return;
    }
    const targetFilter: MessageAudienceFilter = {};
    if (minRes.value !== undefined) targetFilter.levelMin = minRes.value;
    if (maxRes.value !== undefined) targetFilter.levelMax = maxRes.value;
    const mergedRes = mergeAudienceFilters(template.audienceFilter ?? {}, targetFilter);
    if (mergedRes.error) {
      setPreviewError(mergedRes.error);
      return;
    }
    setPreviewing(true);
    try {
      const res = await request<Paginated<AdminUserListItem>>(buildAudiencePreviewPath(mergedRes.merged));
      setPreview({
        template,
        merged: mergedRes.merged,
        targetFilter,
        audienceCount: res.total,
      });
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      if (isApiError(error) && error.code === 'FEATURE_DISABLED') {
        setPreviewError(
          '受众人数预览使用等级筛选（受 v05.crm 门禁）失败：请开启 v05.crm 或去掉等级筛选后再派发。',
        );
      } else {
        setPreviewError(errorText(error));
      }
    } finally {
      setPreviewing(false);
    }
  };

  const confirmDispatch = async () => {
    if (!preview || !writable || busyRef.current) return;
    busyRef.current = true;
    setDispatching(true);
    setDialogError('');
    try {
      const body: {
        templateCode: string;
        idempotencyKey: string;
        targetFilter?: MessageAudienceFilter;
      } = {
        templateCode: preview.template.code,
        idempotencyKey,
      };
      if (Object.keys(preview.targetFilter).length > 0) body.targetFilter = preview.targetFilter;
      const res = await request<DispatchNotificationResponse>(API_PATHS.adminNotificationDispatch, {
        method: 'POST',
        body,
      });
      setDispatchResult(res.dispatch);
      setNotice(
        `派发完成：匹配 ${res.dispatch.total} 人，实际写入 ${res.dispatch.enqueuedCount} 条，跳过 ${res.dispatch.skippedCount} 人（未开启通知或超过单批上限）。`,
      );
      toast('站内消息已派发', 'success');
      setPreview(null);
      setIdempotencyKey(newIdempotencyKey());
      setTargetMin('');
      setTargetMax('');
    } catch (error) {
      if (isApiError(error) && error.status === 401) {
        setPreview(null);
        return;
      }
      setDialogError(errorText(error));
    } finally {
      busyRef.current = false;
      setDispatching(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="消息派发"
        description="按模板向满足条件的站内用户写入 notifications（仅站内通知，不发送 Bot 私信）；单批上限 5000 人，同一 idempotencyKey 不会重复派发。"
        actions={
          <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
            <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
            刷新
          </Button>
        }
      />

      {!writable && (
        <p
          data-testid="messages-readonly-notice"
          className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-[13px] text-warning"
        >
          当前账号为只读角色（viewer），可以查看消息模板，但不能创建模板或派发消息。
        </p>
      )}

      {notice && (
        <p role="status" className="mb-4 rounded-xl bg-success/10 px-3.5 py-2.5 text-[13px] text-success">
          {notice}
        </p>
      )}
      {actionError && (
        <p role="alert" className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive">
          {actionError}
        </p>
      )}

      {dispatchResult && (
        <Card className="mb-5" data-testid="dispatch-result">
          <CardContent className="space-y-2 p-4.5">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold">
              <Send className="size-4 text-primary" aria-hidden="true" />
              最近一次派发结果（真实计数）
            </h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-xl border border-border/70 bg-secondary/35 p-3">
                <div className="text-[12px] text-muted-foreground">模板</div>
                <div className="mt-1 font-mono text-[13px] font-semibold">{dispatchResult.templateCode}</div>
              </div>
              <div className="rounded-xl border border-border/70 bg-secondary/35 p-3" data-testid="dispatch-total">
                <div className="text-[12px] text-muted-foreground">匹配活跃用户</div>
                <div className="mt-1 text-[20px] leading-none font-bold tabular-nums">{dispatchResult.total}</div>
              </div>
              <div className="rounded-xl border border-border/70 bg-secondary/35 p-3" data-testid="dispatch-enqueued">
                <div className="text-[12px] text-muted-foreground">实际写入通知</div>
                <div className="mt-1 text-[20px] leading-none font-bold tabular-nums">{dispatchResult.enqueuedCount}</div>
              </div>
              <div className="rounded-xl border border-border/70 bg-secondary/35 p-3" data-testid="dispatch-skipped">
                <div className="text-[12px] text-muted-foreground">跳过（未开启通知 / 超上限）</div>
                <div className="mt-1 text-[20px] leading-none font-bold tabular-nums">{dispatchResult.skippedCount}</div>
              </div>
            </div>
            <p className="text-[12px] text-muted-foreground">
              幂等 key：<span className="font-mono">{dispatchResult.idempotencyKey}</span> · 派发时间{' '}
              {formatDateTime(dispatchResult.createdAt, 'zh')}
            </p>
          </CardContent>
        </Card>
      )}

      {writable && (
        <Card className="mb-5">
          <CardContent className="space-y-4 p-4.5">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold">
              <Plus className="size-4 text-primary" aria-hidden="true" />
              新建消息模板
            </h2>
            <form onSubmit={(event) => void handleCreateTemplate(event)} noValidate className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="template-code">模板编码 code</Label>
                  <Input
                    id="template-code"
                    data-testid="template-code-input"
                    maxLength={64}
                    placeholder="小写字母 / 数字 / 下划线，如 campaign_launch"
                    disabled={creating}
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="template-title-key">标题 key</Label>
                  <Input
                    id="template-title-key"
                    data-testid="template-title-key-input"
                    maxLength={128}
                    placeholder="如 notifications.campaignLaunchTitle"
                    disabled={creating}
                    value={titleKey}
                    onChange={(event) => setTitleKey(event.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="template-body">模板正文（纯文本 1–2000 字）</Label>
                <Textarea
                  id="template-body"
                  data-testid="template-body-input"
                  rows={3}
                  maxLength={TEMPLATE_BODY_MAX}
                  disabled={creating}
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3 md:w-1/2">
                <div className="space-y-1.5">
                  <Label htmlFor="template-min-level">受众最低等级（可选）</Label>
                  <Input
                    id="template-min-level"
                    type="number"
                    min={1}
                    max={1000}
                    disabled={creating}
                    value={audienceMin}
                    onChange={(event) => setAudienceMin(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="template-max-level">受众最高等级（可选）</Label>
                  <Input
                    id="template-max-level"
                    type="number"
                    min={1}
                    max={1000}
                    disabled={creating}
                    value={audienceMax}
                    onChange={(event) => setAudienceMax(event.target.value)}
                  />
                </div>
              </div>
              {formError && (
                <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                  {formError}
                </p>
              )}
              <Button type="submit" size="sm" disabled={creating} data-testid="template-submit">
                <Plus aria-hidden="true" />
                {creating ? '创建中…' : '创建模板'}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {loading && !templates ? (
        <Card className="mb-5">
          <TableSkeleton rows={3} cols={4} />
        </Card>
      ) : errorCode ? (
        <ErrorState
          code={errorCode}
          title={errorCode === 'FEATURE_DISABLED' ? '消息派发未开启' : undefined}
          onRetry={() => void load()}
        />
      ) : (
        <Card className="mb-5 overflow-hidden">
          <div className="border-b border-border/70 px-4 py-3">
            <h2 className="text-[14px] font-semibold">消息模板（{templates?.length ?? 0}）</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[13px]" data-testid="templates-table">
              <thead>
                <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                  <th className="px-4 py-3 font-medium">模板编码</th>
                  <th className="px-4 py-3 font-medium">标题 key</th>
                  <th className="px-4 py-3 font-medium">正文（纯文本）</th>
                  <th className="px-4 py-3 font-medium">受众筛选</th>
                  <th className="px-4 py-3 font-medium">创建时间</th>
                </tr>
              </thead>
              <tbody>
                {templates && templates.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-[13px] text-muted-foreground">
                      暂无消息模板{writable ? '，请在上方表单创建' : ''}
                    </td>
                  </tr>
                )}
                {templates?.map((item) => (
                  <tr
                    key={item.code}
                    data-testid={`template-row-${item.code}`}
                    className="border-b border-border/50 last:border-0 hover:bg-secondary/25"
                  >
                    <td className="px-4 py-3">
                      <Badge variant="outline" className="font-mono">
                        {item.code}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 font-mono text-[12px] break-all">{item.titleKey}</td>
                    <td className="max-w-[320px] px-4 py-3 text-[12.5px] break-words whitespace-pre-wrap">
                      {item.body}
                    </td>
                    <td className="px-4 py-3 text-[12.5px]">
                      {describeAudienceFilter(item.audienceFilter ?? {})}
                    </td>
                    <td className="px-4 py-3 text-[12px] whitespace-nowrap text-muted-foreground">
                      {formatDateTime(item.createdAt, 'zh')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {writable && (
        <Card>
          <CardContent className="space-y-4 p-4.5">
            <h2 className="flex items-center gap-2 text-[14px] font-semibold">
              <Send className="size-4 text-primary" aria-hidden="true" />
              派发站内消息
            </h2>
            <div className="flex items-start gap-2 rounded-xl border border-border/70 bg-secondary/35 px-3.5 py-2.5 text-[12px] leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span>
                推送严格尊重用户的通知开关 notify_opt_in：仅向已开启站内通知的活跃用户写入 notifications，未开启的用户会被跳过并计入 skippedCount；单批上限 {MAX_DISPATCH_RECIPIENTS} 人，不会发送 Bot 私信。派发前会先预览匹配的受众人数并要求二次确认。
              </span>
            </div>

            <form onSubmit={(event) => void handlePreview(event)} noValidate className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="dispatch-template">消息模板</Label>
                  <select
                    id="dispatch-template"
                    data-testid="dispatch-template-select"
                    value={selectedCode}
                    disabled={!templates || templates.length === 0 || previewing}
                    onChange={(event) => setSelectedCode(event.target.value)}
                    className="h-11 w-full rounded-xl border border-input bg-card px-3 text-[14px] text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"
                  >
                    {(templates?.length ?? 0) === 0 && <option value="">暂无可用模板</option>}
                    {templates?.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.code} · {item.titleKey}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dispatch-idempotency">幂等 key（同一 key 不会重复派发）</Label>
                  <div className="flex gap-2">
                    <Input
                      id="dispatch-idempotency"
                      data-testid="dispatch-idempotency-input"
                      className="font-mono text-[12px]"
                      value={idempotencyKey}
                      readOnly
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-11 shrink-0"
                      disabled={previewing || dispatching}
                      onClick={() => setIdempotencyKey(newIdempotencyKey())}
                    >
                      重新生成
                    </Button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dispatch-target-min">目标最低等级（可选，与模板筛选合并）</Label>
                  <Input
                    id="dispatch-target-min"
                    type="number"
                    min={1}
                    max={1000}
                    disabled={previewing}
                    value={targetMin}
                    onChange={(event) => setTargetMin(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dispatch-target-max">目标最高等级（可选，与模板筛选合并）</Label>
                  <Input
                    id="dispatch-target-max"
                    type="number"
                    min={1}
                    max={1000}
                    disabled={previewing}
                    value={targetMax}
                    onChange={(event) => setTargetMax(event.target.value)}
                  />
                </div>
              </div>

              {previewError && (
                <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                  {previewError}
                </p>
              )}

              <Button
                type="submit"
                size="sm"
                disabled={previewing || !templates || templates.length === 0}
                data-testid="dispatch-preview-button"
              >
                <Send aria-hidden="true" />
                {previewing ? '正在预览受众人数…' : '预览受众人数并派发'}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!dispatching && !open) {
            setPreview(null);
            setDialogError('');
          }
        }}
        title="确认派发站内消息？"
        description={
          preview ? (
            <div className="space-y-2">
              <p>
                模板：<strong className="font-semibold text-foreground">{preview.template.code}</strong> ·{' '}
                {preview.template.titleKey}
              </p>
              <p className="break-words whitespace-pre-wrap">{preview.template.body}</p>
              <p>
                受众筛选：{describeAudienceFilter(preview.merged)}；匹配的活跃用户数{' '}
                <strong className="font-semibold text-foreground" data-testid="preview-audience-count">
                  {preview.audienceCount}
                </strong>{' '}
                人（仅统计 active 用户，实际写入会跳过未开启通知者与超过 {MAX_DISPATCH_RECIPIENTS} 人的部分）。
              </p>
              <p>
                推送尊重用户的通知开关 notify_opt_in：仅向已开启站内通知的用户写入 notifications，未开启者会被跳过并计入 skippedCount。
              </p>
              <p>
                幂等 key：<span className="font-mono" data-testid="preview-idempotency-key">{idempotencyKey}</span>
                （重复提交同一 key 将返回冲突且不会重复发送）。
              </p>
              <p>确认后将立即写入站内通知，并记录审计日志。</p>
            </div>
          ) : null
        }
        confirmLabel={dispatching ? '派发中…' : '确认派发'}
        loading={dispatching}
        error={dialogError || null}
        onConfirm={() => void confirmDispatch()}
      />
    </div>
  );
}
