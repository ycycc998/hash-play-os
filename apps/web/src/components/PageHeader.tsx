import * as React from 'react';
import { cn } from '@web/lib/utils';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
}

/** Large-title navigation header (HIG-style): typography carries hierarchy, no boxes. */
export function PageHeader({ title, subtitle, action, className }: PageHeaderProps) {
  return (
    <div className={cn('mb-5 flex items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h1 className="text-[28px] leading-[1.15] font-semibold">{title}</h1>
        {subtitle && (
          <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{subtitle}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
