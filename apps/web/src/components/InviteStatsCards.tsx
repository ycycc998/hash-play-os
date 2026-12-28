import { useTranslation } from 'react-i18next';
import type { InviteStats } from '@hash-play/shared-types';
import { Eye, UserCheck, UserPlus } from 'lucide-react';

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
      note: undefined as string | undefined,
    },
    {
      key: 'active',
      label: t('home.activeBindings'),
      value: stats.active,
      icon: UserCheck,
      note: undefined as string | undefined,
    },
    {
      key: 'visits',
      label: t('home.visits'),
      value: 0,
      icon: Eye,
      note: t('home.visitsNote'),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2.5">
        {tiles.map((tile) => {
          const Icon = tile.icon;
          return (
            <div
              key={tile.key}
              data-testid={`stat-${tile.key}`}
              className="rounded-2xl border border-border/70 bg-card p-3"
            >
              <div className="mb-2 inline-flex size-8 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                <Icon className="size-4" aria-hidden="true" />
              </div>
              <div className="text-2xl leading-none font-bold tracking-tight tabular-nums">
                {tile.value}
              </div>
              <div className="mt-1.5 text-[11px] leading-tight text-muted-foreground">{tile.label}</div>
              {tile.note && (
                <div className="mt-1 text-[10px] leading-tight text-muted-foreground/75">{tile.note}</div>
              )}
            </div>
          );
        })}
      </div>
      {(stats.last7Days > 0 || stats.banned > 0) && (
        <div className="flex flex-wrap gap-2 text-[12px] text-muted-foreground">
          <span className="rounded-full bg-secondary px-2.5 py-1">
            {t('home.last7Days', { count: stats.last7Days })}
          </span>
          {stats.banned > 0 && (
            <span className="rounded-full bg-destructive/10 px-2.5 py-1 text-destructive">
              {t('home.bannedCount', { count: stats.banned })}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
