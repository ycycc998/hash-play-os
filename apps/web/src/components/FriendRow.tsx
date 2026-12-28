import { useTranslation } from 'react-i18next';
import type { InviteFriendItem } from '@hash-play/shared-types';
import { CalendarDays } from 'lucide-react';
import { Badge } from '@web/components/ui/badge';
import { formatDateTime, maskUsername } from '@web/lib/utils';
import { Avatar } from './Avatar';

/** 好友行：只展示接口授权字段（昵称/掩码用户名/加入时间/来源渠道/状态），不展示对方 telegramId */
export function FriendRow({ item }: { item: InviteFriendItem }) {
  const { t, i18n } = useTranslation();
  const maskedUsername = maskUsername(item.username);

  return (
    <li className="flex items-center gap-3 rounded-2xl border border-border/70 bg-card p-3.5">
      <Avatar name={item.displayName} className="size-10 text-[13px]" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-[14px] leading-tight font-semibold">{item.displayName}</span>
          {item.status === 'banned' && <Badge variant="destructive">{t('friends.statusBanned')}</Badge>}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-muted-foreground">
          {maskedUsername && <span className="font-mono">@{maskedUsername}</span>}
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="size-3" aria-hidden="true" />
            {formatDateTime(item.joinedAt, i18n.language)}
          </span>
        </div>
        <div className="mt-1.5">
          <Badge variant="secondary" className="font-normal">
            {t(`channels.${item.channel}`)}
          </Badge>
        </div>
      </div>
    </li>
  );
}
