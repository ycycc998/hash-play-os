import { PointsSummary } from './PointsPage';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { BarChart3, Copy, Gamepad2, Globe, Send, Trophy } from 'lucide-react';
import { AdsSlot } from '@web/components/AdsSlot';
import { Avatar } from '@web/components/Avatar';
import { CopyButton } from '@web/components/CopyButton';
import { FeaturedTodayCard } from '@web/components/FeaturedTodayCard';
import { HomeExternalCard, HomeLinkCard } from '@web/components/HomeEntryCard';
import { InviterBanner } from '@web/components/InviterBanner';
import { InviteStatsCards } from '@web/components/InviteStatsCards';
import { PageHeader } from '@web/components/PageHeader';
import { QrImage } from '@web/components/QrImage';
import { StreakCapsule } from '@web/components/StreakCapsule';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@web/components/ui/card';
import { Skeleton } from '@web/components/ui/skeleton';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { useFeatureFlags } from '@web/contexts/FeatureFlagsContext';
import { buildChannelInviteLink, trackClientEvent } from '@web/lib/growth';
import { buildTelegramShareUrl, copyToClipboard } from '@web/lib/share';
import { getTelegramUser, hapticSuccess, openExternalLink, openTelegramShare } from '@web/lib/telegram';

/** 外部站点入口（创始人指定保留在首页游戏大厅下方） */
export const RHINOXCOIN_URL = 'https://www.rhinoxcoin.com';

export function HomePage() {
  const { t } = useTranslation();
  const { user, invite, refreshMe, request } = useAuth();
  const { toast } = useToast();
  const flags = useFeatureFlags();
  const seasonsEnabled = flags.enabled('v11.seasons');
  const leaderboardEnabled = flags.enabled('v11.leaderboard');

  React.useEffect(() => {
    const refresh = () => {
      void refreshMe().catch(() => undefined);
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refreshMe]);

  if (!user || !invite) {
    return (
      <div className="space-y-4" aria-hidden="true">
        <Skeleton className="h-8 w-28 rounded-full" />
        <Skeleton className="h-44 rounded-[26px]" />
        <Skeleton className="h-56 rounded-[22px]" />
        <Skeleton className="h-28 rounded-[22px]" />
      </div>
    );
  }

  const photoUrl = getTelegramUser()?.photo_url ?? null;

  const handleShare = () => {
    const link = buildChannelInviteLink(invite, 'dm');
    trackClientEvent(request, 'share_click', { shareType: 'invite', channel: 'dm' });
    openTelegramShare(buildTelegramShareUrl(link, t('share.shareText', { code: invite.code })));
  };

  const handleCopyUserId = async () => {
    const ok = await copyToClipboard(user.id);
    if (ok) {
      hapticSuccess();
      toast(t('common.copied'), 'success');
    } else {
      toast(t('common.copyFailed'), 'error');
    }
  };

  return (
    <div className="page-enter space-y-6">
      <div className="apple-reveal">
        <PageHeader title={t('nav.home')} />
      </div>

      <div className="apple-reveal apple-reveal-1 space-y-3">
        <PointsSummary />
        {/* V1.1 M5-F02：连签胶囊（v11.streak 关闭时不渲染、不发请求） */}
        <StreakCapsule />
      </div>

      <InviterBanner />

      <section
        aria-labelledby="home-identity-title"
        className="apple-reveal apple-reveal-2 apple-grouped p-5"
      >
        <div className="flex items-center gap-4">
          <span className="bg-grad-brand inline-flex shrink-0 rounded-full p-[2px] shadow-[0_8px_20px_-10px_rgba(79,70,229,0.8)]">
            <Avatar
              name={user.displayName}
              photoUrl={photoUrl}
              className="size-14 border-2 border-card bg-secondary text-lg"
            />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id="home-identity-title"
              className="truncate text-[22px] leading-tight font-bold"
            >
              {user.displayName}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
              {user.username ? (
                <span className="truncate">@{user.username}</span>
              ) : (
                <span>{t('me.noUsername')}</span>
              )}
              {user.invitedBy && (
                <Badge variant="accent" className="font-medium">
                  {t('home.boundInviter')}
                </Badge>
              )}
            </div>
          </div>
        </div>

        <div className="mt-5 rounded-[16px] border border-border/60 bg-[var(--surface-2)] p-3.5">
          <div className="text-[11px] font-semibold text-muted-foreground">
            {t('home.platformUserId')}
          </div>
          <div className="mt-1.5 flex items-start justify-between gap-2">
            <span
              data-testid="platform-user-id"
              className="font-mono text-[12px] leading-snug break-all text-foreground/90 select-all"
            >
              {user.id}
            </span>
            <button
              type="button"
              onClick={() => void handleCopyUserId()}
              aria-label={`${t('common.copy')} ${t('home.platformUserId')}`}
              className="apple-press inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <Copy className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <Card className="apple-reveal apple-reveal-3">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle>{t('home.inviteCode')}</CardTitle>
            <span className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-foreground">{t('share.inviteCodeLabel')}</span>
          </div>
        </CardHeader>
        <CardContent className="flex items-center gap-4">
          <QrImage size="md" />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="text-grad-brand font-mono text-[24px] leading-none font-bold tracking-[0.12em] break-all">
              {invite.code}
            </div>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">{t('home.qrHint')}</p>
            <div className="mt-3 flex flex-col gap-2">
              <Button type="button" size="sm" className="w-full" onClick={handleShare}>
                <Send aria-hidden="true" />
                {t('home.shareButton')}
              </Button>
              <CopyButton value={invite.link} size="sm" className="w-full">
                {t('home.copyLink')}
              </CopyButton>
            </div>
          </div>
        </CardContent>
      </Card>

      <section className="apple-scroll-reveal" aria-labelledby="home-stats-title">
        <div className="mb-3">
          <h2 id="home-stats-title" className="text-[20px] leading-tight font-semibold">
            {t('home.statsTitle')}
          </h2>
          <span aria-hidden="true" className="mt-1.5 block h-1 w-6 rounded-full bg-grad-brand" />
          <p className="mt-2 text-[13px] text-muted-foreground">{t('home.statsSubtitle')}</p>
        </div>
        <InviteStatsCards stats={invite.stats} />
      </section>

      <section className="apple-scroll-reveal" aria-labelledby="home-entries-title">
        <div className="mb-3">
          <h2 id="home-entries-title" className="text-[20px] leading-tight font-semibold">
            {t('home.entriesTitle')}
          </h2>
          <span aria-hidden="true" className="mt-1.5 block h-1 w-6 rounded-full bg-grad-brand" />
        </div>
        <div className="space-y-3">
          {/* V1.1 M5-F04：今日精选卡片（v11.featured 关闭或 gameCode=null 时整卡不渲染） */}
          <FeaturedTodayCard testId="home-featured-card" />
          {leaderboardEnabled && (
            <HomeLinkCard
              to="/leaderboard"
              testId="home-leaderboard-link"
              icon={<BarChart3 className="size-6" aria-hidden="true" />}
              tone="cool"
              title={t('leaderboard.title')}
              badge={t('leaderboard.weeklyBadge')}
              description={t('leaderboard.subtitle')}
            />
          )}
          {seasonsEnabled && (
            <HomeLinkCard
              to="/season"
              testId="home-season-link"
              icon={<Trophy className="size-6" aria-hidden="true" />}
              tone="warm"
              title={t('seasons.title')}
              badge={t('seasons.freeBadge')}
              description={t('seasons.subtitle')}
            />
          )}
          <HomeLinkCard
            to="/games"
            testId="home-game-lobby-link"
            icon={<Gamepad2 className="size-6" aria-hidden="true" />}
            tone="brand"
            title={t('home.gameLobby')}
            badge={t('games.enabled')}
            description={t('games.free')}
          />
          <HomeExternalCard
            href={RHINOXCOIN_URL}
            testId="home-rhinoxcoin-link"
            icon={<Globe className="size-6" aria-hidden="true" />}
            tone="cool"
            title={t('home.externalSite.title')}
            badge={t('home.externalSite.badge')}
            description={t('home.externalSite.description')}
            onOpen={openExternalLink}
          />
        </div>
      </section>

      {/* M4-F11：放在页面末尾，异步出现也不会推动已有内容；flag 关闭时不渲染、不发请求 */}
      <AdsSlot slotType="banner" />
    </div>
  );
}
