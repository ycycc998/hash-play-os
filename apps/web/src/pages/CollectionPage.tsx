import * as React from 'react';
import { useTranslation } from 'react-i18next';
import {
  API_PATHS,
  type CollectionAchievementItem,
  type CollectionCosmeticItem,
  type CollectionResponse,
} from '@hash-play/shared-types';
import { CalendarRange, Flag, RefreshCw, Sparkles, Trophy } from 'lucide-react';
import { CosmeticIcon } from '@web/components/CosmeticIcon';
import { PageHeader } from '@web/components/PageHeader';
import { InlineError } from '@web/components/StatusScreens';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card, CardContent, CardHeader } from '@web/components/ui/card';
import { Skeleton } from '@web/components/ui/skeleton';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { isApiError } from '@web/lib/api';
import { cn } from '@web/lib/utils';
import { formatUtc7DateTime } from '@web/lib/v11';

const COLLECTION_FLAG = 'v11.collection';

/**
 * V1.1 M5-F05：收藏/徽章墙页 `/collection`（受 v11.collection 门禁）。
 * 只读聚合：成就、装饰（复用 CosmeticIcon）、闯关、赛季四组卡片 + 收集度。
 * flag 关闭不渲染业务内容、不发任何业务请求；无交易/赠送入口。
 */
export function CollectionPage() {
  const { t } = useTranslation();
  const flags = useFeatureFlags();
  const enabled = flags.enabled(COLLECTION_FLAG);

  if (!enabled) {
    return (
      <div className="page-enter min-w-0">
        <PageHeader title={t('collection.title')} />
        <Card>
          <CardContent
            data-testid="collection-unavailable"
            className="py-8 text-center text-[13px] text-muted-foreground"
          >
            {t('collection.unavailable')}
          </CardContent>
        </Card>
      </div>
    );
  }
  return <CollectionPageInner />;
}

function SectionHeader({
  id,
  icon,
  tone,
  title,
  countText,
  countTestId,
  badgeText,
}: {
  id: string;
  icon: React.ReactNode;
  tone: string;
  title: string;
  countText: string;
  countTestId: string;
  badgeText: string;
}) {
  return (
    <CardHeader>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={cn(
              'inline-flex size-10 shrink-0 items-center justify-center rounded-[13px] text-white shadow-[0_6px_14px_-8px_rgba(79,70,229,0.65)] ring-1 ring-white/25 ring-inset',
              tone,
            )}
            aria-hidden="true"
          >
            {icon}
          </span>
          <div className="min-w-0">
            <h2 id={id} className="text-[17px] leading-snug font-semibold">
              {title}
            </h2>
            <p
              data-testid={countTestId}
              className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground tabular-nums"
            >
              {countText}
            </p>
          </div>
        </div>
        <Badge variant="secondary" className="shrink-0 tabular-nums">
          {badgeText}
        </Badge>
      </div>
    </CardHeader>
  );
}

function CollectionPageInner() {
  const { t, i18n } = useTranslation();
  const { request } = useAuth();

  const [data, setData] = React.useState<CollectionResponse>();
  const [loading, setLoading] = React.useState(true);
  const [errorCode, setErrorCode] = React.useState<string | null>(null);
  const seqRef = React.useRef(0);

  const load = React.useCallback(
    async (silent = false): Promise<void> => {
      const seq = ++seqRef.current;
      if (!silent) {
        setLoading(true);
        setErrorCode(null);
      }
      try {
        const res = await request<CollectionResponse>(API_PATHS.collection);
        if (seq !== seqRef.current) return;
        setData(res);
        setErrorCode(null);
      } catch (error) {
        if (seq !== seqRef.current) return;
        if (!silent) {
          setData(undefined);
          setErrorCode(isApiError(error) ? error.code : 'UNKNOWN');
        }
      } finally {
        if (seq === seqRef.current && !silent) setLoading(false);
      }
    },
    [request],
  );

  React.useEffect(() => {
    void load(false);
    return () => {
      seqRef.current += 1;
    };
  }, [load]);

  const nameFor = (nameKey: string, fallback: string) =>
    i18n.exists(nameKey) ? t(nameKey) : fallback;

  return (
    <div className="page-enter min-w-0 space-y-5">
      <PageHeader
        title={t('collection.title')}
        subtitle={t('collection.subtitle')}
        action={
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={t('collection.refresh')}
            disabled={loading}
            onClick={() => void load(false)}
          >
            <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden="true" />
          </Button>
        }
      />

      {loading && !data && (
        <div className="space-y-3" aria-busy="true" aria-label={t('common.loading')}>
          <Skeleton className="h-40 rounded-[22px]" />
          <Skeleton className="h-56 rounded-[22px]" />
          <Skeleton className="h-28 rounded-[22px]" />
          <Skeleton className="h-28 rounded-[22px]" />
        </div>
      )}

      {!loading && errorCode && !data && (
        <InlineError code={errorCode} onRetry={() => void load(false)} />
      )}

      {data && (
        <CollectionContent data={data} nameFor={nameFor} lang={i18n.language} />
      )}
    </div>
  );
}

function CollectionContent({
  data,
  nameFor,
  lang,
}: {
  data: CollectionResponse;
  nameFor: (nameKey: string, fallback: string) => string;
  lang: string;
}) {
  const { t } = useTranslation();
  const { achievements, cosmetics, stages, seasons } = data;

  return (
    <div className="space-y-4">
      {/* 成就 */}
      <section data-testid="collection-achievements" aria-labelledby="collection-achievements-title">
        <Card>
          <SectionHeader
            id="collection-achievements-title"
            icon={<Trophy className="size-[18px]" aria-hidden="true" />}
            tone="bg-grad-gold"
            title={t('collection.achievements')}
            countText={t('collection.unlocked', {
              unlocked: achievements.unlockedCount,
              total: achievements.totalCount,
            })}
            countTestId="collection-achievements-count"
            badgeText={`${achievements.unlockedCount}/${achievements.totalCount}`}
          />
          <CardContent className="space-y-3">
            <progress
              className="h-2 w-full accent-primary"
              aria-label={t('collection.unlocked', {
                unlocked: achievements.unlockedCount,
                total: achievements.totalCount,
              })}
              max={Math.max(1, achievements.totalCount)}
              value={Math.min(achievements.unlockedCount, achievements.totalCount)}
            />
            {achievements.items.length === 0 ? (
              <p
                data-testid="collection-achievements-empty"
                className="rounded-[14px] bg-[var(--surface-2)] px-3.5 py-4 text-center text-[13px] text-muted-foreground tabular-nums"
              >
                {t('collection.emptyAchievements')} · 0 / {achievements.totalCount}
              </p>
            ) : (
              <ul className="space-y-2" data-testid="collection-achievement-list">
                {achievements.items.map((item, index) => (
                  <AchievementRow
                    key={item.code}
                    item={item}
                    name={nameFor(item.nameKey, item.code)}
                    lang={lang}
                    index={index}
                  />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      {/* 装饰 */}
      <section data-testid="collection-cosmetics" aria-labelledby="collection-cosmetics-title">
        <Card>
          <SectionHeader
            id="collection-cosmetics-title"
            icon={<Sparkles className="size-[18px]" aria-hidden="true" />}
            tone="bg-grad-warm"
            title={t('collection.cosmetics')}
            countText={t('collection.owned', {
              owned: cosmetics.ownedCount,
              total: cosmetics.totalCount,
            })}
            countTestId="collection-cosmetics-count"
            badgeText={`${cosmetics.ownedCount}/${cosmetics.totalCount}`}
          />
          <CardContent className="space-y-3">
            <progress
              className="h-2 w-full accent-primary"
              aria-label={t('collection.owned', {
                owned: cosmetics.ownedCount,
                total: cosmetics.totalCount,
              })}
              max={Math.max(1, cosmetics.totalCount)}
              value={Math.min(cosmetics.ownedCount, cosmetics.totalCount)}
            />
            {cosmetics.items.length === 0 ? (
              <p
                data-testid="collection-cosmetics-empty"
                className="rounded-[14px] bg-[var(--surface-2)] px-3.5 py-4 text-center text-[13px] text-muted-foreground tabular-nums"
              >
                {t('collection.emptyCosmetics')} · 0 / {cosmetics.totalCount}
              </p>
            ) : (
              <ul className="grid grid-cols-2 gap-2.5" data-testid="collection-cosmetic-list">
                {cosmetics.items.map((item, index) => (
                  <CosmeticRow
                    key={item.code}
                    item={item}
                    name={nameFor(item.nameKey, item.code)}
                    index={index}
                  />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      {/* 闯关 */}
      <section data-testid="collection-stages" aria-labelledby="collection-stages-title">
        <Card>
          <SectionHeader
            id="collection-stages-title"
            icon={<Flag className="size-[18px]" aria-hidden="true" />}
            tone="bg-grad-success"
            title={t('collection.stages')}
            countText={t('collection.cleared', {
              cleared: stages.clearedCount,
              total: stages.totalCount,
            })}
            countTestId="collection-stages-count"
            badgeText={`${stages.clearedCount}/${stages.totalCount}`}
          />
          <CardContent className="space-y-3">
            <progress
              className="h-2 w-full accent-primary"
              aria-label={t('collection.cleared', {
                cleared: stages.clearedCount,
                total: stages.totalCount,
              })}
              max={Math.max(1, stages.totalCount)}
              value={Math.min(stages.clearedCount, stages.totalCount)}
            />
            {stages.totalCount === 0 ? (
              <p
                data-testid="collection-stages-empty"
                className="text-[13px] text-muted-foreground tabular-nums"
              >
                {t('collection.emptyStages')} · 0 / 0
              </p>
            ) : (
              <p className="text-[13px] leading-relaxed text-muted-foreground tabular-nums">
                {t('collection.stageDetail', {
                  cleared: stages.clearedCount,
                  total: stages.totalCount,
                })}
              </p>
            )}
          </CardContent>
        </Card>
      </section>

      {/* 赛季 */}
      <section data-testid="collection-seasons" aria-labelledby="collection-seasons-title">
        <Card>
          <SectionHeader
            id="collection-seasons-title"
            icon={<CalendarRange className="size-[18px]" aria-hidden="true" />}
            tone="bg-grad-cool"
            title={t('collection.seasons')}
            countText={t('collection.claimedTasks', { count: seasons.claimedTaskCount })}
            countTestId="collection-seasons-count"
            badgeText={String(seasons.claimedTaskCount)}
          />
          <CardContent className="space-y-2">
            <p
              data-testid="collection-seasons-total"
              className="text-[26px] leading-none font-bold tabular-nums"
            >
              {seasons.claimedTaskCount}
            </p>
            <p className="text-[13px] leading-relaxed text-muted-foreground tabular-nums">
              {seasons.claimedTaskCount === 0
                ? t('collection.emptySeasons')
                : t('collection.seasonDetail', { count: seasons.claimedTaskCount })}
            </p>
          </CardContent>
        </Card>
      </section>

      <p
        data-testid="collection-readonly"
        className="px-1 text-[12.5px] leading-relaxed text-muted-foreground"
      >
        {t('collection.readOnlyNote')}
      </p>
    </div>
  );
}

function AchievementRow({
  item,
  name,
  lang,
  index,
}: {
  item: CollectionAchievementItem;
  name: string;
  lang: string;
  index: number;
}) {
  const { t } = useTranslation();
  return (
    <li
      data-testid={`collection-achievement-${item.code}`}
      data-unlocked={item.unlocked ? 'true' : 'false'}
      style={{ '--i': Math.min(index, 8) } as React.CSSProperties}
      className="stagger-item flex min-h-[44px] items-center justify-between gap-3 rounded-[14px] border border-border/60 bg-[var(--surface-2)] px-3 py-2.5"
    >
      <div className="min-w-0">
        <h3
          className={cn(
            'text-[14px] leading-snug font-semibold break-words',
            !item.unlocked && 'text-muted-foreground',
          )}
        >
          {name}
        </h3>
        {item.unlocked && item.unlockedAt && (
          <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground tabular-nums">
            {t('collection.unlockedAt', { time: formatUtc7DateTime(item.unlockedAt, lang) })}
          </p>
        )}
        {item.unlocked && !item.unlockedAt && (
          <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
            {t('collection.unlockedNoTime')}
          </p>
        )}
      </div>
      <Badge
        variant={item.unlocked ? 'success' : 'secondary'}
        data-testid={`collection-achievement-status-${item.code}`}
        className="shrink-0"
      >
        {t(item.unlocked ? 'collection.achievementUnlocked' : 'collection.achievementLocked')}
      </Badge>
    </li>
  );
}

function CosmeticRow({
  item,
  name,
  index,
}: {
  item: CollectionCosmeticItem;
  name: string;
  index: number;
}) {
  const { t } = useTranslation();
  return (
    <li
      data-testid={`collection-cosmetic-${item.code}`}
      data-owned={item.owned ? 'true' : 'false'}
      data-cosmetic-item-type={item.type}
      style={{ '--i': Math.min(index, 8) } as React.CSSProperties}
      className={cn(
        'stagger-item flex min-h-[64px] items-center gap-2.5 rounded-[14px] border px-2.5 py-2',
        item.owned
          ? 'border-border/60 bg-[var(--surface-2)]'
          : 'border-border/50 bg-transparent',
      )}
    >
      <CosmeticIcon
        type={item.type}
        assetKey={item.assetKey}
        title={name}
        className={cn('size-9', !item.owned && 'opacity-40 grayscale')}
      />
      <div className="min-w-0 flex-1">
        <h3
          className={cn(
            'text-[13px] leading-snug font-semibold break-words',
            !item.owned && 'text-muted-foreground',
          )}
        >
          {name}
        </h3>
        <Badge
          variant={item.owned ? 'success' : 'secondary'}
          data-testid={`collection-cosmetic-status-${item.code}`}
          className="mt-1 text-[11px]"
        >
          {t(item.owned ? 'collection.cosmeticOwned' : 'collection.cosmeticNotOwned')}
        </Badge>
      </div>
    </li>
  );
}
