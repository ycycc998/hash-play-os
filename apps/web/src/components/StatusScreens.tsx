import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Loader2, RefreshCw, ShieldBan } from 'lucide-react';
import { Button } from '@web/components/ui/button';
import { Card, CardContent } from '@web/components/ui/card';
import { useAuth } from '@web/contexts/AuthContext';
import { errorCodeToI18nKey } from '@web/lib/errors';
import { BrandMark } from './BrandMark';

export function LoadingScreen({ title, description }: { title?: string; description?: string }) {
  const { t } = useTranslation();
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col items-center justify-center bg-background px-6 text-center">
      <BrandMark size="lg" withText={false} />
      <Loader2 className="mt-6 size-5 animate-spin text-primary" aria-hidden="true" />
      <p className="mt-3 text-[15px] font-semibold">{title ?? t('auth.loadingTitle')}</p>
      <p className="mt-1 text-[13px] text-muted-foreground">{description ?? t('auth.loadingDesc')}</p>
    </div>
  );
}

export function BannedScreen() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col items-center justify-center bg-background px-6 text-center">
      <div className="inline-flex size-16 items-center justify-center rounded-3xl bg-destructive/10 text-destructive">
        <ShieldBan className="size-8" aria-hidden="true" />
      </div>
      <h1 className="mt-5 text-xl font-bold">{t('auth.bannedTitle')}</h1>
      <p className="mt-2 max-w-[300px] text-[14px] leading-relaxed text-muted-foreground">
        {t('auth.bannedDesc')}
      </p>
      <div className="mt-5 w-full max-w-[300px] rounded-xl border border-destructive/20 bg-destructive/8 px-4 py-3 text-[13px] text-destructive">
        {t('errors.USER_BANNED')}
      </div>
    </div>
  );
}

interface ErrorScreenProps {
  title?: string;
  description?: string;
  code?: string | null;
}

export function ErrorScreen({ title, description, code }: ErrorScreenProps) {
  const { t } = useTranslation();
  const { retry } = useAuth();
  const codeKey = errorCodeToI18nKey(code);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col items-center justify-center bg-background px-6 text-center">
      <div className="inline-flex size-16 items-center justify-center rounded-3xl bg-warning/12 text-warning">
        <AlertCircle className="size-8" aria-hidden="true" />
      </div>
      <h1 className="mt-5 text-xl font-bold">{title ?? t('auth.errorTitle')}</h1>
      <p className="mt-2 max-w-[300px] text-[14px] leading-relaxed text-muted-foreground">
        {description ?? t(codeKey)}
      </p>
      <Button type="button" className="mt-6 min-w-36" onClick={retry}>
        <RefreshCw aria-hidden="true" />
        {t('common.retry')}
      </Button>
    </div>
  );
}

export function InlineError({
  code,
  onRetry,
  className,
}: {
  code: string | null | undefined;
  onRetry?: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <Card className={className}>
      <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
        <div className="inline-flex size-11 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
          <AlertCircle className="size-5" aria-hidden="true" />
        </div>
        <div>
          <p className="text-[14px] font-semibold">{t('common.errorTitle')}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{t(errorCodeToI18nKey(code))}</p>
        </div>
        {onRetry && (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw aria-hidden="true" />
            {t('common.retry')}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
