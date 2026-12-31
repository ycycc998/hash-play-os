import * as React from 'react';
import { Slot } from 'radix-ui';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@web/lib/utils';

/**
 * Capsule button (≥44px touch target, gradient primary CTA, visible hover/press/focus).
 * One gradient (primary) action per view; secondary actions use neutral/outline surfaces.
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full text-[15px] font-semibold transition-[transform,filter,background-color,color,border-color,box-shadow] duration-[160ms] ease-[cubic-bezier(0.32,0.72,0,1)] outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-45 disabled:shadow-none active:scale-[0.97] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'bg-grad-primary text-white shadow-[0_10px_22px_-12px_rgba(79,70,229,0.85)] hover:brightness-110',
        destructive:
          'bg-[linear-gradient(135deg,#dc2626_0%,#e11d48_100%)] text-white shadow-[0_10px_22px_-12px_rgba(220,38,38,0.8)] hover:brightness-110',
        outline:
          'border border-border bg-card text-foreground hover:border-primary/25 hover:bg-secondary/70',
        secondary: 'bg-secondary text-secondary-foreground hover:brightness-95',
        ghost: 'text-foreground hover:bg-secondary/70',
        link: 'rounded-lg text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-11 px-5',
        sm: 'h-11 px-4 text-[13px]',
        lg: 'h-12 px-6 text-[16px]',
        icon: 'size-11',
        'icon-sm': 'size-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ComponentProps<'button'>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : 'button';
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
