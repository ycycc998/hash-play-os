import * as React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { API_PATHS, type FeaturedTodayResponse } from '@hash-play/shared-types';
import { CheckCircle2, ChevronRight, Sparkles } from 'lucide-react';
import { Badge } from '@web/components/ui/badge';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { gameMeta } from '@web/lib/gameMeta';
import { POINTS_CHANGED_EVENT } from '@web/lib/points';
import { cn } from '@web/lib/utils';

const FEATURED_FLAG = 'v11.featured';

/**
 * V1.1 M5-F04：今日精选卡片（大厅游戏列表上方 + 首页快捷入口区），受 v11.featured 门禁。
 * flag 关闭不渲染、不发请求；gameCode === null（或读取失败）整卡不渲染（无假入口）；
 * 点击进入 `/games/:code`；监听 POINTS_CHANGED_EVENT 刷新 completedToday。
 */
export function FeaturedTodayCard({ testId = 'featured-card' }: { testId?: string }) {
  const flags = useFeatureFlags();
  if (!flags.enabled(FEATURED_FLAG)) return null;
  return <FeaturedTodayCardInner testId={testId} />;
}

function FeaturedTodayCardInner({ testId }: { testId: string }) {
  const { t } = useTranslation();
  const { request } = useAuth();
  const [data, setData] = React.useState<FeaturedTodayResponse | null>(null);
  const seqRef = React.useRef(0);

  const load = React.useCallback(async (): Promise<void> => {
    const seq = ++seqRef.current;
    try {
      const res = await request<FeaturedTodayResponse>(API_PATHS.featuredToday);
      if (seq === seqRef.current) setData(res);
    } catch {
      if (seq === seqRef.current) setData(null);
    }
  }, [request]);

  React.useEffect(() => {
    void load();
    const onPointsChanged = () => {
      void load();
    };
    window.addEventListener(POINTS_CHANGED_EVENT, onPointsChanged);
    return () => {
      seqRef.current += 1;
      window.removeEventListener(POINTS_CHANGED_EVENT, onPointsChanged);
    };
  }, [load]);

  if (!data || !data.gameCode) return null;

  const code = data.gameCode;
  const meta = gameMeta(code);
  const Icon = meta.icon;
  const gameName = t(`games.${code}.name`, { defaultValue: code });

  return (
    <Link
      to={`/games/${encodeURIComponent(code)}`}
      data-testid={testId}
      data-game-code={code}
      data-completed={data.completedToday ? 'true' : 'false'}
      className="apple-press group flex items-center gap-3.5 rounded-[22px] border border-border bg-card p-4 shadow-[var(--shadow-card)] hover:border-primary/20 hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <span
        className={cn(
          'inline-flex size-12 shrink-0 items-center justify-center rounded-[16px] text-white shadow-[0_8px_18px_-8px_rgba(79,70,229,0.65)] ring-1 ring-white/25 ring-inset',
          meta.tone,
        )}
      >
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11px] leading-none font-semibold text-accent-foreground">
            <Sparkles className="size-3" aria-hidden="true" />
            {t('featured.title')}
          </span>
          {data.completedToday ? (
            <Badge variant="success" data-testid={`${testId}-done`}>
              <CheckCircle2 className="size-3" aria-hidden="true" />
              {t('featured.done')}
            </Badge>
          ) : null}
        </span>
        <span className="mt-1 block text-[17px] leading-snug font-semibold break-words">
          {gameName}
        </span>
        <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground tabular-nums">
          {t('featured.reward', { hp: data.bonusHp, xp: data.bonusXp })}
        </span>
      </span>
      <span
        aria-hidden="true"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface-2)] text-muted-foreground transition-[background-color,color,transform] duration-200 group-hover:translate-x-0.5 group-hover:bg-grad-primary group-hover:text-white"
      >
        <ChevronRight className="size-4" />
      </span>
    </Link>
  );
}
