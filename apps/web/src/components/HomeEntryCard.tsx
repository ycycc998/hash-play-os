import * as React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { Badge } from '@web/components/ui/badge';
import { cn } from '@web/lib/utils';

/** Grouped entry row shared by 首页入口卡片（游戏大厅 / 外部链接），确保两处外观完全一致。 */
const CARD_CLASS =
  'apple-press group flex items-center gap-3.5 rounded-[22px] border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:border-primary/20 hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none';

interface EntryCardContentProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  badge?: string;
  /** Icon tile gradient tone; defaults to brand. */
  tone?: 'brand' | 'cool' | 'warm';
}

const TONE_CLASS = {
  brand: 'bg-grad-brand',
  cool: 'bg-grad-cool',
  warm: 'bg-grad-warm',
} as const;

function EntryCardContent({ icon, title, description, badge, tone = 'brand' }: EntryCardContentProps) {
  return (
    <>
      <span
        className={cn(
          'inline-flex size-12 shrink-0 items-center justify-center rounded-[16px] text-white shadow-[0_8px_18px_-8px_rgba(79,70,229,0.65)] ring-1 ring-white/25 ring-inset',
          TONE_CLASS[tone],
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-[17px] leading-snug font-semibold">{title}</span>
          {badge ? (
            <Badge variant="accent" className="font-medium">
              {badge}
            </Badge>
          ) : null}
        </span>
        <span className="mt-1 block text-[13px] leading-relaxed text-muted-foreground">
          {description}
        </span>
      </span>
      <span
        aria-hidden="true"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-muted-foreground transition-[background-color,color,transform] duration-200 group-hover:translate-x-0.5 group-hover:bg-grad-primary group-hover:text-white"
      >
        <ChevronRight className="size-4" />
      </span>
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
