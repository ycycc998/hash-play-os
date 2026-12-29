import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  type CreateFeedbackResponse,
  type FeedbackMeResponse,
  type FeedbackStatus,
  type FeedbackTicketItem,
} from '@hash-play/shared-types';
import { Loader2, MessageSquare, RefreshCw, Send } from 'lucide-react';
import { EmptyState } from '@web/components/EmptyState';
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
import { FEEDBACK_MAX_LENGTH, validatePlainText } from '@web/lib/v05';

function errorCodeOf(error: unknown): string {
  return isApiError(error) ? error.code : 'UNKNOWN';
}

const STATUS_BADGE: Record<FeedbackStatus, 'warning' | 'success' | 'secondary'> = {
  open: 'warning',
  replied: 'success',
  closed: 'secondary',
};

const STATUS_KEY: Record<FeedbackStatus, string> = {
  open: 'feedback.statusOpen',
  replied: 'feedback.statusReplied',
  closed: 'feedback.statusClosed',
};

export function FeedbackPage() {
  const { t, i18n } = useTranslation();
  const { request } = useAuth();
  const flags = useFeatureFlags();
  const { toast } = useToast();
  const enabled = flags.enabled('v05.feedback');

  const [tickets, setTickets] = React.useState<FeedbackTicketItem[] | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const [body, setBody] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitErrorCode, setSubmitErrorCode] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const submitLockRef = React.useRef(false);
  const seqRef = React.useRef(0);

  const load = React.useCallback(
    async (silent: boolean): Promise<void> => {
      if (!enabled) return;
      const seq = ++seqRef.current;
      if (!silent) {
        setLoading(true);
        setErrorCode(null);
      }
      try {
        const res = await request<FeedbackMeResponse>(API_PATHS.feedbackMe);
        if (seq !== seqRef.current) return;
        setTickets(res.items);
        setErrorCode(null);
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (!silent) {
          setTickets(null);
          setErrorCode(errorCodeOf(error));
        }
      } finally {
        if (seq === seqRef.current && !silent) setLoading(false);
      }
    },
    [enabled, request],
  );

  React.useEffect(() => {
    if (!enabled) {
      setTickets(null);
      setErrorCode(null);
      setSubmitErrorCode(null);
      setLoading(false);
      return;
    }
    void load(false);
  }, [enabled, load]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!enabled || submitLockRef.current) return;
    setNotice('');
    setSubmitErrorCode(null);
    const problem = validatePlainText(body);
    if (problem === 'empty') {
      setFormError(t('feedback.errorEmpty'));
      return;
    }
    if (problem === 'too_long') {
      setFormError(t('feedback.errorTooLong', { max: FEEDBACK_MAX_LENGTH }));
      return;
    }
    if (problem === 'control') {
      setFormError(t('feedback.errorControl'));
      return;
    }
    setFormError(null);
    const trimmed = body.replace(/\r\n?/g, '\n').trim();
    submitLockRef.current = true;
    setSubmitting(true);
    try {
      const res = await request<CreateFeedbackResponse>(API_PATHS.feedback, {
        method: 'POST',
        body: { body: trimmed },
      });
      setTickets((prev) => [res.ticket, ...(prev ?? [])]);
      setBody('');
      setNotice(t('feedback.submitSuccess'));
      toast(t('feedback.submitSuccess'), 'success');
      void load(true);
    } catch (error) {
      const code = errorCodeOf(error);
      setSubmitErrorCode(code);
      toast(t(errorMessageKey(error)), 'error');
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  if (!enabled) {
    return (
      <div className="animate-fade-in">
        <PageHeader title={t('feedback.title')} />
        <Card>
          <CardContent className="py-8 text-center text-[13px] text-muted-foreground">
            {t('feedback.unavailable')}
          </CardContent>
        </Card>
      </div>
    );
  }

  const canSubmit = body.trim().length > 0 && !submitting;

  return (
    <div className="animate-fade-in">
      <PageHeader title={t('feedback.title')} subtitle={t('feedback.subtitle')} />

      <Card className="mb-4">
        <CardContent className="pt-4">
          <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-2.5">
            <Label htmlFor="feedback-body">{t('feedback.formLabel')}</Label>
            <Textarea
              id="feedback-body"
              name="body"
              data-testid="feedback-input"
              rows={5}
              maxLength={FEEDBACK_MAX_LENGTH}
              placeholder={t('feedback.placeholder')}
              value={body}
              disabled={submitting}
              onChange={(event) => {
                setBody(event.target.value);
                if (formError) setFormError(null);
              }}
            />
            <div className="flex items-center justify-between gap-2 text-[12px] text-muted-foreground">
              <span>{t('feedback.plainTextHint')}</span>
              <span className="shrink-0 tabular-nums" data-testid="feedback-counter">
                {body.length}/{FEEDBACK_MAX_LENGTH}
              </span>
            </div>
            <p className="text-[12px] leading-relaxed text-muted-foreground">{t('feedback.privacyHint')}</p>

            {formError && (
              <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                {formError}
              </p>
            )}
            {submitErrorCode && (
              <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[12.5px] text-destructive">
                {t(errorMessageKey({ code: submitErrorCode }))}
              </p>
            )}
            {notice && (
              <p role="status" className="rounded-lg bg-success/10 px-3 py-2 text-[12.5px] text-success">
                {notice}
              </p>
            )}

            <Button type="submit" size="sm" disabled={!canSubmit} data-testid="feedback-submit">
              {submitting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
              {submitting ? t('feedback.submitting') : t('feedback.submit')}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-2">
          <CardTitle>{t('feedback.historyTitle')}</CardTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('common.refresh')}
            disabled={loading}
            onClick={() => void load(false)}
          >
            <RefreshCw className={loading ? 'animate-spin' : undefined} aria-hidden="true" />
          </Button>
        </CardHeader>
        <CardContent>
          {loading && !tickets && (
            <div className="space-y-2" data-testid="feedback-loading">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          )}

          {!loading && errorCode && <InlineError code={errorCode} onRetry={() => void load(false)} />}

          {!errorCode && tickets && tickets.length === 0 && (
            <EmptyState
              icon={<MessageSquare className="size-5" aria-hidden="true" />}
              title={t('feedback.emptyTitle')}
              description={t('feedback.emptyDesc')}
            />
          )}

          {!errorCode && tickets && tickets.length > 0 && (
            <div className="space-y-3" data-testid="feedback-history">
              {tickets.map((ticket) => (
                <div
                  key={ticket.id}
                  data-testid={`feedback-ticket-${ticket.id}`}
                  className="min-w-0 rounded-xl border border-border/70 bg-secondary/25 p-3.5"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <Badge variant={STATUS_BADGE[ticket.status]} data-testid={`feedback-status-${ticket.id}`}>
                      {t(STATUS_KEY[ticket.status])}
                    </Badge>
                    <span className="text-[11.5px] whitespace-nowrap text-muted-foreground">
                      {formatDateTime(ticket.createdAt, i18n.language)}
                    </span>
                  </div>
                  {/* 纯文本渲染：不使用 dangerouslySetInnerHTML，React 默认转义 */}
                  <p
                    data-testid={`feedback-body-${ticket.id}`}
                    className="text-[13.5px] leading-relaxed break-words whitespace-pre-wrap"
                  >
                    {ticket.body}
                  </p>

                  {ticket.replies.length > 0 && (
                    <div className="mt-3 space-y-2 border-t border-border/60 pt-2.5">
                      <div className="text-[12px] font-medium text-muted-foreground">
                        {t('feedback.repliesTitle', { count: ticket.replies.length })}
                      </div>
                      {ticket.replies.map((reply) => (
                        <div
                          key={reply.id}
                          data-testid={`feedback-reply-${reply.id}`}
                          className="rounded-lg border border-primary/20 bg-accent/50 px-3 py-2"
                        >
                          <p className="text-[13px] leading-relaxed break-words whitespace-pre-wrap">
                            {reply.body}
                          </p>
                          <div className="mt-1 text-[11.5px] text-muted-foreground">
                            {t('feedback.replyFromSupport')} · {formatDateTime(reply.createdAt, i18n.language)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
