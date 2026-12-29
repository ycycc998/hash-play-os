import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { Info, Send } from 'lucide-react';
import { CopyButton } from '@web/components/CopyButton';
import { PageHeader } from '@web/components/PageHeader';
import { QrImage } from '@web/components/QrImage';
import { Button } from '@web/components/ui/button';
import { Card, CardContent } from '@web/components/ui/card';
import { useAuth } from '@web/contexts/AuthContext';
import { buildChannelInviteLink, trackClientEvent } from '@web/lib/growth';
import { buildTelegramShareUrl } from '@web/lib/share';
import { openTelegramShare } from '@web/lib/telegram';
import { botUsernameFromLink } from '@web/lib/utils';

export function SharePage() {
  const { t } = useTranslation();
  const { invite, request } = useAuth();
  const code = invite?.code ?? null;

  // 分享面板曝光（渠道归属由 startapp 的 --<渠道> 决定；这里只记分享类型）
  React.useEffect(() => {
    if (!code) return;
    trackClientEvent(request, 'share_open', { shareType: 'invite' });
  }, [code, request]);

  if (!invite) return null;

  const handleShare = () => {
    // 分享动作才带渠道后缀：邀请码--dm（Telegram 分享面板）
    const link = buildChannelInviteLink(invite, 'dm');
    const url = buildTelegramShareUrl(link, t('share.shareText', { code: invite.code }));
    trackClientEvent(request, 'share_click', { shareType: 'invite', channel: 'dm' });
    openTelegramShare(url);
  };

  const steps = [
    { title: t('share.step1Title'), desc: t('share.step1Desc') },
    { title: t('share.step2Title'), desc: t('share.step2Desc', { bot: botUsernameFromLink(invite.link) }) },
    { title: t('share.step3Title'), desc: t('share.step3Desc') },
  ];

  return (
    <div className="animate-fade-in">
      <PageHeader title={t('share.title')} subtitle={t('share.subtitle')} />

      <Card>
        <CardContent className="flex flex-col items-center pt-6">
          <QrImage size="lg" />
          <div className="mt-4 flex flex-col items-center">
            <span className="text-[11px] tracking-wide text-muted-foreground uppercase">
              {t('share.inviteCodeLabel')}
            </span>
            <span className="mt-1 font-mono text-2xl font-bold tracking-[0.2em]">{invite.code}</span>
          </div>

          <div className="mt-5 w-full rounded-xl border border-border/70 bg-secondary/60 p-3">
            <div className="text-[11px] font-medium text-muted-foreground">{t('share.linkLabel')}</div>
            <div className="mt-1 font-mono text-[12px] leading-relaxed break-all text-foreground select-all">
              {invite.link}
            </div>
          </div>

          <div className="mt-3 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
            <Button type="button" onClick={handleShare}>
              <Send aria-hidden="true" />
              {t('share.telegramShare')}
            </Button>
            <CopyButton value={invite.link}>
              {t('share.copyLink')}
            </CopyButton>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardContent className="pt-4">
          <div className="flex items-start gap-2.5 rounded-xl bg-accent/70 px-3.5 py-3 text-[13px] leading-relaxed text-accent-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span className="font-medium">{t('share.howNote')}</span>
          </div>

          <h2 className="mt-4 mb-3 text-[14px] font-semibold">{t('share.howTitle')}</h2>
          <ol className="space-y-3.5">
            {steps.map((step, index) => (
              <li key={step.title} className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/12 text-[12px] font-bold text-primary">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <div className="text-[13.5px] leading-snug font-semibold">{step.title}</div>
                  <div className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
                    {step.desc}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}
