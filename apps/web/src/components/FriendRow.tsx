import { useTranslation } from 'react-i18next';
import { COSMETIC_TYPES, type CosmeticType, type InviteFriendItem } from '@hash-play/shared-types';
import { CalendarDays } from 'lucide-react';
import { Badge } from '@web/components/ui/badge';
import { formatDateTime, maskUsername } from '@web/lib/utils';
import { Avatar } from './Avatar';
import { CosmeticIcon } from './CosmeticIcon';

const FRIEND_COSMETIC_LABEL_KEYS: Record<CosmeticType, string> = {
  avatar: 'friends.cosmeticAvatar',
  frame: 'friends.cosmeticFrame',
  badge: 'friends.cosmeticBadge',
};

/** 好友行：只展示接口授权字段（昵称/掩码用户名/加入时间/来源渠道/状态/脱敏装饰键），不展示对方 telegramId */
export function FriendRow({ item }: { item: InviteFriendItem }) {
  const { t, i18n } = useTranslation();
  const maskedUsername = maskUsername(item.username);
  const friendCosmetics = item.cosmetics
    ? COSMETIC_TYPES.flatMap((slot) => {
        const key = item.cosmetics?.[slot];
        return key ? [{ slot, key }] : [];
      })
    : [];

  return (
    <li className="flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-secondary/30">
      <span className="bg-grad-cool inline-flex shrink-0 rounded-full p-[2px]">
        <Avatar name={item.displayName} className="size-10 border-2 border-card bg-secondary text-[13px]" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-[15px] leading-tight font-semibold">{item.displayName}</span>
          {item.status === 'banned' && <Badge variant="destructive">{t('friends.statusBanned')}</Badge>}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-muted-foreground">
          {maskedUsername && <span className="font-mono">@{maskedUsername}</span>}
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="size-3" aria-hidden="true" />
            {formatDateTime(item.joinedAt, i18n.language)}
          </span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Badge variant="accent" className="font-medium">
            {t(`channels.${item.channel}`)}
          </Badge>
          {friendCosmetics.length > 0 && (
            <span
              data-testid="friend-cosmetics"
              className="inline-flex flex-wrap items-center gap-1.5"
              aria-label={t('friends.cosmeticsLabel')}
            >
              {friendCosmetics.map(({ slot, key }) => (
                <span
                  key={slot}
                  data-cosmetic-slot={slot}
                  data-cosmetic-key={key}
                  title={`${t(FRIEND_COSMETIC_LABEL_KEYS[slot])}: ${key}`}
                  className="inline-flex items-center gap-1 rounded-full bg-secondary px-1.5 py-0.5 text-[10.5px] text-muted-foreground"
                >
                  <CosmeticIcon type={slot} assetKey={key} title={key} className="size-4" />
                  <span className="font-mono">{key}</span>
                </span>
              ))}
            </span>
          )}
        </div>
      </div>
    </li>
  );
}
