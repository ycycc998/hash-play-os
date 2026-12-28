import { useTranslation } from 'react-i18next';
import type { NotificationItem } from '@hash-play/shared-types';
import { ShieldCheck, UserPlus } from 'lucide-react';
import { Badge } from '@web/components/ui/badge';
import {
  renderNotificationText,
  type NotificationTranslator,
} from '@web/lib/notifications';
import { cn, formatDateTime } from '@web/lib/utils';

interface NotificationRowProps {
  item: NotificationItem;
  onMarkRead?: (item: NotificationItem) => void;
}

/** 单条通知：按 type + data 渲染 i18next 文案，不展示后端 message */
export function NotificationRow({ item, onMarkRead }: NotificationRowProps) {
  const { t, i18n } = useTranslation();
  const unread = !item.readAt;
  const isFriend = item.type === 'friend_joined';
  const text = renderNotificationText(
    item.type,
    item.data,
    t as unknown as NotificationTranslator,
  );

  const body = (
    <div
      className={cn(
        'flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors',
        unread ? 'border-primary/25 bg-card' : 'border-border/60 bg-card/60',
      )}
    >
      <span
        className={cn(
          'mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl',
          isFriend ? 'bg-accent text-accent-foreground' : 'bg-secondary text-secondary-foreground',
        )}
      >
        {isFriend ? (
          <UserPlus className="size-4" aria-hidden="true" />
        ) : (
          <ShieldCheck className="size-4" aria-hidden="true" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-[13.5px] leading-relaxed', unread ? 'font-semibold' : 'font-medium')}>
          {text}
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted-foreground">
          <span>{formatDateTime(item.createdAt, i18n.language)}</span>
          {unread && (
            <Badge variant="destructive" className="px-1.5 py-0 text-[10px]">
              {t('notifications.unread')}
            </Badge>
          )}
        </span>
      </span>
      {unread && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-destructive" aria-hidden="true" />}
    </div>
  );

  if (unread && onMarkRead) {
    return (
      <li>
        <button
          type="button"
          className="w-full rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          onClick={() => onMarkRead(item)}
          aria-label={`${text} — ${t('notifications.tapToRead')}`}
        >
          {body}
        </button>
      </li>
    );
  }

  return <li>{body}</li>;
}
