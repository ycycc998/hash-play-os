import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@admin/components/ui/button';
import { pageCount } from '@admin/lib/utils';

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
}

export function Pagination({ page, pageSize, total, onPageChange, disabled }: PaginationProps) {
  const pages = pageCount(total, pageSize);
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-4 py-3 text-[13px] text-muted-foreground">
      <span>
        共 <span className="font-medium text-foreground tabular-nums">{total}</span> 条
        {total > 0 && (
          <>
            ，当前第 <span className="tabular-nums">{from}</span>–<span className="tabular-nums">{to}</span> 条
          </>
        )}
      </span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft aria-hidden="true" />
          上一页
        </Button>
        <span className="min-w-20 text-center text-[12.5px] tabular-nums">
          第 {page} / {pages} 页
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || page >= pages}
          onClick={() => onPageChange(page + 1)}
        >
          下一页
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
