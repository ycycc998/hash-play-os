import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  SUPPORT_MESSAGE_MAX_LENGTH,
  SUPPORT_TICKET_CATEGORIES,
  SUPPORT_TICKET_RATING_MAX,
  SUPPORT_TICKET_RATING_MIN,
  type FeedbackStatus,
  type SupportFaqResponse,
  type SupportTicketCategory,
  type SupportTicketItem,
  type SupportTicketMessageResponse,
  type SupportTicketResponse,
  type SupportTicketsResponse,
  type SupportMessageSender,
} from '@hash-play/shared-types';
import { CheckCircle2, ChevronRight, Loader2, MessageSquare, RefreshCw, Send, Star } from 'lucide-react';
import { PageHeader } from '@web/components/PageHeader';
import { InlineError } from '@web/components/StatusScreens';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@web/components/ui/card';
import { Label } from '@web/components/ui/label';
import { Skeleton } from '@web/components/ui/skeleton';
import { Textarea } from '@web/components/ui/textarea';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { isApiError } from '@web/lib/api';
import { errorMessageKey } from '@web/lib/errors';
import { formatDateTime } from '@web/lib/utils';

const SUPPORT_FLAG = 'v10.support';

function errorCodeOf(error: unknown): string {
  return isApiError(error) ? error.code : 'UNKNOWN';
}

function errorKeyOf(error: unknown): string {
  return errorMessageKey(error);
}

function plainTextProblem(raw: string): 'empty' | 'too_long' | 'control' | null {
  const normalized = raw.replace(/\r\n?/g, '\n').trim();
  if (normalized.length < 1) return 'empty';
  if (normalized.length > SUPPORT_MESSAGE_MAX_LENGTH) return 'too_long';
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized)) return 'control';
  return null;
}

const STATUS_BADGE: Record<FeedbackStatus, 'warning' | 'success' | 'secondary'> = {
  open: 'warning',
  replied: 'success',
  closed: 'secondary',
};

const STATUS_KEY: Record<FeedbackStatus, string> = {
  open: 'support.statusOpen',
  replied: 'support.statusReplied',
  closed: 'support.statusClosed',
};

/**
 * V1.0 M4-F10：Mini App 客服中心（受 v10.support 门禁）。
 * 多轮工单 + FAQ + 满意度评价；全部按纯文本渲染（不使用 dangerouslySetInnerHTML），flag 关零业务请求。
 */
export function SupportPage() {
  const { t, i18n } = useTranslation();
  const { request } = useAuth();
  const flags = useFeatureFlags();
  const { toast } = useToast();
  const enabled = flags.enabled(SUPPORT_FLAG);

  const [faq, setFaq] = React.useState<SupportFaqResponse['items']>([]);
  const [tickets, setTickets] = React.useState<SupportTicketItem[] | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [loadErrorCode, setLoadErrorCode] = React.useState<string | null>(null);
  const [actionErrorKey, setActionErrorKey] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState('');
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  const [category, setCategory] = React.useState<SupportTicketCategory>('general');
  const [body, setBody] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const [messageBody, setMessageBody] = React.useState('');
  const [messageError, setMessageError] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState(false);

  const [ratingDraft, setRatingDraft] = React.useState(String(SUPPORT_TICKET_RATING_MAX));
  const [rating, setRating] = React.useState(false);

  const lockRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const load = React.useCallback(
    async (silent = false): Promise<void> => {
      if (!enabled) return;
      const seq = ++seqRef.current;
      if (!silent) {
        setLoading(true);
        setLoadErrorCode(null);
      }
      try {
        const [faqRes, ticketsRes] = await Promise.all([
          request<SupportFaqResponse>(API_PATHS.supportFaq),
          request<SupportTicketsResponse>(API_PATHS.supportTickets),
        ]);
        if (seq !== seqRef.current) return;
        setFaq(faqRes.items);
        setTickets(ticketsRes.items);
        setLoadErrorCode(null);
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (!silent) {
          setFaq([]);
          setTickets(null);
          setLoadErrorCode(errorCodeOf(error));
        }
      } finally {
        if (seq === seqRef.current && !silent) setLoading(false);
      }
    },
    [enabled, request],
  );

  React.useEffect(() => {
    if (!enabled) {
      setFaq([]);
      setTickets(null);
      setLoading(false);
      setLoadErrorCode(null);
      setActionErrorKey(null);
      setNotice('');
      setSelectedId(null);
      return;
    }
    void load(false);
  }, [enabled, load]);

  const selected = tickets?.find((item) => item.id === selectedId) ?? null;

  React.useEffect(() => {
    setActionErrorKey(null);
    setMessageBody('');
    setMessageError(null);
  }, [selectedId]);

  const applyTicket = (ticket: SupportTicketItem) => {
    setTickets((prev) => {
      if (!prev) return prev;
      const exists = prev.some((item) => item.id === ticket.id);
      return exists ? prev.map((item) => (item.id === ticket.id ? ticket : item)) : [ticket, ...prev];
    });
  };

  const reloadTicket = async (id: string) => {
    try {
      const res = await request<SupportTicketResponse>(
        API_PATHS.supportTicket.replace(':id', encodeURIComponent(id)),
      );
      applyTicket(res.ticket);
    } catch {
      /* 重新读取失败不覆盖已有错误提示 */
    }
  };

  const submitCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!enabled || lockRef.current) return;
    setActionErrorKey(null);
    setNotice('');
    const problem = plainTextProblem(body);
    if (problem) {
      setFormError(t(problem === 'empty' ? 'support.errorEmpty' : problem === 'too_long' ? 'support.errorTooLong' : 'support.errorControl', { max: SUPPORT_MESSAGE_MAX_LENGTH }));
      return;
    }
    setFormError(null);
    const trimmed = body.replace(/\r\n?/g, '\n').trim();
    lockRef.current = true;
    setSubmitting(true);
    try {
      const res = await request<SupportTicketResponse>(API_PATHS.supportTickets, {
        method: 'POST',
        body: { body: trimmed, category },
      });
      applyTicket(res.ticket);
      setSelectedId(res.ticket.id);
      setBody('');
      setNotice(t('support.submitSuccess'));
      toast(t('support.submitSuccess'), 'success');
    } catch (error) {
      setActionErrorKey(errorKeyOf(error));
    } finally {
      lockRef.current = false;
      setSubmitting(false);
    }
  };

  const submitMessage = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!enabled || !selected || lockRef.current) return;
    setActionErrorKey(null);
    setNotice('');
    const problem = plainTextProblem(messageBody);
    if (problem) {
      setMessageError(
        t(problem === 'empty' ? 'support.errorEmpty' : problem === 'too_long' ? 'support.errorTooLong' : 'support.errorControl', {
          max: SUPPORT_MESSAGE_MAX_LENGTH,
        }),
      );
      return;
    }
    setMessageError(null);
    const trimmed = messageBody.replace(/\r\n?/g, '\n').trim();
    const ticketId = selected.id;
    lockRef.current = true;
    setSending(true);
    try {
      const res = await request<SupportTicketMessageResponse>(
        API_PATHS.supportTicketMessages.replace(':id', encodeURIComponent(ticketId)),
        { method: 'POST', body: { body: trimmed } },
      );
      applyTicket(res.ticket);
      setMessageBody('');
      setNotice(t('support.messageSuccess'));
    } catch (error) {
      setActionErrorKey(errorKeyOf(error));
      if (isApiError(error) && (error.code === 'TICKET_CLOSED' || error.code === 'TICKET_NOT_FOUND')) {
        void reloadTicket(ticketId);
      }
    } finally {
      lockRef.current = false;
      setSending(false);
    }
  };

  const submitRating = async () => {
    if (!enabled || !selected || lockRef.current) return;
    setActionErrorKey(null);
    setNotice('');
    const value = Number(ratingDraft);
    if (!Number.isInteger(value) || value < SUPPORT_TICKET_RATING_MIN || value > SUPPORT_TICKET_RATING_MAX) {
      setActionErrorKey('support.ratingInvalid');
      return;
    }
    lockRef.current = true;
    setRating(true);
    try {
      const res = await request<SupportTicketResponse>(
        API_PATHS.supportTicketRate.replace(':id', encodeURIComponent(selected.id)),
        { method: 'POST', body: { rating: value } },
      );
      applyTicket(res.ticket);
      setNotice(t('support.ratingSuccess', { rating: value }));
      toast(t('support.ratingSuccess', { rating: value }), 'success');
    } catch (error) {
      setActionErrorKey(errorKeyOf(error));
    } finally {
      lockRef.current = false;
      setRating(false);
    }
  };

  if (!enabled) {
    return (
      <div className="animate-fade-in min-w-0">
        <PageHeader title={t('support.title')} />
        <Card>
          <CardContent className="py-8 text-center text-[13px] text-muted-foreground">
            {t('support.unavailable')}
          </CardContent>
        </Card>
      </div>
    );
  }

  const thread = selected
    ? selected.messages.length > 0
      ? selected.messages
      : [
          {
            id: `${selected.id}-initial`,
            ticketId: selected.id,
            senderType: 'user' as SupportMessageSender,
            senderId: '',
            body: selected.body,
            createdAt: selected.createdAt,
          },
        ]
    : [];

  return (
    <div className="animate-fade-in min-w-0">
      <PageHeader
        title={t('support.title')}
        subtitle={t('support.subtitle')}
        action={
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={t('support.refresh')}
            disabled={loading}
            onClick={() => void load(false)}
          >
            <RefreshCw aria-hidden="true" />
          </Button>
        }
      />

      {actionErrorKey && (
        <p
          role="alert"
          data-testid="support-error"
          className="mb-4 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
        >
          {t(actionErrorKey)}
        </p>
      )}
      {notice && (
        <p
          role="status"
          data-testid="support-notice"
          className="mb-4 rounded-xl bg-success/10 px-3.5 py-2.5 text-[13px] text-success"
        >
          {notice}
        </p>
      )}

      {loading && tickets === null && (
        <div className="space-y-2.5" aria-busy="true" aria-label={t('support.loading')}>
          {[0, 1].map((key) => (
            <Skeleton key={key} className="h-32 rounded-2xl" />
          ))}
        </div>
      )}

      {!loading && loadErrorCode && tickets === null && (
        <InlineError code={loadErrorCode} onRetry={() => void load(false)} />
      )}

      {tickets !== null && (
        <div className="space-y-4">
          <Card data-testid="support-faq">
            <CardHeader className="pb-2">
              <CardTitle>{t('support.faqTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {faq.map((item) => {
                const question = i18n.exists(item.questionKey) ? t(item.questionKey) : item.code;
                const answer = i18n.exists(item.answerKey) ? t(item.answerKey) : '';
                return (
                  <div key={item.code} data-testid={`support-faq-${item.code}`} className="rounded-xl bg-secondary/40 p-3">
                    <h3 className="text-[13.5px] font-semibold break-words">{question}</h3>
                    {answer ? (
                      <p className="mt-1 text-[12.5px] leading-relaxed break-words text-muted-foreground">
                        {answer}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle>{t('support.createTitle')}</CardTitle>
            </CardHeader>
            <CardContent>
              <form className="space-y-3" onSubmit={(event) => void submitCreate(event)} noValidate data-testid="support-create-form">
                <p className="text-[12.5px] leading-relaxed text-muted-foreground">{t('support.createDesc')}</p>
                <div className="space-y-1.5">
                  <Label htmlFor="support-category">{t('support.categoryLabel')}</Label>
                  <select
                    id="support-category"
                    data-testid="support-category"
                    value={category}
                    disabled={submitting}
                    onChange={(event) => setCategory(event.target.value as SupportTicketCategory)}
                    className="h-10 w-full rounded-xl border border-input bg-background px-3 text-[13px] font-medium text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
                  >
                    {SUPPORT_TICKET_CATEGORIES.map((value) => (
                      <option key={value} value={value}>
                        {t(`support.category_${value}`)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="support-body">{t('support.bodyLabel')}</Label>
                  <Textarea
                    id="support-body"
                    data-testid="support-body"
                    rows={4}
                    maxLength={SUPPORT_MESSAGE_MAX_LENGTH}
                    disabled={submitting}
                    placeholder={t('support.bodyPlaceholder')}
                    value={body}
                    onChange={(event) => {
                      setBody(event.target.value);
                      if (formError) setFormError(null);
                    }}
                  />
                  <div className="flex justify-between text-[12px] text-muted-foreground">
                    <span>{t('support.bodyHint', { max: SUPPORT_MESSAGE_MAX_LENGTH })}</span>
                    <span className="tabular-nums">
                      {body.length}/{SUPPORT_MESSAGE_MAX_LENGTH}
                    </span>
                  </div>
                </div>
                {formError && (
                  <p role="alert" data-testid="support-form-error" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                    {formError}
                  </p>
                )}
                <Button type="submit" className="w-full" disabled={submitting} data-testid="support-submit">
                  {submitting && <Loader2 className="animate-spin" aria-hidden="true" />}
                  {t(submitting ? 'support.submitting' : 'support.submit')}
                </Button>
              </form>
            </CardContent>
          </Card>

          <section className="space-y-2.5" data-testid="support-tickets">
            <h2 className="text-[15px] font-semibold">{t('support.ticketsTitle')}</h2>
            {tickets.length === 0 ? (
              <Card>
                <CardContent className="py-6 text-center text-[13px] text-muted-foreground">
                  {t('support.empty')}
                </CardContent>
              </Card>
            ) : (
              <ul className="space-y-2">
                {tickets.map((ticket) => (
                  <li key={ticket.id}>
                    <button
                      type="button"
                      data-testid={`support-ticket-${ticket.id}`}
                      onClick={() => {
                        setSelectedId(ticket.id);
                        setNotice('');
                      }}
                      className="flex w-full items-start justify-between gap-3 rounded-2xl border border-border/70 bg-card px-3.5 py-3 text-left transition-colors hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={STATUS_BADGE[ticket.status]} data-testid={`support-ticket-status-${ticket.id}`}>
                            {t(STATUS_KEY[ticket.status])}
                          </Badge>
                          <Badge variant="outline">{t(`support.category_${ticket.category}`)}</Badge>
                          <Badge variant={ticket.priority === 'high' ? 'destructive' : 'secondary'}>
                            {t(`support.priority_${ticket.priority}`)}
                          </Badge>
                        </span>
                        <span className="mt-1.5 block text-[13px] break-words whitespace-pre-wrap">
                          {ticket.body}
                        </span>
                        <span className="mt-1 block text-[11.5px] text-muted-foreground">
                          {formatDateTime(ticket.createdAt, i18n.language)} · {t('support.messageCount', { count: ticket.messages.length })}
                        </span>
                      </span>
                      <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {selected && (
            <Card data-testid="support-detail">
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <MessageSquare className="size-4" aria-hidden="true" />
                    {t('support.detailTitle')}
                  </CardTitle>
                  <Badge variant={STATUS_BADGE[selected.status]} data-testid="support-detail-status">
                    {t(STATUS_KEY[selected.status])}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-[12px] text-muted-foreground">
                  {t(`support.category_${selected.category}`)} · {t(`support.priority_${selected.priority}`)} ·{' '}
                  {t('support.createdAt', { time: formatDateTime(selected.createdAt, i18n.language) })}
                </p>
                {selected.rating !== null ? (
                  <p className="text-[12.5px] font-medium text-success" data-testid="support-detail-rating">
                    <Star className="mr-1 inline size-3.5" aria-hidden="true" />
                    {t('support.ratingValue', { rating: selected.rating })}
                  </p>
                ) : null}

                <ol className="space-y-2" data-testid="support-messages">
                  {thread.map((message) => (
                    <li
                      key={message.id}
                      data-testid={`support-message-${message.id}`}
                      className={
                        message.senderType === 'user'
                          ? 'rounded-xl border border-border/70 bg-secondary/35 px-3 py-2.5'
                          : 'rounded-xl border border-primary/20 bg-accent/50 px-3 py-2.5'
                      }
                    >
                      <div className="mb-1 flex items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
                        <span className="font-medium">
                          {t(`support.sender_${message.senderType}`)}
                        </span>
                        <time>{formatDateTime(message.createdAt, i18n.language)}</time>
                      </div>
                      <p className="text-[13px] leading-relaxed break-words whitespace-pre-wrap">{message.body}</p>
                    </li>
                  ))}
                </ol>

                {selected.status === 'closed' ? (
                  <p className="rounded-xl bg-secondary/60 px-3.5 py-2.5 text-[12.5px] text-muted-foreground" data-testid="support-closed-hint">
                    <CheckCircle2 className="mr-1 inline size-3.5" aria-hidden="true" />
                    {t('support.closedHint')}
                  </p>
                ) : (
                  <form className="space-y-2" onSubmit={(event) => void submitMessage(event)} noValidate data-testid="support-message-form">
                    <Label htmlFor="support-message">{t('support.messageLabel')}</Label>
                    <Textarea
                      id="support-message"
                      data-testid="support-message-input"
                      rows={3}
                      maxLength={SUPPORT_MESSAGE_MAX_LENGTH}
                      disabled={sending}
                      placeholder={t('support.messagePlaceholder')}
                      value={messageBody}
                      onChange={(event) => {
                        setMessageBody(event.target.value);
                        if (messageError) setMessageError(null);
                      }}
                    />
                    {messageError && (
                      <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                        {messageError}
                      </p>
                    )}
                    <Button type="submit" size="sm" disabled={sending} data-testid="support-message-send">
                      {sending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
                      {t(sending ? 'support.sending' : 'support.sendMessage')}
                    </Button>
                  </form>
                )}

                <div className="space-y-2 border-t border-border/60 pt-3">
                  <Label htmlFor="support-rating">{t('support.rateTitle')}</Label>
                  <p className="text-[12px] text-muted-foreground">{t('support.rateHint')}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      id="support-rating"
                      data-testid="support-rating-select"
                      value={ratingDraft}
                      disabled={rating}
                      onChange={(event) => setRatingDraft(event.target.value)}
                      className="h-9 rounded-lg border border-input bg-card px-2.5 text-[13px]"
                    >
                      {Array.from(
                        { length: SUPPORT_TICKET_RATING_MAX - SUPPORT_TICKET_RATING_MIN + 1 },
                        (_, index) => SUPPORT_TICKET_RATING_MIN + index,
                      ).map((value) => (
                        <option key={value} value={String(value)}>
                          {t('support.ratingOption', { rating: value })}
                        </option>
                      ))}
                    </select>
                    <Button type="button" variant="outline" size="sm" disabled={rating} data-testid="support-rate-submit" onClick={() => void submitRating()}>
                      {t('support.rateButton')}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          <p className="text-[12px] leading-relaxed text-muted-foreground">{t('support.plainTextHint')}</p>
        </div>
      )}
    </div>
  );
}
