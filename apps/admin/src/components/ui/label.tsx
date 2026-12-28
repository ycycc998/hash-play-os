import * as React from 'react';
import { cn } from '@admin/lib/utils';

function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return (
    <label
      data-slot="label"
      className={cn('text-[13px] leading-none font-medium text-foreground select-none', className)}
      {...props}
    />
  );
}

export { Label };
