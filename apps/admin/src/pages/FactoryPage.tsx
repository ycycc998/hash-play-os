import * as React from 'react';
import {
  API_PATHS,
  FACTORY_TEMPLATE_TYPES,
  type AdminGameFactoryDraftItem,
  type AdminGameFactoryDraftResponse,
  type AdminGameFactoryDraftsResponse,
  type AdminGameFactoryPublishResponse,
  type FactoryTemplateType,
} from '@hash-play/shared-types';
import { FlaskConical, RefreshCw, Rocket, ShieldCheck } from 'lucide-react';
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
import {
  FACTORY_STATUS_BADGE,
  FACTORY_STATUS_LABELS,
  FACTORY_TEMPLATE_LABELS,
  adminFactoryDraftPublishPath,
  adminFactoryDraftValidatePath,
  parseFactoryRanges,
} from '@admin/lib/v10';
import { canManageFeatures, canWrite, cn, formatDateTime } from '@admin/lib/utils';

function splitTokens(raw: string): string[] {
  return raw
    .split(/[,，\n]/)
    .map((value) => value.trim())
    .filter(Boolean);
}

function splitNumbers(raw: string): number[] {
  return splitTokens(raw).map((value) => Number(value));
}

function optText(raw: string): string | undefined {
  const trimmed = raw.trim();
  return trimmed ? trimmed : undefined;
}

function optInt(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return Number(trimmed);
}

/** V1.0 M4-F09：后台游戏工厂配置器（受 v10.factory 门禁；仅结构化白名单模板字段，无脚本输入框）。 */
export function FactoryPage() {
  const flags = useAdminFeatureFlags();
  const enabled = flags.enabled('v10.factory');
  if (flags.loading && !enabled) return <FeatureLoadingCard />;
  if (!enabled) return <FeatureDisabledCard title="游戏工厂" flagKey="v10.factory" />;
  return <FactoryPageInner />;
}

function FactoryPageInner() {
  const { request, admin } = useAdminAuth();
  const { toast } = useToast();
  const writable = canWrite(admin?.role);
  const canPublish = canManageFeatures(admin?.role);

  const [drafts, setDrafts] = React.useState<AdminGameFactoryDraftItem[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const [gameCode, setGameCode] = React.useState('');
  const [templateType, setTemplateType] = React.useState<FactoryTemplateType>('mod_bucket');
  const [modulus, setModulus] = React.useState('4');
  const [optionsText, setOptionsText] = React.useState('');
  const [boundariesText, setBoundariesText] = React.useState('');
  const [sectorsText, setSectorsText] = React.useState('');
  const [rangesText, setRangesText] = React.useState('');
  const [nameKey, setNameKey] = React.useState('');
  const [summaryKey, setSummaryKey] = React.useState('');
  const [sortOrder, setSortOrder] = React.useState('100');
  const [version, setVersion] = React.useState('1');
  const [pendingPublish, setPendingPublish] = React.useState<AdminGameFactoryDraftItem | null>(null);
  const [publishedModule, setPublishedModule] = React.useState<AdminGameFactoryPublishResponse['module'] | null>(null);

  const busyRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    try {
      const res = await request<AdminGameFactoryDraftsResponse>(API_PATHS.adminFactoryDrafts);
      if (seq !== seqRef.current) return;
      setDrafts(res.items);
    } catch (error) {
      if (seq !== seqRef.current) return;
      if (isApiError(error) && error.status === 401) return;
      setDrafts(null);
      setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [request]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const buildParams = (): Record<string, unknown> => {
    const params: Record<string, unknown> = {};
    if (templateType === 'mod_bucket') {
      params.modulus = optInt(modulus);
      params.options = splitTokens(optionsText);
    } else if (templateType === 'range_split') {
      params.boundaries = splitNumbers(boundariesText);
      params.options = splitTokens(optionsText);
    } else if (templateType === 'wheel_sector') {
      params.sectors = splitTokens(sectorsText);
    } else if (templateType === 'range_split_multi') {
      params.options = splitTokens(optionsText);
      params.ranges = parseFactoryRanges(rangesText);
    } else {
      params.options = splitTokens(optionsText);
    }
    const nk = optText(nameKey);
    const sk = optText(summaryKey);
    const so = optInt(sortOrder);
    const ver = optInt(version);
    if (nk) params.nameKey = nk;
    if (sk) params.summaryKey = sk;
    if (so !== undefined) params.sortOrder = so;
    if (ver !== undefined) params.version = ver;
    return params;
  };

  const submitCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!writable || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    setPublishedModule(null);
    try {
      const res = await request<AdminGameFactoryDraftResponse>(API_PATHS.adminFactoryDrafts, {
        method: 'POST',
        body: { gameCode: gameCode.trim(), templateType, params: buildParams() },
      });
      setDrafts((prev) => [res.draft, ...(prev ?? [])]);
      setNotice(`草稿已创建：${res.draft.gameCode}（${FACTORY_TEMPLATE_LABELS[res.draft.templateType]}）`);
      setGameCode('');
      setOptionsText('');
      setBoundariesText('');
      setSectorsText('');
      setRangesText('');
      toast('草稿已创建', 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setActionError(errorText(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const applyDraft = (draft: AdminGameFactoryDraftItem) => {
    setDrafts((prev) => (prev ? prev.map((item) => (item.id === draft.id ? draft : item)) : prev));
  };

  const validateDraft = async (draft: AdminGameFactoryDraftItem) => {
    if (!writable || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    setPublishedModule(null);
    try {
      const res = await request<AdminGameFactoryDraftResponse>(adminFactoryDraftValidatePath(draft.id), {
        method: 'POST',
        body: {},
      });
      applyDraft(res.draft);
      setNotice(`校验通过：${res.draft.gameCode}（1000 样本边界模拟与模板参数校验通过）`);
      toast('草稿已校验', 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setActionError(errorText(error));
      void load();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const confirmPublish = async () => {
    if (!pendingPublish || !canPublish || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const res = await request<AdminGameFactoryPublishResponse>(
        adminFactoryDraftPublishPath(pendingPublish.id),
        { method: 'POST', body: {} },
      );
      applyDraft(res.draft);
      setPublishedModule(res.module);
      setNotice(`已发布模块 ${res.module.code}（规则版本 v${res.module.rulesVersion}，默认停用）`);
      setPendingPublish(null);
      toast('草稿已发布', 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setPendingPublish(null);
      setActionError(errorText(error));
      void load();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const items = drafts ?? [];

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="游戏工厂"
        description="基于白名单模板（模数分桶 / 区间分割 / 扇区转盘 / 正反翻牌）结构化配置规则草稿。禁止脚本输入；校验通过后仅超级管理员可发布，发布生成不可变 game_rule_versions 快照（新模块默认停用）。"
        actions={
          <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
            <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
            刷新
          </Button>
        }
      />

      {!writable && (
        <p
          data-testid="factory-readonly-notice"
          className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-[13px] text-warning"
        >
          当前账号为只读角色（viewer），可以查看工厂草稿，但不能创建、校验或发布。
        </p>
      )}

      {notice && (
        <p role="status" data-testid="factory-notice" className="mb-4 rounded-xl bg-success/10 px-3.5 py-2.5 text-[13px] text-success">
          {notice}
        </p>
      )}
      {actionError && (
        <p role="alert" data-testid="factory-error" className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive">
          {actionError}
        </p>
      )}

      {publishedModule && (
        <Card className="mb-4" data-testid="factory-published-module">
          <CardContent className="space-y-1 p-4 text-[13px]">
            <p className="flex items-center gap-1.5 font-semibold text-success">
              <ShieldCheck className="size-4" aria-hidden="true" />
              已发布模块：{publishedModule.code}
            </p>
            <p className="text-muted-foreground">
              名称：{publishedModule.name} · 规则版本 v{publishedModule.rulesVersion} · 排序 {publishedModule.sortOrder} ·{' '}
              {publishedModule.enabled ? '已启用' : '默认停用'}
            </p>
          </CardContent>
        </Card>
      )}

      {writable && (
        <Card className="mb-5" data-testid="factory-create-card">
          <CardContent className="space-y-4 p-4.5">
            <div className="flex items-center gap-2">
              <FlaskConical className="size-4" aria-hidden="true" />
              <h2 className="text-[15px] font-bold">新建工厂草稿</h2>
            </div>
            <form className="space-y-3" onSubmit={(event) => void submitCreate(event)} noValidate data-testid="factory-create-form">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="factory-game-code">模块编码（小写字母/数字/下划线）</Label>
                  <Input
                    id="factory-game-code"
                    data-testid="factory-game-code"
                    value={gameCode}
                    maxLength={32}
                    disabled={busy}
                    placeholder="例如 factory_coin"
                    onChange={(event) => setGameCode(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="factory-template">模板类型</Label>
                  <select
                    id="factory-template"
                    data-testid="factory-template"
                    value={templateType}
                    disabled={busy}
                    onChange={(event) => setTemplateType(event.target.value as FactoryTemplateType)}
                    className="h-10 w-full rounded-xl border border-input bg-background px-3 text-[13px] font-medium text-foreground"
                  >
                    {FACTORY_TEMPLATE_TYPES.map((value) => (
                      <option key={value} value={value}>
                        {FACTORY_TEMPLATE_LABELS[value]}（{value}）
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {templateType === 'mod_bucket' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="factory-modulus">模数（2–16）</Label>
                    <Input
                      id="factory-modulus"
                      data-testid="factory-modulus"
                      type="number"
                      min={2}
                      max={16}
                      disabled={busy}
                      value={modulus}
                      onChange={(event) => setModulus(event.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="factory-options">分桶选项（逗号分隔，数量须等于模数）</Label>
                    <Input
                      id="factory-options"
                      data-testid="factory-options"
                      disabled={busy}
                      placeholder="even,odd"
                      value={optionsText}
                      onChange={(event) => setOptionsText(event.target.value)}
                    />
                  </div>
                </div>
              )}
              {templateType === 'range_split' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="factory-boundaries">分割点（1–9999 递增，逗号分隔）</Label>
                    <Input
                      id="factory-boundaries"
                      data-testid="factory-boundaries"
                      disabled={busy}
                      placeholder="3000,7000"
                      value={boundariesText}
                      onChange={(event) => setBoundariesText(event.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="factory-options">区间选项（逗号分隔，数量=分割点+1）</Label>
                    <Input
                      id="factory-options"
                      data-testid="factory-options"
                      disabled={busy}
                      placeholder="small,mid,big"
                      value={optionsText}
                      onChange={(event) => setOptionsText(event.target.value)}
                    />
                  </div>
                </div>
              )}
              {templateType === 'wheel_sector' && (
                <div className="space-y-1.5">
                  <Label htmlFor="factory-sectors">扇区选项（2–16 个唯一令牌，逗号分隔）</Label>
                  <Input
                    id="factory-sectors"
                    data-testid="factory-sectors"
                    disabled={busy}
                    placeholder="s0,s1,s2,s3"
                    value={sectorsText}
                    onChange={(event) => setSectorsText(event.target.value)}
                  />
                </div>
              )}
              {templateType === 'coin_flip' && (
                <div className="space-y-1.5">
                  <Label htmlFor="factory-options">正反两面选项（2 个唯一令牌，逗号分隔）</Label>
                  <Input
                    id="factory-options"
                    data-testid="factory-options"
                    disabled={busy}
                    placeholder="heads,tails"
                    value={optionsText}
                    onChange={(event) => setOptionsText(event.target.value)}
                  />
                </div>
              )}
              {templateType === 'range_split_multi' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="factory-options">选项令牌（2–16 个唯一令牌，逗号分隔；每项须至少覆盖一段）</Label>
                    <Input
                      id="factory-options"
                      data-testid="factory-options"
                      disabled={busy}
                      placeholder="low,high"
                      value={optionsText}
                      onChange={(event) => setOptionsText(event.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="factory-ranges">区间段（start-end:option，半开区间 [start,end)，须无重叠无空隙覆盖 0–10000）</Label>
                    <Input
                      id="factory-ranges"
                      data-testid="factory-ranges"
                      disabled={busy}
                      placeholder="0-2000:low, 2000-5000:high, 5000-7000:low, 7000-10000:high"
                      value={rangesText}
                      onChange={(event) => setRangesText(event.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="factory-name-key">名称文案 Key（可选）</Label>
                  <Input
                    id="factory-name-key"
                    data-testid="factory-name-key"
                    disabled={busy}
                    placeholder="games.factory_x.name"
                    value={nameKey}
                    onChange={(event) => setNameKey(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="factory-summary-key">规则文案 Key（可选）</Label>
                  <Input
                    id="factory-summary-key"
                    data-testid="factory-summary-key"
                    disabled={busy}
                    placeholder="games.factory_x.rules"
                    value={summaryKey}
                    onChange={(event) => setSummaryKey(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="factory-sort-order">排序（可选）</Label>
                  <Input
                    id="factory-sort-order"
                    data-testid="factory-sort-order"
                    type="number"
                    disabled={busy}
                    value={sortOrder}
                    onChange={(event) => setSortOrder(event.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="factory-version">规则版本（可选）</Label>
                  <Input
                    id="factory-version"
                    data-testid="factory-version"
                    type="number"
                    min={1}
                    disabled={busy}
                    value={version}
                    onChange={(event) => setVersion(event.target.value)}
                  />
                </div>
              </div>

              <p className="text-[12px] text-muted-foreground">
                仅接受结构化白名单参数；不提供脚本/代码输入框。创建后需先「校验」再由超级管理员「发布」。
              </p>
              <Button type="submit" size="sm" disabled={busy} data-testid="factory-create-submit">
                <FlaskConical aria-hidden="true" />
                {busy ? '提交中…' : '创建草稿'}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {loading && !drafts ? (
        <Card>
          <TableSkeleton rows={4} cols={5} />
        </Card>
      ) : errorCode ? (
        <ErrorState
          code={errorCode}
          title={errorCode === 'FEATURE_DISABLED' ? '游戏工厂未开启' : undefined}
          description={
            errorCode === 'FEATURE_DISABLED'
              ? '功能开关 v10.factory 当前为关闭状态，由超级管理员开启后即可查看。'
              : undefined
          }
          onRetry={() => void load()}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-[13px]" data-testid="factory-table">
              <thead>
                <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                  <th className="px-4 py-3 font-medium">模块编码</th>
                  <th className="px-4 py-3 font-medium">模板</th>
                  <th className="px-4 py-3 font-medium">状态</th>
                  <th className="px-4 py-3 font-medium">参数（纯文本）</th>
                  <th className="px-4 py-3 font-medium">创建时间</th>
                  <th className="px-4 py-3 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 && (
                  <EmptyTable colSpan={6}>
                    <div className="flex flex-col items-center gap-2">
                      <FlaskConical className="size-8 text-muted-foreground/50" aria-hidden="true" />
                      <span>暂无工厂草稿</span>
                    </div>
                  </EmptyTable>
                )}
                {items.map((draft) => (
                  <tr key={draft.id} data-testid={`factory-row-${draft.id}`} className="border-b border-border/50 last:border-0">
                    <td className="px-4 py-3 font-mono text-[12.5px]">{draft.gameCode}</td>
                    <td className="px-4 py-3">{FACTORY_TEMPLATE_LABELS[draft.templateType]}</td>
                    <td className="px-4 py-3">
                      <Badge variant={FACTORY_STATUS_BADGE[draft.status]} data-testid={`factory-status-${draft.id}`}>
                        {FACTORY_STATUS_LABELS[draft.status]}
                      </Badge>
                    </td>
                    <td className="max-w-[320px] px-4 py-3">
                      <span className="line-clamp-2 font-mono text-[11.5px] break-all whitespace-pre-wrap">
                        {JSON.stringify(draft.params)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[12px] whitespace-nowrap text-muted-foreground">
                      {formatDateTime(draft.createdAt, 'zh')}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-2">
                        {writable && draft.status !== 'published' && draft.status !== 'archived' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            data-testid={`factory-validate-${draft.id}`}
                            onClick={() => void validateDraft(draft)}
                          >
                            校验
                          </Button>
                        )}
                        {canPublish && draft.status !== 'published' && draft.status !== 'archived' && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={busy || draft.status !== 'validated'}
                            data-testid={`factory-publish-${draft.id}`}
                            onClick={() => {
                              setActionError('');
                              setPendingPublish(draft);
                            }}
                          >
                            <Rocket aria-hidden="true" />
                            发布
                          </Button>
                        )}
                        {!canPublish && writable && draft.status !== 'published' && draft.status !== 'archived' && (
                          <span className="self-center text-[12px] text-muted-foreground">仅超级管理员可发布</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={pendingPublish !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setPendingPublish(null);
        }}
        title="确认发布该工厂草稿？"
        description={
          pendingPublish
            ? `将把「${pendingPublish.gameCode}」（${FACTORY_TEMPLATE_LABELS[pendingPublish.templateType]}，规则版本 v${String((pendingPublish.params as { version?: unknown }).version ?? 1)}）发布为 game_modules + 不可变 game_rule_versions 快照；新模块默认停用，不会自动开放给用户。`
            : ''
        }
        confirmLabel="确认发布"
        loading={busy}
        error={actionError || null}
        onConfirm={() => void confirmPublish()}
      />
    </div>
  );
}
