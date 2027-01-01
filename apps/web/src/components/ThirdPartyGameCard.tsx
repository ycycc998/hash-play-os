import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import type { GameModule } from '@hash-play/shared-types';
import i18n from '@web/i18n';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { thirdPartyIcon, thirdPartyTitle } from '@web/lib/thirdParty';

function keyOr(key: string | null | undefined, fallback: string): string {
  return key && i18n.exists(key) ? key : fallback;
}

/** 大厅第三方卡片（provider=third_party, entry=ticket）：点击后由父组件签票并打开沙盒。 */
export function ThirdPartyGameCard({ game, index, busy, disabled, onOpen }: {
  game: GameModule;
  index: number;
  busy: boolean;
  disabled: boolean;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const Icon = thirdPartyIcon(game.iconKey);
  return (
    <article
      data-testid={`game-card-third-${game.code}`}
      style={{ '--i': index } as React.CSSProperties}
      className="apple-reveal stagger-item relative overflow-hidden rounded-[22px] border border-border bg-card p-4 shadow-[var(--shadow-card)] transition-[border-color,box-shadow] duration-200 hover:border-primary/25"
    >
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-grad-cool" />
      <div className="flex items-start gap-3.5">
        <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-[16px] bg-grad-cool text-white ring-1 ring-white/25 ring-inset">
          <Icon className="size-6" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="min-w-0 text-[17px] leading-snug font-semibold break-words">{thirdPartyTitle(game, t)}</h2>
            <Badge variant="outline">{t(keyOr(game.badgeKey, 'games.badge.thirdParty'))}</Badge>
          </div>
          <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">
            {t(keyOr(game.rules?.summaryKey, 'games.thirdParty.rules'))}
          </p>
        </div>
      </div>
      <div className="mt-4 flex justify-end">
        <Button disabled={disabled || !game.enabled} onClick={onOpen}>
          {t(busy ? 'games.thirdParty.opening' : 'games.thirdParty.open')}
          <ArrowRight aria-hidden="true" />
        </Button>
      </div>
    </article>
  );
}
