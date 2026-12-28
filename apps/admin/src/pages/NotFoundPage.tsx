import { Link, useLocation } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { Button } from '@admin/components/ui/button';
import { Card, CardContent } from '@admin/components/ui/card';

export function NotFoundPage() {
  const location = useLocation();
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
        <div className="inline-flex size-12 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
          <Compass className="size-6" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-[17px] font-semibold">页面不存在</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            没有找到管理后台页面 <span className="font-mono">{location.pathname}</span>。
          </p>
        </div>
        <Button asChild size="sm">
          <Link to="/">返回仪表盘</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
