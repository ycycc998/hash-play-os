import * as React from 'react';
import { cn } from '@web/lib/utils';

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn('skeleton-pulse rounded-xl bg-secondary', className)}
      {...props}
    />
  );
}

export { Skeleton };
