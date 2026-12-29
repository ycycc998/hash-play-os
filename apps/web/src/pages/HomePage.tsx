import { PointsSummary } from './PointsPage';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ChevronRight, Copy, Gamepad2, Send } from 'lucide-react';
import { Avatar } from '@web/components/Avatar';
import { CopyButton } from '@web/components/CopyButton';
import { InviterBanner } from '@web/components/InviterBanner';
import { InviteStatsCards } from '@web/components/InviteStatsCards';
import { QrImage } from '@web/components/QrImage';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@web/components/ui/card';
import { Skeleton } from '@web/components/ui/skeleton';
import { useToast } from '@web/components/ui/toast';
import { useAuth } from '@web/contexts/AuthContext';
import { buildChannelInviteLink, trackClientEvent } from '@web/lib/growth';
import { buildTelegramShareUrl, copyToClipboard } from '@web/lib/share';
import { getTelegramUser, hapticSuccess, openTelegramShare } from '@web/lib/telegram';

export function HomePage() {
  const { t } = useTranslation();
  const { user, invite, refreshMe, request } = useAuth();
  const { toast } = useToast();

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
        <Skeleton className="h-44 rounded-3xl" />
        <Skeleton className="h-56 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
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
    <div className="animate-fade-in">
      <PointsSummary />
      <div className="mt-4">
        <InviterBanner />
      </div>
      <section className="brand-gradient relative overflow-hidden rounded-3xl p-5 text-white shadow-lg shadow-primary/25">
        <div className="pointer-events-none absolute -top-16 -right-12 size-48 rounded-full bg-white/12 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-20 -left-10 size-44 rounded-full bg-black/15 blur-2xl" />

        <div className="relative flex items-center gap-3.5">
          <Avatar
            name={user.displayName}
            photoUrl={photoUrl}
            className="size-14 border-2 border-white/25 bg-white/15 text-lg text-white"
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-lg leading-tight font-bold">{user.displayName}</div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-white/75">
              {user.username ? (
                <span className="truncate">@{user.username}</span>
              ) : (
                <span>{t('me.noUsername')}</span>
              )}
              {user.invitedBy && (
                <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-medium text-white">
                  {t('home.boundInviter')}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="relative mt-5 rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur-sm">
          <div className="text-[10px] font-medium tracking-[0.14em] text-white/65 uppercase">
            {t('home.platformUserId')}
          </div>
          <div className="mt-1 flex items-start justify-between gap-2">
            <span
              data-testid="platform-user-id"
              className="font-mono text-[12px] leading-snug break-all text-white/95 select-all"
            >
              {user.id}
            </span>
            <button
              type="button"
              onClick={() => void handleCopyUserId()}
              aria-label={`${t('common.copy')} ${t('home.platformUserId')}`}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none"
            >
              <Copy className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      <Card className="mt-4">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle>{t('home.inviteCode')}</CardTitle>
            <span className="text-[11px] text-muted-foreground">{t('share.inviteCodeLabel')}</span>
          </div>
        </CardHeader>
        <CardContent className="flex items-center gap-4">
          <QrImage size="md" />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="font-mono text-[22px] leading-none font-bold tracking-[0.16em] break-all">
              {invite.code}
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">{t('home.qrHint')}</p>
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

      <section className="mt-6">
        <div className="mb-3">
          <h2 className="text-[15px] font-semibold">{t('home.statsTitle')}</h2>
          <p className="mt-0.5 text-[12px] text-muted-foreground">{t('home.statsSubtitle')}</p>
        </div>
        <InviteStatsCards stats={invite.stats} />
      </section>

      <Link
        to="/games"
        className="mt-6 flex items-center gap-3.5 rounded-2xl border border-border/70 bg-card p-4 transition-colors hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.99]"
      >
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
          <Gamepad2 className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="text-[15px] font-semibold">{t('home.gameLobby')}</span>
            <Badge variant="warning">{t('games.enabled')}</Badge>
          </span>
          <span className="mt-1 block text-[12px] leading-relaxed text-muted-foreground">
            {t('games.free')}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
    </div>
  );
}
