import * as React from 'react';
import { AlertTriangle, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent } from '@admin/components/ui/card';
import { Skeleton } from '@admin/components/ui/skeleton';
import { errorMessage } from '@admin/lib/errors';

interface ErrorStateProps {
  code?: string | null;
  title?: string;
  description?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({ code, title, description, onRetry, className }: ErrorStateProps) {
  const forbidden = code === 'ADMIN_FORBIDDEN' || code === 'FORBIDDEN';
  return (
    <Card className={className}>
      <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
        <div
          className={
            forbidden
              ? 'inline-flex size-12 items-center justify-center rounded-2xl bg-warning/15 text-warning'
              : 'inline-flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive'
          }
        >
          {forbidden ? (
            <ShieldAlert className="size-6" aria-hidden="true" />
          ) : (
            <AlertTriangle className="size-6" aria-hidden="true" />
          )}
        </div>
        <div>
          <p className="text-[15px] font-semibold">{title ?? (forbidden ? '无权限访问' : '加载失败')}</p>
          <p className="mt-1 max-w-md text-[13px] text-muted-foreground">
            {description ?? errorMessage(code)}
          </p>
        </div>
        {onRetry && !forbidden && (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw aria-hidden="true" />
            重试
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export function TableSkeleton({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-2 p-4" aria-busy="true" aria-label="加载中">
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div key={rowIndex} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: cols }).map((__, colIndex) => (
            <Skeleton key={colIndex} className="h-8 rounded-lg" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyTable({ colSpan, children }: { colSpan: number; children: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-14 text-center text-[13.5px] text-muted-foreground">
        {children}
      </td>
    </tr>
  );
}

export function InlineSpinner({ label = '加载中…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-muted-foreground">
      <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
      {label}
    </div>
  );
}
