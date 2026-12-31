import { Hash } from 'lucide-react';
import { cn } from '@web/lib/utils';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  withText?: boolean;
  className?: string;
}

export function BrandMark({ size = 'md', withText = true, className }: BrandMarkProps) {
  const box =
    size === 'sm' ? 'size-8 rounded-[11px]' : size === 'lg' ? 'size-14 rounded-[18px]' : 'size-9 rounded-[12px]';
  const icon = size === 'sm' ? 'size-[18px]' : size === 'lg' ? 'size-7' : 'size-5';
  const text = size === 'sm' ? 'text-[14px]' : size === 'lg' ? 'text-xl' : 'text-base';

  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <span
        className={cn(
          'bg-grad-brand inline-flex shrink-0 items-center justify-center text-white shadow-[0_8px_18px_-8px_rgba(79,70,229,0.85)] ring-1 ring-white/25 ring-inset',
          box,
        )}
      >
        <Hash className={icon} strokeWidth={2.6} aria-hidden="true" />
      </span>
      {withText && (
        <span className={cn('font-bold tracking-[0.06em] whitespace-nowrap', text)}>
          HASH <span className="text-grad-brand">PLAY</span>
        </span>
      )}
    </div>
  );
}
