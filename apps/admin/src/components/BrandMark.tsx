import { Hash } from 'lucide-react';
import { cn } from '@admin/lib/utils';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  withText?: boolean;
  className?: string;
}

export function BrandMark({ size = 'md', withText = true, className }: BrandMarkProps) {
  const box =
    size === 'sm' ? 'size-7 rounded-[9px]' : size === 'lg' ? 'size-12 rounded-2xl' : 'size-8 rounded-[10px]';
  const icon = size === 'sm' ? 'size-4' : size === 'lg' ? 'size-6' : 'size-[18px]';
  const text = size === 'sm' ? 'text-[13px]' : size === 'lg' ? 'text-xl' : 'text-sm';

  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <span
        className={cn(
          'brand-gradient inline-flex shrink-0 items-center justify-center text-white shadow-sm shadow-primary/30',
          box,
        )}
      >
        <Hash className={icon} strokeWidth={2.5} aria-hidden="true" />
      </span>
      {withText && (
        <span className={cn('font-bold tracking-[0.08em] whitespace-nowrap', text)}>HASH PLAY</span>
      )}
    </div>
  );
}
