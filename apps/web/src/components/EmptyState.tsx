import * as React from 'react';
import { cn } from '@web/lib/utils';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'apple-grouped flex flex-col items-center justify-center px-6 py-10 text-center',
        className,
      )}
    >
      <div className="bg-grad-soft mb-3 inline-flex size-14 items-center justify-center rounded-[18px] text-primary ring-1 ring-primary/10 ring-inset">
        {icon}
      </div>
      <h2 className="text-[17px] font-semibold">{title}</h2>
      {description && (
        <p className="mt-1.5 max-w-[280px] text-[14px] leading-relaxed text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
