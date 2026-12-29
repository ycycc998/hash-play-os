import * as React from 'react';
import {
  API_PATHS,
  FEEDBACK_STATUSES,
  type AdminFeedbackResponse,
  type AdminFeedbackTicketItem,
  type AdminFeedbackTicketResponse,
  type FeedbackStatus,
  type UpdateAdminFeedbackRequest,
} from '@hash-play/shared-types';
import { MessageSquare, RefreshCw, Reply, Send } from 'lucide-react';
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
  FEEDBACK_STATUS_BADGE,
  FEEDBACK_STATUS_LABELS,
  adminFeedbackTicketPath,
} from '@admin/lib/v05';
import { canWrite, cn, formatDateTime } from '@admin/lib/utils';

const PAGE_SIZE = 20;
const REPLY_MAX = 2000;

function plainTextProblem(raw: string): string | null {
  const normalized = raw.replace(/\r\n?/g, '\n').trim();
  if (normalized.length < 1) return '请输入回复内容';
  if (normalized.length > REPLY_MAX) return `回复内容不能超过 ${REPLY_MAX} 个字符`;
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized)) return '回复内容包含控制字符';
  return null;
}

export function FeedbackPage() {
  const flags = useAdminFeatureFlags();
  const enabled = flags.enabled('v05.feedback');
  if (flags.loading && !enabled) return <FeatureLoadingCard />;
  if (!enabled) return <FeatureDisabledCard title="反馈处理" flagKey="v05.feedback" />;
  return <FeedbackPageInner />;
}

function FeedbackPageInner() {
  const { request, admin } = useAdminAuth();
  const { toast } = useToast();
  const writable = canWrite(admin?.role);

  const [statusFilter, setStatusFilter] = React.useState<FeedbackStatus | ''>('');
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<AdminFeedbackResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [replyBody, setReplyBody] = React.useState('');
  const [replyError, setReplyError] = React.useState('');
  const [statusDraft, setStatusDraft] = React.useState<FeedbackStatus>('open');
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  const busyRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorCode(null);
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (statusFilter) params.set('status', statusFilter);
    try {
      const res = await request<AdminFeedbackResponse>(`${API_PATHS.adminFeedback}?${params.toString()}`);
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
  }, [page, request, statusFilter]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const items = data?.items ?? [];
  const selected = items.find((item) => item.id === selectedId) ?? null;

  React.useEffect(() => {
    if (selected) {
      setStatusDraft(selected.status);
      setActionError('');
      setReplyError('');
    }
  }, [selectedId, selected?.status]);

  const applyTicket = (ticket: AdminFeedbackTicketItem) => {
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
    const problem = plainTextProblem(replyBody);
    if (problem) {
      setReplyError(problem);
      return;
    }
    const trimmed = replyBody.replace(/\r\n?/g, '\n').trim();
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await request<AdminFeedbackTicketResponse>(adminFeedbackTicketPath(selected.id), {
        method: 'PATCH',
        body: { reply: trimmed } satisfies UpdateAdminFeedbackRequest,
      });
      applyTicket(res.ticket);
      setReplyBody('');
      setNotice('已回复该反馈，并向用户写入 support_reply 站内通知');
      toast('回复已发送', 'success');
      setStatusDraft(res.ticket.status);
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setActionError(errorText(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const submitStatus = async () => {
    if (!writable || !selected || busyRef.current) return;
    if (statusDraft === selected.status) return;
    setActionError('');
    setNotice('');
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await request<AdminFeedbackTicketResponse>(adminFeedbackTicketPath(selected.id), {
        method: 'PATCH',
        body: { status: statusDraft } satisfies UpdateAdminFeedbackRequest,
      });
      applyTicket(res.ticket);
      setNotice(`已将工单状态更新为「${FEEDBACK_STATUS_LABELS[res.ticket.status]}」`);
      toast('状态已更新', 'success');
    } catch (error) {
      if (isApiError(error) && error.status === 401) return;
      setActionError(errorText(error));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="反馈处理"
        description="查看用户反馈并回复；回复会向工单所有者写入 support_reply 站内通知。反馈与回复仅按纯文本转义展示，不解析任何 HTML。"
        actions={
          <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void load()}>
            <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
            刷新
          </Button>
        }
      />

      {!writable && (
        <p
          data-testid="feedback-readonly-notice"
          className="mb-4 rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-[13px] text-warning"
        >
          当前账号为只读角色（viewer），可以查看反馈工单与回复记录，但不能回复或修改状态。
        </p>
      )}

      {notice && (
        <p role="status" className="mb-4 rounded-xl bg-success/10 px-3.5 py-2.5 text-[13px] text-success">
          {notice}
        </p>
      )}

      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-2.5 p-3.5">
          <label htmlFor="feedback-status-filter" className="text-[12.5px] text-muted-foreground">
            状态筛选
          </label>
          <select
            id="feedback-status-filter"
            data-testid="feedback-status-filter"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value as FeedbackStatus | '');
              setPage(1);
              setSelectedId(null);
            }}
            className="h-10 rounded-xl border border-input bg-background px-3 text-[13px] font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            <option value="">全部状态</option>
            {FEEDBACK_STATUSES.map((status) => (
              <option key={status} value={status}>
                {FEEDBACK_STATUS_LABELS[status]}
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
          <TableSkeleton rows={5} cols={5} />
        </Card>
      ) : errorCode ? (
        <ErrorState
          code={errorCode}
          title={errorCode === 'FEATURE_DISABLED' ? '反馈处理未开启' : undefined}
          description={
            errorCode === 'FEATURE_DISABLED'
              ? '功能开关 v05.feedback 当前为关闭状态，由超级管理员开启后即可查看。'
              : undefined
          }
          onRetry={() => void load()}
        />
      ) : (
        <>
          <Card className="mb-5 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-[13px]" data-testid="feedback-table">
                <thead>
                  <tr className="border-b border-border/70 bg-secondary/35 text-[12px] text-muted-foreground">
                    <th className="px-4 py-3 font-medium">用户</th>
                    <th className="px-4 py-3 font-medium">反馈内容（纯文本）</th>
                    <th className="px-4 py-3 font-medium">状态</th>
                    <th className="px-4 py-3 text-right font-medium">回复数</th>
                    <th className="px-4 py-3 font-medium">提交时间</th>
                    <th className="px-4 py-3 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 && (
                    <EmptyTable colSpan={6}>
                      <div className="flex flex-col items-center gap-2">
                        <MessageSquare className="size-8 text-muted-foreground/50" aria-hidden="true" />
                        <span>{statusFilter ? '没有符合筛选条件的反馈' : '暂无用户反馈'}</span>
                      </div>
                    </EmptyTable>
                  )}
                  {items.map((ticket) => (
                    <tr
                      key={ticket.id}
                      data-testid={`feedback-row-${ticket.id}`}
                      className={cn(
                        'border-b border-border/50 last:border-0 hover:bg-secondary/25',
                        selectedId === ticket.id && 'bg-secondary/40',
                      )}
                    >
                      <td className="px-4 py-3 font-medium">{ticket.userDisplayName}</td>
                      <td className="max-w-[360px] px-4 py-3">
                        <span className="line-clamp-2 break-words whitespace-pre-wrap">{ticket.body}</span>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={FEEDBACK_STATUS_BADGE[ticket.status]} data-testid={`feedback-row-status-${ticket.id}`}>
                          {FEEDBACK_STATUS_LABELS[ticket.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{ticket.replies.length}</td>
                      <td className="px-4 py-3 text-[12px] whitespace-nowrap text-muted-foreground">
                        {formatDateTime(ticket.createdAt, 'zh')}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          data-testid={`feedback-view-${ticket.id}`}
                          onClick={() => {
                            setSelectedId(ticket.id);
                            setReplyBody('');
                            setReplyError('');
                            setActionError('');
                            setNotice('');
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
            <Card data-testid="feedback-detail" className="mb-5">
              <CardContent className="space-y-4 p-4.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-bold">反馈详情</h2>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">
                      用户：{selected.userDisplayName} · 提交于 {formatDateTime(selected.createdAt, 'zh')} · 更新于{' '}
                      {formatDateTime(selected.updatedAt, 'zh')}
                    </p>
                  </div>
                  <Badge variant={FEEDBACK_STATUS_BADGE[selected.status]} data-testid="feedback-detail-status">
                    {FEEDBACK_STATUS_LABELS[selected.status]}
                  </Badge>
                </div>

                {/* 纯文本渲染：不使用 dangerouslySetInnerHTML，React 默认转义 */}
                <div
                  data-testid="feedback-detail-body"
                  className="rounded-xl border border-border/70 bg-secondary/35 px-3.5 py-3 text-[13.5px] leading-relaxed break-words whitespace-pre-wrap"
                >
                  {selected.body}
                </div>

                {selected.replies.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-[13px] font-semibold">回复记录（{selected.replies.length}）</h3>
                    {selected.replies.map((reply) => (
                      <div
                        key={reply.id}
                        data-testid={`feedback-detail-reply-${reply.id}`}
                        className="rounded-xl border border-primary/20 bg-accent/50 px-3.5 py-2.5"
                      >
                        <p className="text-[13px] leading-relaxed break-words whitespace-pre-wrap">{reply.body}</p>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {formatDateTime(reply.createdAt, 'zh')}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {actionError && (
                  <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                    {actionError}
                  </p>
                )}

                {writable ? (
                  <>
                    <form onSubmit={(event) => void submitReply(event)} noValidate className="space-y-2">
                      <Label htmlFor="feedback-reply">回复用户（纯文本 1–2000 字）</Label>
                      <Textarea
                        id="feedback-reply"
                        data-testid="feedback-reply-input"
                        rows={3}
                        maxLength={REPLY_MAX}
                        disabled={busy}
                        placeholder="输入纯文本回复；提交后会向用户写入 support_reply 站内通知"
                        value={replyBody}
                        onChange={(event) => {
                          setReplyBody(event.target.value);
                          if (replyError) setReplyError('');
                        }}
                      />
                      <div className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
                        <span>回复会触发用户的 support_reply 站内通知（支持类通知不受通知开关限制）。</span>
                        <span className="shrink-0 tabular-nums">
                          {replyBody.length}/{REPLY_MAX}
                        </span>
                      </div>
                      {replyError && (
                        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                          {replyError}
                        </p>
                      )}
                      <Button type="submit" size="sm" disabled={busy} data-testid="feedback-reply-submit">
                        <Reply aria-hidden="true" />
                        {busy ? '提交中…' : '发送回复'}
                      </Button>
                    </form>

                    <div className="flex flex-wrap items-end gap-2 border-t border-border/60 pt-3.5">
                      <div className="space-y-1.5">
                        <Label htmlFor="feedback-status-select">工单状态</Label>
                        <select
                          id="feedback-status-select"
                          data-testid="feedback-status-select"
                          value={statusDraft}
                          disabled={busy}
                          onChange={(event) => setStatusDraft(event.target.value as FeedbackStatus)}
                          className="h-9 rounded-lg border border-input bg-card px-2.5 text-[13px]"
                        >
                          {FEEDBACK_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {FEEDBACK_STATUS_LABELS[status]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy || statusDraft === selected.status}
                        data-testid="feedback-status-save"
                        onClick={() => void submitStatus()}
                      >
                        <Send aria-hidden="true" />
                        更新状态
                      </Button>
                    </div>
                  </>
                ) : (
                  <p className="text-[12.5px] text-muted-foreground">只读角色不可回复或修改工单状态。</p>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
