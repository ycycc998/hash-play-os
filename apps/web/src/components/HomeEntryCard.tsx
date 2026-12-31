import * as React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { Badge } from '@web/components/ui/badge';

/** Apple HIG grouped list row shared by 首页入口卡片（游戏大厅 / 外部链接），确保两处外观完全一致。 */
const CARD_CLASS =
  'apple-press flex items-center gap-3.5 rounded-[22px] border border-border bg-card p-4 hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none';

interface EntryCardContentProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  badge?: string;
}

function EntryCardContent({ icon, title, description, badge }: EntryCardContentProps) {
  return (
    <>
      <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-[14px] bg-accent text-primary">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="text-[17px] font-semibold">{title}</span>
          {badge ? <Badge variant="secondary">{badge}</Badge> : null}
        </span>
        <span className="mt-1 block text-[13px] leading-relaxed text-muted-foreground">
          {description}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" aria-hidden="true" />
    </>
  );
}

interface HomeLinkCardProps extends EntryCardContentProps {
  to: string;
  testId?: string;
}

/** 站内入口卡片（复用游戏大厅卡片样式） */
export function HomeLinkCard({ to, testId, ...content }: HomeLinkCardProps) {
  return (
    <Link to={to} data-testid={testId} className={CARD_CLASS}>
      <EntryCardContent {...content} />
    </Link>
  );
}

interface HomeExternalCardProps extends EntryCardContentProps {
  href: string;
  testId?: string;
  onOpen: (href: string) => void;
}

/** 外部链接卡片：语义 anchor（target=_blank + noopener noreferrer），点击走 Telegram 安全打开 helper */
export function HomeExternalCard({ href, testId, onOpen, ...content }: HomeExternalCardProps) {
  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    onOpen(href);
  };

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={testId}
      className={CARD_CLASS}
      onClick={handleClick}
    >
      <EntryCardContent {...content} />
    </a>
  );
}
