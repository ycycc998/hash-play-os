import * as React from 'react';
import {
  API_PATHS,
  SEASON_CODE_REGEX,
  SEASON_LIMITS,
  SEASON_METRICS,
  SEASON_TASK_CODE_REGEX,
  type AdminSeasonItem,
  type AdminSeasonResponse,
  type AdminSeasonTaskInput,
  type AdminSeasonsResponse,
  type CreateAdminSeasonRequest,
  type SeasonMetric,
  type SeasonStatus,
  type UpdateAdminSeasonRequest,
} from '@hash-play/shared-types';
import { CalendarRange, Flag, Pencil, Plus, RefreshCw, Rocket, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { FeatureDisabledCard, FeatureLoadingCard } from '@admin/components/FeatureGate';
import { PageHeader } from '@admin/components/PageHeader';
import { Pagination } from '@admin/components/Pagination';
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
  SEASON_EFFECTIVE_STATUS_LABELS,
  SEASON_METRIC_LABELS,
  SEASON_STATUS_BADGE,
  SEASON_STATUS_LABELS,
  adminSeasonEndPath,
  adminSeasonPath,
  adminSeasonPublishPath,
  formatUtc7DateTime,
  fromUtc7InputValue,
  seasonDurationDays,
  toUtc7InputValue,
} from '@admin/lib/v11';
import { canWrite, cn } from '@admin/lib/utils';

const SEASONS_FLAG = 'v11.seasons';
const PAGE_SIZE = 20;

interface TaskDraft {
  code: string;
  metric: SeasonMetric;
  target: string;
  rewardHp: string;
  rewardXp: string;
  sortOrder: string;
}

interface SeasonFormState {
  code: string;
  name: string;
  startsAt: string;
  endsAt: string;
  tasks: TaskDraft[];
}

function emptyTask(): TaskDraft {
  return { code: '', metric: 'game_rounds', target: '', rewardHp: '', rewardXp: '', sortOrder: '' };
}

function emptyForm(): SeasonFormState {
  return { code: '', name: '', startsAt: '', endsAt: '', tasks: [emptyTask()] };
}

function formFromSeason(season: AdminSeasonItem): SeasonFormState {
  return {
    code: season.code,
    name: season.name,
    startsAt: toUtc7InputValue(season.startsAt),
    endsAt: toUtc7InputValue(season.endsAt),
    tasks: season.tasks.map((task) => ({
      code: task.code,
      metric: task.metric,
      target: String(task.target),
      rewardHp: String(task.rewardHp),
      rewardXp: String(task.rewardXp),
      sortOrder: String(task.sortOrder),
    })),
  };
}

function parseInteger(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

function buildTasks(
  drafts: TaskDraft[],
): { ok: true; tasks: AdminSeasonTaskInput[] } | { ok: false; error: string } {
  if (drafts.length < SEASON_LIMITS.minTasks || drafts.length > SEASON_LIMITS.maxTasks) {
    return { ok: false, error: `任务数量需为 ${SEASON_LIMITS.minTasks}–${SEASON_LIMITS.maxTasks} 个` };
  }
  const seen = new Set<string>();
  const tasks: AdminSeasonTaskInput[] = [];
  for (let index = 0; index < drafts.length; index += 1) {
    const draft = drafts[index]!;
    const code = draft.code.trim();
    if (!SEASON_TASK_CODE_REGEX.test(code)) {
      return { ok: false, error: `第 ${index + 1} 个任务编码需为 2–64 位小写字母、数字或下划线` };
    }
    if (seen.has(code)) return { ok: false, error: `任务编码重复：${code}` };
    seen.add(code);
    if (!SEASON_METRICS.includes(draft.metric)) {
      return { ok: false, error: `第 ${index + 1} 个任务指标无效` };
    }
    const target = parseInteger(draft.target);
    if (target === null || target < SEASON_LIMITS.minTarget || target > SEASON_LIMITS.maxTarget) {
      return { ok: false, error: `第 ${index + 1} 个任务目标需为 ${SEASON_LIMITS.minTarget}–${SEASON_LIMITS.maxTarget} 的整数` };
    }
    const rewardHp = parseInteger(draft.rewardHp);
    if (rewardHp === null || rewardHp < SEASON_LIMITS.minRewardHp || rewardHp > SEASON_LIMITS.maxRewardHp) {
      return { ok: false, error: `第 ${index + 1} 个任务 HP 奖励需为 ${SEASON_LIMITS.minRewardHp}–${SEASON_LIMITS.maxRewardHp} 的整数` };
    }
    const rewardXp = parseInteger(draft.rewardXp);
    if (rewardXp === null || rewardXp < SEASON_LIMITS.minRewardXp || rewardXp > SEASON_LIMITS.maxRewardXp) {
      return { ok: false, error: `第 ${index + 1} 个任务 XP 奖励需为 ${SEASON_LIMITS.minRewardXp}–${SEASON_LIMITS.maxRewardXp} 的整数` };
    }
    let sortOrder: number | undefined;
    if (draft.sortOrder.trim() !== '') {
      const parsed = parseInteger(draft.sortOrder);
      if (parsed === null || parsed > 9999) {
        return { ok: false, error: `第 ${index + 1} 个任务排序需为 0–9999 的整数` };
      }
      sortOrder = parsed;
    }
    tasks.push({
      code,
      metric: draft.metric,
      target,
      rewardHp,
      rewardXp,
      ...(sortOrder !== undefined ? { sortOrder } : {}),
    });
  }
  return { ok: true, tasks };
}

/**
 * V1.1 M5-F01：后台赛季管理页 `/admin/seasons`（受 v11.seasons 门禁）。
 * 列表 / 新建 / 编辑草稿 / 发布（二次确认）/ 结束（二次确认）；viewer 只读零写。
 * 全部数值来自真实接口（统计为后端真实聚合），无修改用户积分/账本能力。
 */
export function SeasonsPage() {
  const flags = useAdminFeatureFlags();
  const enabled = flags.enabled(SEASONS_FLAG);
  if (flags.loading && !enabled) return <FeatureLoadingCard />;
  if (!enabled) return <FeatureDisabledCard title="赛季管理" flagKey={SEASONS_FLAG} />;
  return <SeasonsPageInner />;
}

function SeasonsPageInner() {
  const { request, admin } = useAdminAuth();
  const { toast } = useToast();
  const writable = canWrite(admin?.role);

  const [items, setItems] = React.useState<AdminSeasonItem[] | null>(null);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(PAGE_SIZE);
  const [total, setTotal] = React.useState(0);
  const [statusFilter, setStatusFilter] = React.useState<'' | SeasonStatus>('');
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const [form, setForm] = React.useState<SeasonFormState>(() => emptyForm());
  const [editing, setEditing] = React.useState<AdminSeasonItem | null>(null);
  const [pendingPublish, setPendingPublish] = React.useState<AdminSeasonItem | null>(null);
  const [pendingEnd, setPendingEnd] = React.useState<AdminSeasonItem | null>(null);

  const seqRef = React.useRef(0);
  const busyRef = React.useRef(false);

  const load = React.useCallback(async (): Promise<void> => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    params.set('page', String(page));
    params.set('pageSize', String(PAGE_SIZE));
    try {
      const res = await request<AdminSeasonsResponse>(`${API_PATHS.adminSeasons}?${params.toString()}`);
      if (seq !== seqRef.current) return;
      setItems(res.items);
      setTotal(res.total);
      setPageSize(res.pageSize || PAGE_SIZE);
    } catch (error) {
      if (seq !== seqRef.current) return;
      if (isApiError(error) && error.status === 401) return;
      setItems(null);
      setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [request, statusFilter, page]);

  React.useEffect(() => {
    void load();
    return () => {
      seqRef.current += 1;
    };
  }, [load]);

  const applySeason = (updated: AdminSeasonItem) => {
    setItems((prev) => (prev ? prev.map((item) => (item.id === updated.id ? updated : item)) : prev));
  };

  const updateTask = (index: number, patch: Partial<TaskDraft>) => {
    setForm((prev) => ({
      ...prev,
      tasks: prev.tasks.map((task, i) => (i === index ? { ...task, ...patch } : task)),
    }));
  };

  const addTask = () => {
    setForm((prev) =>
      prev.tasks.length >= SEASON_LIMITS.maxTasks
        ? prev
        : { ...prev, tasks: [...prev.tasks, emptyTask()] },
    );
  };

  const removeTask = (index: number) => {
    setForm((prev) =>
      prev.tasks.length <= SEASON_LIMITS.minTasks
        ? prev
        : { ...prev, tasks: prev.tasks.filter((_, i) => i !== index) },
    );
  };

  const resetForm = () => {
    setForm(emptyForm());
    setEditing(null);
  };

  const submitForm = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!writable || busyRef.current) return;
    setActionError('');
    setNotice('');
    const name = form.name.trim();
    if (name.length < 1 || name.length > 64) {
      setActionError('赛季名称需为 1–64 个字符');
      return;
    }
    const code = form.code.trim();
    if (!editing && code && !SEASON_CODE_REGEX.test(code)) {
      setActionError('赛季编码需为 2–32 位小写字母、数字或下划线');
      return;
    }
    const startsAt = fromUtc7InputValue(form.startsAt);
    const endsAt = fromUtc7InputValue(form.endsAt);
    if (!startsAt || !endsAt) {
      setActionError('请填写有效的开始与结束时间（UTC+7）');
      return;
    }
    const duration = seasonDurationDays(startsAt, endsAt);
    if (duration === null) {
      setActionError('结束时间必须晚于开始时间');
      return;
    }
    if (duration < SEASON_LIMITS.minDurationDays || duration > SEASON_LIMITS.maxDurationDays) {
      setActionError(`赛季时长需为 ${SEASON_LIMITS.minDurationDays}–${SEASON_LIMITS.maxDurationDays} 天`);
      return;
    }
    const built = buildTasks(form.tasks);
    if (!built.ok) {
      setActionError(built.error);
      return;
    }

    busyRef.current = true;
    setBusy(true);
    try {
      if (editing) {
        const body: UpdateAdminSeasonRequest = { name, startsAt, endsAt, tasks: built.tasks };
        const res = await request<AdminSeasonResponse>(adminSeasonPath(editing.id), {
          method: 'PATCH',
          body,
        });
        applySeason(res.season);
        setNotice(`赛季已保存：${res.season.name}（${res.season.code}）`);
        toast('赛季已保存', 'success');
      } else {
        const body: CreateAdminSeasonRequest = { name, startsAt, endsAt, tasks: built.tasks };
        if (code) body.code = code;
        const res = await request<AdminSeasonResponse>(API_PATHS.adminSeasons, {
          method: 'POST',
          body,
        });
        setItems((prev) => (prev ? [res.season, ...prev] : [res.season]));
        setTotal((prev) => prev + 1);
        setNotice(`赛季草稿已创建：${res.season.name}（${res.season.code}）`);
        toast('赛季草稿已创建', 'success');
      }
      resetForm();
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setActionError(errorText(error));
      if (editing) void load();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const startEdit = (season: AdminSeasonItem) => {
    setActionError('');
    setNotice('');
    setEditing(season);
    setForm(formFromSeason(season));
  };

  const confirmPublish = async () => {
    if (!pendingPublish || !writable || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const res = await request<AdminSeasonResponse>(adminSeasonPublishPath(pendingPublish.id), {
        method: 'POST',
        body: {},
      });
      applySeason(res.season);
      setNotice(`已发布赛季：${res.season.name}（${res.season.code}）`);
      setPendingPublish(null);
      toast('赛季已发布', 'success');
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

  const confirmEnd = async () => {
    if (!pendingEnd || !writable || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const res = await request<AdminSeasonResponse>(adminSeasonEndPath(pendingEnd.id), {
        method: 'POST',
        body: {},
      });
      applySeason(res.season);
      setNotice(`已结束赛季：${res.season.name}（${res.season.code}）`);
      setPendingEnd(null);
      toast('赛季已结束', 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setPendingEnd(null);
      setActionError(errorText(error));
      void load();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const list = items ?? [];
  const filters: Array<{ value: '' | SeasonStatus; label: string }> = [
    { value: '', label: '全部' },
    { value: 'draft', label: '草稿' },
    { value: 'active', label: '进行中' },
    { value: 'ended', label: '已结束' },
  ];

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="赛季管理"
        description="免费赛季配置：草稿 → 进行中 → 已结束。固定 HP/XP 奖励，无付费解锁、无排名奖励；后台不能修改用户积分、账本或单局结果。"
        actions={
          <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
            <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
            刷新
          </Button>
        }
      />

      {!writable && (
        <p
          data-testid="seasons-readonly-notice"
          className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-[13px] text-warning"
        >
          当前账号为只读角色（viewer），可以查看赛季列表与真实统计，但不能新建、编辑、发布或结束赛季。
        </p>
      )}
      {notice && (
        <p
          role="status"
          data-testid="seasons-notice"
          className="mb-4 rounded-xl bg-success/10 px-3.5 py-2.5 text-[13px] text-success"
        >
          {notice}
        </p>
      )}
      {actionError && (
        <p
          role="alert"
          data-testid="seasons-error"
          className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
        >
          {actionError}
        </p>
      )}

      {writable && (
        <Card className="mb-5" data-testid="season-form-card">
          <CardContent className="space-y-4 p-4.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarRange className="size-4" aria-hidden="true" />
                <h2 className="text-[15px] font-bold">
                  {editing ? `编辑赛季草稿：${editing.code}` : '新建赛季草稿'}
                </h2>
              </div>
              {editing && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  data-testid="season-cancel-edit"
                  onClick={resetForm}
                >
                  取消编辑
                </Button>
              )}
            </div>
            <form className="space-y-3" onSubmit={(event) => void submitForm(event)} noValidate data-testid="season-form">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="season-name">赛季名称（1–64 字符）</Label>
                  <Input
                    id="season-name"
                    data-testid="season-name"
                    value={form.name}
                    maxLength={64}
                    disabled={busy}
                    placeholder="例如 免费赛季 S1"
                    onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="season-code">赛季编码（可选，小写字母/数字/下划线）</Label>
                  <Input
                    id="season-code"
                    data-testid="season-code"
                    value={form.code}
                    maxLength={32}
                    disabled={busy || editing !== null}
                    placeholder="留空自动生成 v11_xxxxxxxx"
                    onChange={(event) => setForm((prev) => ({ ...prev, code: event.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="season-starts">开始时间（UTC+7）</Label>
                  <Input
                    id="season-starts"
                    data-testid="season-starts"
                    type="datetime-local"
                    disabled={busy}
                    value={form.startsAt}
                    onChange={(event) => setForm((prev) => ({ ...prev, startsAt: event.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="season-ends">结束时间（UTC+7）</Label>
                  <Input
                    id="season-ends"
                    data-testid="season-ends"
                    type="datetime-local"
                    disabled={busy}
                    value={form.endsAt}
                    onChange={(event) => setForm((prev) => ({ ...prev, endsAt: event.target.value }))}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold">
                    赛季任务（{form.tasks.length}/{SEASON_LIMITS.maxTasks}）
                  </h3>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || form.tasks.length >= SEASON_LIMITS.maxTasks}
                    data-testid="season-add-task"
                    onClick={addTask}
                  >
                    <Plus aria-hidden="true" />
                    添加任务
                  </Button>
                </div>
                <div className="space-y-2">
                  {form.tasks.map((task, index) => (
                    <div
                      key={index}
                      data-testid={`season-task-row-${index}`}
                      className="rounded-xl border border-border/70 bg-secondary/25 p-3"
                    >
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
                        <div className="space-y-1">
                          <Label htmlFor={`season-task-code-${index}`}>任务编码</Label>
                          <Input
                            id={`season-task-code-${index}`}
                            data-testid={`season-task-code-${index}`}
                            value={task.code}
                            maxLength={64}
                            disabled={busy}
                            placeholder="s_play_5"
                            onChange={(event) => updateTask(index, { code: event.target.value })}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`season-task-metric-${index}`}>指标</Label>
                          <select
                            id={`season-task-metric-${index}`}
                            data-testid={`season-task-metric-${index}`}
                            value={task.metric}
                            disabled={busy}
                            onChange={(event) =>
                              updateTask(index, { metric: event.target.value as SeasonMetric })
                            }
                            className="h-10 w-full rounded-xl border border-input bg-background px-2 text-[13px] font-medium text-foreground"
                          >
                            {SEASON_METRICS.map((metric) => (
                              <option key={metric} value={metric}>
                                {SEASON_METRIC_LABELS[metric]}（{metric}）
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`season-task-target-${index}`}>目标（1–100）</Label>
                          <Input
                            id={`season-task-target-${index}`}
                            data-testid={`season-task-target-${index}`}
                            type="number"
                            min={SEASON_LIMITS.minTarget}
                            max={SEASON_LIMITS.maxTarget}
                            disabled={busy}
                            value={task.target}
                            onChange={(event) => updateTask(index, { target: event.target.value })}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`season-task-hp-${index}`}>HP 奖励（1–20）</Label>
                          <Input
                            id={`season-task-hp-${index}`}
                            data-testid={`season-task-hp-${index}`}
                            type="number"
                            min={SEASON_LIMITS.minRewardHp}
                            max={SEASON_LIMITS.maxRewardHp}
                            disabled={busy}
                            value={task.rewardHp}
                            onChange={(event) => updateTask(index, { rewardHp: event.target.value })}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`season-task-xp-${index}`}>XP 奖励（1–40）</Label>
                          <Input
                            id={`season-task-xp-${index}`}
                            data-testid={`season-task-xp-${index}`}
                            type="number"
                            min={SEASON_LIMITS.minRewardXp}
                            max={SEASON_LIMITS.maxRewardXp}
                            disabled={busy}
                            value={task.rewardXp}
                            onChange={(event) => updateTask(index, { rewardXp: event.target.value })}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`season-task-sort-${index}`}>排序（可选）</Label>
                          <div className="flex gap-1.5">
                            <Input
                              id={`season-task-sort-${index}`}
                              data-testid={`season-task-sort-${index}`}
                              type="number"
                              min={0}
                              max={9999}
                              disabled={busy}
                              value={task.sortOrder}
                              onChange={(event) => updateTask(index, { sortOrder: event.target.value })}
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              className="shrink-0"
                              aria-label={`移除任务 ${index + 1}`}
                              data-testid={`season-task-remove-${index}`}
                              disabled={busy || form.tasks.length <= SEASON_LIMITS.minTasks}
                              onClick={() => removeTask(index)}
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <p className="text-[12px] leading-relaxed text-muted-foreground">
                周期 3–60 天；同一时间最多 1 个进行中赛季；单任务目标 1–100、HP 奖励 1–20、XP 奖励 1–40；全部为固定娱乐积分，无付费/排名奖励。
              </p>
              <Button type="submit" size="sm" disabled={busy} data-testid="season-submit">
                {editing ? <Pencil aria-hidden="true" /> : <Plus aria-hidden="true" />}
                {busy ? '提交中…' : editing ? '保存修改' : '创建草稿'}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border/70 px-4 py-3" role="group" aria-label="状态筛选">
          {filters.map((filter) => (
            <Button
              key={filter.value || 'all'}
              type="button"
              size="sm"
              variant={statusFilter === filter.value ? 'default' : 'outline'}
              data-testid={`seasons-filter-${filter.value || 'all'}`}
              onClick={() => {
                setStatusFilter(filter.value);
                setPage(1);
              }}
            >
              {filter.label}
            </Button>
          ))}
        </div>

        {loading && !items ? (
          <TableSkeleton rows={4} cols={6} />
        ) : errorCode ? (
          <div className="p-4">
            <ErrorState
              code={errorCode}
              title={errorCode === 'FEATURE_DISABLED' ? '赛季管理未开启' : undefined}
              description={
                errorCode === 'FEATURE_DISABLED'
                  ? '功能开关 v11.seasons 当前为关闭状态，由超级管理员开启后即可查看。'
                  : undefined
              }
              onRetry={() => void load()}
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-[13px]" data-testid="seasons-table">
                <thead>
                  <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                    <th className="px-4 py-3 font-medium">赛季</th>
                    <th className="px-4 py-3 font-medium">状态</th>
                    <th className="px-4 py-3 font-medium">起止时间（UTC+7）</th>
                    <th className="px-4 py-3 font-medium">任务</th>
                    <th className="px-4 py-3 font-medium">真实统计</th>
                    <th className="px-4 py-3 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {list.length === 0 && (
                    <EmptyTable colSpan={6}>
                      <div className="flex flex-col items-center gap-2">
                        <Flag className="size-8 text-muted-foreground/50" aria-hidden="true" />
                        <span>暂无赛季</span>
                      </div>
                    </EmptyTable>
                  )}
                  {list.map((season) => (
                    <tr
                      key={season.id}
                      data-testid={`season-row-${season.id}`}
                      className="border-b border-border/50 last:border-0"
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold break-words">{season.name}</div>
                        <div className="mt-0.5 font-mono text-[11.5px] text-muted-foreground">
                          {season.code}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={SEASON_STATUS_BADGE[season.status]}
                          data-testid={`season-status-${season.id}`}
                        >
                          {SEASON_STATUS_LABELS[season.status]}
                        </Badge>
                        {season.effectiveStatus !== season.status && (
                          <div className="mt-1 text-[11px] text-muted-foreground">
                            实际：{SEASON_EFFECTIVE_STATUS_LABELS[season.effectiveStatus]}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[12px] whitespace-nowrap text-muted-foreground tabular-nums">
                        <div>{formatUtc7DateTime(season.startsAt)}</div>
                        <div>{formatUtc7DateTime(season.endsAt)}</div>
                      </td>
                      <td className="px-4 py-3 tabular-nums">{season.tasks.length}</td>
                      <td className="px-4 py-3 text-[12px] text-muted-foreground tabular-nums">
                        <div>
                          参与 {season.stats.participantCount} 人 · 领取 {season.stats.claimCount} 次
                        </div>
                        <div>
                          +{season.stats.grantedHp} HP · +{season.stats.grantedXp} XP
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {writable ? (
                          <div className="flex flex-wrap justify-end gap-2">
                            {season.status === 'draft' && (
                              <>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={busy}
                                  data-testid={`season-edit-${season.id}`}
                                  onClick={() => startEdit(season)}
                                >
                                  编辑
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  disabled={busy}
                                  data-testid={`season-publish-${season.id}`}
                                  onClick={() => {
                                    setActionError('');
                                    setPendingPublish(season);
                                  }}
                                >
                                  <Rocket aria-hidden="true" />
                                  发布
                                </Button>
                              </>
                            )}
                            {season.status === 'active' && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={busy}
                                data-testid={`season-end-${season.id}`}
                                onClick={() => {
                                  setActionError('');
                                  setPendingEnd(season);
                                }}
                              >
                                结束赛季
                              </Button>
                            )}
                            {season.status === 'ended' && (
                              <span className="text-[12px] text-muted-foreground">只读</span>
                            )}
                          </div>
                        ) : (
                          <div className="text-right text-[12px] text-muted-foreground">只读</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              pageSize={pageSize}
              total={total}
              disabled={loading}
              onPageChange={setPage}
            />
          </>
        )}
      </Card>

      <ConfirmDialog
        open={pendingPublish !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setPendingPublish(null);
        }}
        title="确认发布该赛季？"
        description={
          pendingPublish
            ? `将把「${pendingPublish.name}」（${pendingPublish.code}）发布为进行中赛季，用户端立即可见并可按真实进度领取固定奖励；同一时间只允许 1 个进行中赛季。`
            : ''
        }
        confirmLabel="确认发布"
        loading={busy}
        onConfirm={() => void confirmPublish()}
      />

      <ConfirmDialog
        open={pendingEnd !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setPendingEnd(null);
        }}
        title="确认结束该赛季？"
        description={
          pendingEnd
            ? `将立即结束「${pendingEnd.name}」（${pendingEnd.code}）；结束后用户端只读，不能再领取任何赛季任务奖励。`
            : ''
        }
        confirmLabel="确认结束"
        loading={busy}
        onConfirm={() => void confirmEnd()}
      />
    </div>
  );
}
