import * as React from 'react';
import {
  API_PATHS,
  FEEDBACK_STATUSES,
  SUPPORT_MESSAGE_MAX_LENGTH,
  SUPPORT_TICKET_CATEGORIES,
  SUPPORT_TICKET_PRIORITIES,
  type AdminSupportTicketItem,
  type AdminSupportTicketResponse,
  type AdminSupportTicketsResponse,
  type FeedbackStatus,
  type SupportTicketCategory,
  type SupportTicketPriority,
} from '@hash-play/shared-types';
import { Headset, RefreshCw, Reply, Save, UserCheck } from 'lucide-react';
import { ConfirmDialog } from '@admin/components/ConfirmDialog';
import { FeatureDisabledCard, FeatureLoadingCard } from '@admin/components/FeatureGate';
import { PageHeader } from '@admin/components/PageHeader';
import { Pagination } from '@admin/components/Pagination';
import { EmptyTable, ErrorState, TableSkeleton } from '@admin/components/States';
import { Badge } from '@admin/components/ui/badge';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent } from '@admin/components/ui/card';
import { Label } from '@admin/components/ui/label';
import { Textarea } from '@admin/components/ui/textarea';
import { useToast } from '@admin/components/ui/toast';
import { useAdminAuth } from '@admin/contexts/AdminAuthContext';
import { useAdminFeatureFlags } from '@admin/contexts/AdminFeatureFlagsContext';
import { isApiError } from '@admin/lib/api';
import { errorText } from '@admin/lib/errors';
import {
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_PRIORITY_BADGE,
  SUPPORT_PRIORITY_LABELS,
  SUPPORT_SENDER_LABELS,
  SUPPORT_STATUS_BADGE,
  SUPPORT_STATUS_LABELS,
  adminSupportReplyPath,
  adminSupportTicketPath,
} from '@admin/lib/v10';
import { canWrite, cn, formatDateTime } from '@admin/lib/utils';

const PAGE_SIZE = 20;

function plainTextProblem(raw: string, label: string): string | null {
  const normalized = raw.replace(/\r\n?/g, '\n').trim();
  if (normalized.length < 1) return `请输入${label}`;
  if (normalized.length > SUPPORT_MESSAGE_MAX_LENGTH) return `${label}不能超过 ${SUPPORT_MESSAGE_MAX_LENGTH} 个字符`;
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized)) return `${label}包含控制字符`;
  return null;
}

/** V1.0 M4-F10：后台客服工作台（受 v10.support 门禁；纯文本渲染防 XSS，viewer 只读）。 */
export function SupportPage() {
  const flags = useAdminFeatureFlags();
  const enabled = flags.enabled('v10.support');
  if (flags.loading && !enabled) return <FeatureLoadingCard />;
  if (!enabled) return <FeatureDisabledCard title="客服中心" flagKey="v10.support" />;
  return <SupportPageInner />;
}

function SupportPageInner() {
  const { request, admin } = useAdminAuth();
  const { toast } = useToast();
  const writable = canWrite(admin?.role);

  const [statusFilter, setStatusFilter] = React.useState<FeedbackStatus | ''>('');
  const [priorityFilter, setPriorityFilter] = React.useState<SupportTicketPriority | ''>('');
  const [categoryFilter, setCategoryFilter] = React.useState<SupportTicketCategory | ''>('');
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<AdminSupportTicketsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [replyBody, setReplyBody] = React.useState('');
  const [replyError, setReplyError] = React.useState('');
  const [statusDraft, setStatusDraft] = React.useState<FeedbackStatus>('open');
  const [priorityDraft, setPriorityDraft] = React.useState<SupportTicketPriority>('normal');
  const [categoryDraft, setCategoryDraft] = React.useState<SupportTicketCategory>('general');
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [closeDialog, setCloseDialog] = React.useState(false);

  const busyRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (statusFilter) params.set('status', statusFilter);
    if (priorityFilter) params.set('priority', priorityFilter);
    if (categoryFilter) params.set('category', categoryFilter);
    try {
      const res = await request<AdminSupportTicketsResponse>(
        `${API_PATHS.adminSupportTickets}?${params.toString()}`,
      );
      if (seq !== seqRef.current) return;
      setData(res);
    } catch (error) {
      if (seq !== seqRef.current) return;
      if (isApiError(error) && error.status === 401) return;
      setData(null);
      setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [categoryFilter, page, priorityFilter, request, statusFilter]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const items = data?.items ?? [];
  const selected = items.find((item) => item.id === selectedId) ?? null;

  React.useEffect(() => {
    if (selected) {
      setStatusDraft(selected.status);
      setPriorityDraft(selected.priority);
      setCategoryDraft(selected.category);
      setActionError('');
      setReplyError('');
    }
  }, [selectedId, selected?.status, selected?.priority, selected?.category]);

  const applyTicket = (ticket: AdminSupportTicketItem) => {
    setData((prev) =>
      prev
        ? { ...prev, items: prev.items.map((item) => (item.id === ticket.id ? ticket : item)) }
        : prev,
    );
  };

  const submitReply = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!writable || !selected || busyRef.current) return;
    setReplyError('');
    setActionError('');
    setNotice('');
    const problem = plainTextProblem(replyBody, '回复内容');
    if (problem) {
      setReplyError(problem);
      return;
    }
    const trimmed = replyBody.replace(/\r\n?/g, '\n').trim();
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await request<AdminSupportTicketResponse>(
        adminSupportReplyPath(selected.id),
        { method: 'POST', body: { body: trimmed } },
      );
      applyTicket(res.ticket);
      setReplyBody('');
      setStatusDraft(res.ticket.status);
      setNotice('回复已发送，并向用户写入 support_reply 站内通知');
      toast('回复已发送', 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setActionError(errorText(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const patchTicket = async (body: Record<string, unknown>, successText: string) => {
    if (!writable || !selected || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const res = await request<AdminSupportTicketResponse>(adminSupportTicketPath(selected.id), {
        method: 'PATCH',
        body,
      });
      applyTicket(res.ticket);
      setStatusDraft(res.ticket.status);
      setPriorityDraft(res.ticket.priority);
      setCategoryDraft(res.ticket.category);
      setNotice(successText);
      toast('工单已更新', 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setActionError(errorText(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const saveDraft = () => {
    if (!selected) return;
    const patch: Record<string, unknown> = {};
    if (statusDraft !== selected.status) patch.status = statusDraft;
    if (priorityDraft !== selected.priority) patch.priority = priorityDraft;
    if (categoryDraft !== selected.category) patch.category = categoryDraft;
    if (Object.keys(patch).length === 0) return;
    void patchTicket(patch, `已更新工单（${Object.keys(patch).join('/')}）`);
  };

  const draftDirty =
    !!selected &&
    (statusDraft !== selected.status ||
      priorityDraft !== selected.priority ||
      categoryDraft !== selected.category);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="客服中心"
        description="多轮客服工单：筛选、查看消息、回复用户与更新状态/优先级/分类。回复会写入 support_reply 站内通知；全部内容按纯文本渲染，不解析 HTML。"
        actions={
          <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
            <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
            刷新
          </Button>
        }
      />

      {!writable && (
        <p
          data-testid="support-readonly-notice"
          className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-[13px] text-warning"
        >
          当前账号为只读角色（viewer），可以查看客服工单与消息记录，但不能回复或修改工单。
        </p>
      )}

      {notice && (
        <p role="status" data-testid="support-notice" className="mb-4 rounded-xl bg-success/10 px-3.5 py-2.5 text-[13px] text-success">
          {notice}
        </p>
      )}

      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-2.5 p-3.5">
          <label htmlFor="support-status-filter" className="text-[12.5px] text-muted-foreground">
            状态
          </label>
          <select
            id="support-status-filter"
            data-testid="support-status-filter"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as FeedbackStatus | '');
              setPage(1);
              setSelectedId(null);
            }}
            className="h-10 rounded-xl border border-input bg-background px-3 text-[13px] font-medium text-foreground"
          >
            <option value="">全部状态</option>
            {FEEDBACK_STATUSES.map((value) => (
              <option key={value} value={value}>
                {SUPPORT_STATUS_LABELS[value]}
              </option>
            ))}
          </select>
          <label htmlFor="support-priority-filter" className="text-[12.5px] text-muted-foreground">
            优先级
          </label>
          <select
            id="support-priority-filter"
            data-testid="support-priority-filter"
            value={priorityFilter}
            onChange={(event) => {
              setPriorityFilter(event.target.value as SupportTicketPriority | '');
              setPage(1);
              setSelectedId(null);
            }}
            className="h-10 rounded-xl border border-input bg-background px-3 text-[13px] font-medium text-foreground"
          >
            <option value="">全部优先级</option>
            {SUPPORT_TICKET_PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {SUPPORT_PRIORITY_LABELS[value]}
              </option>
            ))}
          </select>
          <label htmlFor="support-category-filter" className="text-[12.5px] text-muted-foreground">
            分类
          </label>
          <select
            id="support-category-filter"
            data-testid="support-category-filter"
            value={categoryFilter}
            onChange={(event) => {
              setCategoryFilter(event.target.value as SupportTicketCategory | '');
              setPage(1);
              setSelectedId(null);
            }}
            className="h-10 rounded-xl border border-input bg-background px-3 text-[13px] font-medium text-foreground"
          >
            <option value="">全部分类</option>
            {SUPPORT_TICKET_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {SUPPORT_CATEGORY_LABELS[value]}
              </option>
            ))}
          </select>
          {data && !errorCode && (
            <span className="ml-auto rounded-full bg-secondary px-3 py-1 text-[12px] font-medium text-secondary-foreground">
              共 {data.total} 条
            </span>
          )}
        </div>
      </Card>

      {loading && !data ? (
        <Card>
          <TableSkeleton rows={5} cols={6} />
        </Card>
      ) : errorCode ? (
        <ErrorState
          code={errorCode}
          title={errorCode === 'FEATURE_DISABLED' ? '客服中心未开启' : undefined}
          description={
            errorCode === 'FEATURE_DISABLED'
              ? '功能开关 v10.support 当前为关闭状态，由超级管理员开启后即可查看。'
              : undefined
          }
          onRetry={() => void load()}
        />
      ) : (
        <>
          <Card className="mb-5 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-[13px]" data-testid="support-table">
                <thead>
                  <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                    <th className="px-4 py-3 font-medium">用户</th>
                    <th className="px-4 py-3 font-medium">首条消息（纯文本）</th>
                    <th className="px-4 py-3 font-medium">分类</th>
                    <th className="px-4 py-3 font-medium">优先级</th>
                    <th className="px-4 py-3 font-medium">状态</th>
                    <th className="px-4 py-3 text-right font-medium">消息数</th>
                    <th className="px-4 py-3 font-medium">更新时间</th>
                    <th className="px-4 py-3 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 && (
                    <EmptyTable colSpan={8}>
                      <div className="flex flex-col items-center gap-2">
                        <Headset className="size-8 text-muted-foreground/50" aria-hidden="true" />
                        <span>暂无客服工单</span>
                      </div>
                    </EmptyTable>
                  )}
                  {items.map((ticket) => (
                    <tr
                      key={ticket.id}
                      data-testid={`support-row-${ticket.id}`}
                      className={cn(
                        'border-b border-border/50 last:border-0 hover:bg-secondary/25',
                        selectedId === ticket.id && 'bg-secondary/40',
                      )}
                    >
                      <td className="px-4 py-3 font-medium">{ticket.userDisplayName}</td>
                      <td className="max-w-[320px] px-4 py-3">
                        <span className="line-clamp-2 break-words whitespace-pre-wrap">{ticket.body}</span>
                      </td>
                      <td className="px-4 py-3">{SUPPORT_CATEGORY_LABELS[ticket.category]}</td>
                      <td className="px-4 py-3">
                        <Badge variant={SUPPORT_PRIORITY_BADGE[ticket.priority]}>
                          {SUPPORT_PRIORITY_LABELS[ticket.priority]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={SUPPORT_STATUS_BADGE[ticket.status]} data-testid={`support-row-status-${ticket.id}`}>
                          {SUPPORT_STATUS_LABELS[ticket.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{ticket.messages.length}</td>
                      <td className="px-4 py-3 text-[12px] whitespace-nowrap text-muted-foreground">
                        {formatDateTime(ticket.updatedAt, 'zh')}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          data-testid={`support-view-${ticket.id}`}
                          onClick={() => {
                            setSelectedId(ticket.id);
                            setReplyBody('');
                            setReplyError('');
                            setActionError('');
                            setNotice('');
                            setCloseDialog(false);
                          }}
                        >
                          查看详情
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
                onPageChange={(next) => {
                  setPage(next);
                  setSelectedId(null);
                }}
              />
            )}
          </Card>

          {selected && (
            <Card data-testid="support-detail" className="mb-5">
              <CardContent className="space-y-4 p-4.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-bold">工单详情</h2>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">
                      用户：{selected.userDisplayName} · 提交于 {formatDateTime(selected.createdAt, 'zh')} · 更新于{' '}
                      {formatDateTime(selected.updatedAt, 'zh')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={SUPPORT_STATUS_BADGE[selected.status]} data-testid="support-detail-status">
                      {SUPPORT_STATUS_LABELS[selected.status]}
                    </Badge>
                    {selected.rating !== null && (
                      <Badge variant="secondary" data-testid="support-detail-rating">
                        用户评价 {selected.rating} / 5
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="space-y-2" data-testid="support-messages">
                  <h3 className="text-[13px] font-semibold">消息记录（{selected.messages.length}）</h3>
                  {selected.messages.length === 0 && (
                    <p className="text-[12.5px] text-muted-foreground">暂无消息记录</p>
                  )}
                  {selected.messages.map((message) => (
                    <div
                      key={message.id}
                      data-testid={`support-message-${message.id}`}
                      className={
                        message.senderType === 'admin'
                          ? 'rounded-xl border border-primary/20 bg-accent/50 px-3.5 py-2.5'
                          : 'rounded-xl border border-border/70 bg-secondary/35 px-3.5 py-2.5'
                      }
                    >
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
                        <span className="font-medium">{SUPPORT_SENDER_LABELS[message.senderType]}</span>
                        <span>{formatDateTime(message.createdAt, 'zh')}</span>
                      </div>
                      <p className="text-[13px] leading-relaxed break-words whitespace-pre-wrap">{message.body}</p>
                    </div>
                  ))}
                </div>

                {actionError && (
                  <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                    {actionError}
                  </p>
                )}

                {writable ? (
                  <>
                    {selected.status === 'closed' ? (
                      <p className="rounded-xl bg-secondary/60 px-3.5 py-2.5 text-[12.5px] text-muted-foreground">
                        该工单已关闭，无法继续回复或追加消息；如需跟进请让用户提交新工单。
                      </p>
                    ) : (
                      <form onSubmit={(event) => void submitReply(event)} noValidate className="space-y-2">
                        <Label htmlFor="support-reply">回复用户（纯文本 1–1000 字）</Label>
                        <Textarea
                          id="support-reply"
                          data-testid="support-reply-input"
                          rows={3}
                          maxLength={SUPPORT_MESSAGE_MAX_LENGTH}
                          disabled={busy}
                          placeholder="输入纯文本回复；提交后会向用户写入 support_reply 站内通知"
                          value={replyBody}
                          onChange={(event) => {
                            setReplyBody(event.target.value);
                            if (replyError) setReplyError('');
                          }}
                        />
                        <div className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
                          <span>回复会触发用户的 support_reply 站内通知（豁免营销通知开关）。</span>
                          <span className="shrink-0 tabular-nums">
                            {replyBody.length}/{SUPPORT_MESSAGE_MAX_LENGTH}
                          </span>
                        </div>
                        {replyError && (
                          <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                            {replyError}
                          </p>
                        )}
                        <Button type="submit" size="sm" disabled={busy} data-testid="support-reply-submit">
                          <Reply aria-hidden="true" />
                          {busy ? '提交中…' : '发送回复'}
                        </Button>
                      </form>
                    )}

                    <div className="flex flex-wrap items-end gap-3 border-t border-border/60 pt-3.5">
                      <div className="space-y-1.5">
                        <Label htmlFor="support-status-select">状态</Label>
                        <select
                          id="support-status-select"
                          data-testid="support-status-select"
                          value={statusDraft}
                          disabled={busy}
                          onChange={(event) => setStatusDraft(event.target.value as FeedbackStatus)}
                          className="h-9 rounded-lg border border-input bg-card px-2.5 text-[13px]"
                        >
                          {FEEDBACK_STATUSES.map((value) => (
                            <option key={value} value={value}>
                              {SUPPORT_STATUS_LABELS[value]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="support-priority-select">优先级</Label>
                        <select
                          id="support-priority-select"
                          data-testid="support-priority-select"
                          value={priorityDraft}
                          disabled={busy}
                          onChange={(event) => setPriorityDraft(event.target.value as SupportTicketPriority)}
                          className="h-9 rounded-lg border border-input bg-card px-2.5 text-[13px]"
                        >
                          {SUPPORT_TICKET_PRIORITIES.map((value) => (
                            <option key={value} value={value}>
                              {SUPPORT_PRIORITY_LABELS[value]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="support-category-select">分类</Label>
                        <select
                          id="support-category-select"
                          data-testid="support-category-select"
                          value={categoryDraft}
                          disabled={busy}
                          onChange={(event) => setCategoryDraft(event.target.value as SupportTicketCategory)}
                          className="h-9 rounded-lg border border-input bg-card px-2.5 text-[13px]"
                        >
                          {SUPPORT_TICKET_CATEGORIES.map((value) => (
                            <option key={value} value={value}>
                              {SUPPORT_CATEGORY_LABELS[value]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy || !draftDirty}
                        data-testid="support-save-ticket"
                        onClick={() => {
                          if (statusDraft === 'closed' && selected.status !== 'closed') {
                            setCloseDialog(true);
                            return;
                          }
                          saveDraft();
                        }}
                      >
                        <Save aria-hidden="true" />
                        保存变更
                      </Button>
                      {admin?.id && selected.assignedAdminId !== admin.id && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          data-testid="support-assign-me"
                          onClick={() =>
                            void patchTicket({ assignedAdminId: admin.id }, '已将工单分配给我')
                          }
                        >
                          <UserCheck aria-hidden="true" />
                          分配给我
                        </Button>
                      )}
                      {selected.assignedAdminId && (
                        <span className="text-[12px] text-muted-foreground" data-testid="support-assigned">
                          已分派管理员：{selected.assignedAdminId === admin?.id ? '我' : selected.assignedAdminId}
                        </span>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-[12.5px] text-muted-foreground">只读角色不可回复或修改工单。</p>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}

      <ConfirmDialog
        open={closeDialog}
        onOpenChange={setCloseDialog}
        title="确认关闭该工单？"
        description="关闭后用户与客服均无法继续追加消息（409 TICKET_CLOSED），用户仍可进行满意度评价。"
        confirmLabel="确认关闭"
        loading={busy}
        onConfirm={() => {
          setCloseDialog(false);
          if (!selected) return;
          const patch: Record<string, unknown> = { status: 'closed' };
          if (priorityDraft !== selected.priority) patch.priority = priorityDraft;
          if (categoryDraft !== selected.category) patch.category = categoryDraft;
          void patchTicket(patch, '已将工单状态更新为「已关闭」');
        }}
      />
    </div>
  );
}
