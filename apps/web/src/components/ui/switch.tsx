import * as React from 'react';
import { Switch as SwitchPrimitive } from 'radix-ui';
import { cn } from '@web/lib/utils';

function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        // 命中区域 48×44（≥44px 触控目标）；可见轨道由 ::before 绘制为 48×28 胶囊
        'peer relative inline-flex h-11 w-12 shrink-0 cursor-pointer items-center justify-start rounded-full outline-none before:absolute before:top-1/2 before:left-0 before:h-7 before:w-12 before:-translate-y-1/2 before:rounded-full before:border before:border-transparent before:transition-colors before:content-[""] focus-visible:before:ring-2 focus-visible:before:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:before:bg-grad-primary data-[state=unchecked]:before:bg-secondary-foreground/20',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none relative block size-5 rounded-full bg-white shadow-[0_2px_6px_rgba(10,12,30,0.25)] ring-0 transition-transform duration-200 data-[state=checked]:translate-x-6 data-[state=unchecked]:translate-x-1"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
