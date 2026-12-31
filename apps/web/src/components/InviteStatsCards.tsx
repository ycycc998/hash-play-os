import * as React from 'react';
import { useTranslation } from 'react-i18next';
import type { InviteStats } from '@hash-play/shared-types';
import { Eye, UserCheck, UserPlus } from 'lucide-react';
import { AnimatedNumber } from '@web/components/ui/animated-number';

/**
 * 邀请统计卡片：只展示 /api/invite/me 返回的真实字段。
 * - 已邀请人数 = stats.total
 * - 有效绑定数 = stats.active
 * - 访问数：V0.1 接口未提供访问统计字段，固定显示 0 并明确标注「暂未统计」
 */
export function InviteStatsCards({ stats }: { stats: InviteStats }) {
  const { t } = useTranslation();

  const tiles = [
    {
      key: 'invited',
      label: t('home.invitedTotal'),
      value: stats.total,
      icon: UserPlus,
      tile: 'bg-grad-cool',
      note: undefined as string | undefined,
    },
    {
      key: 'active',
      label: t('home.activeBindings'),
      value: stats.active,
      icon: UserCheck,
      tile: 'bg-grad-success',
      note: undefined as string | undefined,
    },
    {
      key: 'visits',
      label: t('home.visits'),
      value: 0,
      icon: Eye,
      tile: 'bg-grad-warm',
      note: t('home.visitsNote'),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2.5">
        {tiles.map((tile, index) => {
          const Icon = tile.icon;
          return (
            <div
              key={tile.key}
              data-testid={`stat-${tile.key}`}
              className="apple-grouped stagger-item relative overflow-hidden p-3.5"
              style={{ '--i': index } as React.CSSProperties}
            >
              <span
                aria-hidden="true"
                className={`mb-2.5 inline-flex size-9 items-center justify-center rounded-[12px] text-white shadow-[0_6px_14px_-8px_rgba(79,70,229,0.7)] ${tile.tile}`}
              >
                <Icon className="size-[18px]" aria-hidden="true" />
              </span>
              <div className="text-[28px] leading-none font-bold tabular-nums">
                <AnimatedNumber value={tile.value} />
              </div>
              <div className="mt-2 text-[11.5px] leading-tight text-muted-foreground">{tile.label}</div>
              {tile.note && (
                <div className="mt-1 text-[10.5px] leading-tight text-muted-foreground/80">{tile.note}</div>
              )}
            </div>
          );
        })}
      </div>
      {(stats.last7Days > 0 || stats.banned > 0) && (
        <div className="flex flex-wrap gap-2 text-[12px] text-muted-foreground">
          <span className="rounded-full bg-accent px-2.5 py-1 font-medium text-accent-foreground">
            {t('home.last7Days', { count: stats.last7Days })}
          </span>
          {stats.banned > 0 && (
            <span className="rounded-full bg-destructive/10 px-2.5 py-1 font-medium text-destructive">
              {t('home.bannedCount', { count: stats.banned })}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
