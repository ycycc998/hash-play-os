import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { API_PATHS } from '@hash-play/shared-types';
import { QrCode, RefreshCw } from 'lucide-react';
import { Button } from '@web/components/ui/button';
import { Skeleton } from '@web/components/ui/skeleton';
import { useAuth } from '@web/contexts/AuthContext';
import { cn } from '@web/lib/utils';

interface QrImageProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASS = {
  sm: 'w-28',
  md: 'w-40',
  lg: 'w-56',
} as const;

/**
 * 邀请二维码：二维码由后端生成（GET /api/invite/qr.png）。
 * 接口需要 Authorization，<img src> 无法带头，所以 fetch 成 blob 再用 object URL 展示。
 */
export function QrImage({ size = 'md', className }: QrImageProps) {
  const { t } = useTranslation();
  const { request } = useAuth();
  const [objectUrl, setObjectUrl] = React.useState<string | null>(null);
  const [state, setState] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setState('loading');
    setObjectUrl(null);

    (async () => {
      try {
        const blob = await request<Blob>(API_PATHS.inviteQrPng, { responseType: 'blob' });
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
        setState('ready');
      } catch {
        if (active) setState('error');
      }
    })();

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [request, reloadKey]);

  return (
    <div
      className={cn(
        'relative flex aspect-square shrink-0 items-center justify-center overflow-hidden rounded-[18px] border border-border/70 bg-white p-2.5 shadow-[var(--shadow-card)] ring-1 ring-black/5',
        SIZE_CLASS[size],
        className,
      )}
    >
      {state === 'loading' && <Skeleton className="size-full rounded-xl bg-slate-200" />}
      {state === 'ready' && objectUrl && (
        <img src={objectUrl} alt={t('share.qrAlt')} className="size-full rounded-lg object-contain" />
      )}
      {state === 'error' && (
        <div className="flex flex-col items-center gap-2 text-center text-slate-500">
          <QrCode className="size-8 opacity-50" aria-hidden="true" />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            <RefreshCw aria-hidden="true" />
            {t('common.retry')}
          </Button>
        </div>
      )}
    </div>
  );
}
