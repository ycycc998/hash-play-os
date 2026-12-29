import * as React from 'react';
import { Lock } from 'lucide-react';
import { Card, CardContent } from '@admin/components/ui/card';

/** V0.5 后台页面门禁提示：开关关闭/读取失败时只显示说明，不发起任何业务请求 */
export function FeatureDisabledCard({
  title,
  flagKey,
  testId = 'feature-disabled',
}: {
  title: string;
  flagKey: string;
  testId?: string;
}) {
  return (
    <div className="animate-fade-in">
      <Card data-testid={testId}>
        <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
          <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-warning/15 text-warning">
            <Lock className="size-5" aria-hidden="true" />
          </span>
          <h1 className="text-[16px] font-semibold">{title}未开启</h1>
          <p className="max-w-md text-[13px] leading-relaxed text-muted-foreground">
            功能开关 {flagKey} 当前为关闭状态，由超级管理员开启后即可使用；关闭期间不会加载任何业务数据。
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export function FeatureLoadingCard({ label = '正在读取功能开关…' }: { label?: string }) {
  return (
    <Card data-testid="feature-loading">
      <CardContent className="py-12 text-center text-[13px] text-muted-foreground">{label}</CardContent>
    </Card>
  );
}
