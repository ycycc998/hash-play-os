import * as React from 'react';
import { cn } from '@web/lib/utils';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
}

/** Large-title header: 30px/700 title + short brand gradient bar carries hierarchy, no boxes. */
export function PageHeader({ title, subtitle, action, className }: PageHeaderProps) {
  return (
    <div className={cn('mb-5 flex items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h1 className="text-[30px] leading-[1.12] font-bold text-foreground">{title}</h1>
        <span aria-hidden="true" className="mt-2 block h-1 w-8 rounded-full bg-grad-brand" />
        {subtitle && (
          <p className="mt-2 max-w-[36ch] text-[14px] leading-relaxed text-muted-foreground">{subtitle}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
