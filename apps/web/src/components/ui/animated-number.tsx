import * as React from 'react';
import { cn } from '@web/lib/utils';

interface AnimatedNumberProps {
  value: number;
  /** Rendered inside the same text node flow (e.g. " HP") so text queries stay intact. */
  suffix?: string;
  prefix?: string;
  durationMs?: number;
  className?: string;
}

function shouldAnimate(): boolean {
  if (typeof window === 'undefined') return false;
  // jsdom / tests: render final value immediately (no timers/flakiness).
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return false;
  try {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return false;
    }
  } catch {
    /* matchMedia unavailable → animate */
  }
  return typeof window.requestAnimationFrame === 'function';
}

/**
 * 数字滚动计数：仅在数值变化时从旧值补间到新值（首帧直接显示真实值，不闪烁、不造假数据）。
 * 只驱动文本内容变化，rAF + ease-out，尊重 prefers-reduced-motion。
 */
export function AnimatedNumber({
  value,
  suffix = '',
  prefix = '',
  durationMs = 280,
  className,
}: AnimatedNumberProps) {
  const animate = shouldAnimate();
  const [display, setDisplay] = React.useState(value);
  const prevRef = React.useRef(value);

  React.useEffect(() => {
    const from = prevRef.current;
    prevRef.current = value;
    if (from === value || !animate) {
      setDisplay(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (progress < 1) raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [value, durationMs, animate]);

  const shown = animate ? display : value;

  return (
    <span className={cn('tabular-nums', className)}>
      {prefix}
      {shown}
      {suffix}
    </span>
  );
}
