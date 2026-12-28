import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Coins, Gamepad2, ListChecks } from 'lucide-react';
import { EmptyState } from '@web/components/EmptyState';
import { Badge } from '@web/components/ui/badge';
import { Button } from '@web/components/ui/button';
import { Card, CardContent } from '@web/components/ui/card';

const FEATURES = {
  games: { icon: Gamepad2 },
  points: { icon: Coins },
  tasks: { icon: ListChecks },
} as const;

type FeatureKey = keyof typeof FEATURES;

function isFeatureKey(value: string | undefined): value is FeatureKey {
  return value === 'games' || value === 'points' || value === 'tasks';
}

/**
 * M2/M3 功能占位页：只显示「即将开放」与路线图说明。
 * 红线：不发任何业务请求、不展示任何虚构数据或假入口。
 */
export function ComingSoonPage() {
  const { t } = useTranslation();
  const { feature } = useParams();

  if (!isFeatureKey(feature)) {
    return (
      <EmptyState
        icon={<Gamepad2 className="size-5" aria-hidden="true" />}
        title={t('comingSoon.notFoundTitle')}
        description={t('comingSoon.notFoundDesc')}
        action={
          <Button asChild size="sm">
            <Link to="/">{t('comingSoon.backHome')}</Link>
          </Button>
        }
      />
    );
  }

  const Icon = FEATURES[feature].icon;
  const base = `comingSoon.${feature}`;

  return (
    <div className="animate-fade-in">
      <Card className="overflow-hidden">
        <div className="brand-gradient relative flex flex-col items-center px-5 pt-8 pb-7 text-center text-white">
          <div className="pointer-events-none absolute -top-10 -right-8 size-36 rounded-full bg-white/12 blur-2xl" />
          <span className="relative inline-flex size-14 items-center justify-center rounded-2xl border border-white/20 bg-white/15">
            <Icon className="size-6" aria-hidden="true" />
          </span>
          <Badge className="relative mt-4 bg-white/20 text-white hover:bg-white/20">
            {t('comingSoon.badge')}
          </Badge>
          <h1 className="relative mt-2.5 text-[22px] leading-tight font-bold">{t(`${base}.title`)}</h1>
          <p className="relative mt-1 text-[12px] text-white/70">
            {t('comingSoon.phase', { phase: t(`${base}.phase`) })}
          </p>
        </div>
        <CardContent className="space-y-3 pt-5">
          <p className="text-[13.5px] leading-relaxed text-foreground">{t(`${base}.desc`)}</p>
          <p className="rounded-xl bg-secondary/60 px-3.5 py-3 text-[12.5px] leading-relaxed text-muted-foreground">
            {t(`${base}.note`)}
          </p>
          <Button asChild variant="outline" className="mt-1 w-full">
            <Link to="/">
              <ArrowLeft aria-hidden="true" />
              {t('comingSoon.backHome')}
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
