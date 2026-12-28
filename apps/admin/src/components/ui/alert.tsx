import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@admin/lib/utils';

const alertVariants = cva(
  'flex w-full items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[13px] leading-relaxed',
  {
    variants: {
      variant: {
        default: 'border-border bg-secondary/60 text-foreground',
        info: 'border-primary/20 bg-accent/70 text-accent-foreground',
        warning: 'border-warning/25 bg-warning/10 text-warning',
        destructive: 'border-destructive/20 bg-destructive/8 text-destructive',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

function Alert({
  className,
  variant,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof alertVariants>) {
  return (
    <div
      role="alert"
      data-slot="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Alert, alertVariants };
