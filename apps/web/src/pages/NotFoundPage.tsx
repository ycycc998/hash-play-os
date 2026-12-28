import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { EmptyState } from '@web/components/EmptyState';
import { Button } from '@web/components/ui/button';

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon={<Compass className="size-5" aria-hidden="true" />}
      title={t('notFound.title')}
      description={t('notFound.desc')}
      action={
        <Button asChild size="sm">
          <Link to="/">{t('notFound.home')}</Link>
        </Button>
      }
    />
  );
}
