import * as React from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '@web/lib/utils';

type ToastVariant = 'default' | 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  toast: (message: string, variant?: ToastVariant) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

const TOAST_TTL_MS = 3200;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const idRef = React.useRef(0);
  const timersRef = React.useRef<number[]>([]);

  const toast = React.useCallback((message: string, variant: ToastVariant = 'default') => {
    const id = ++idRef.current;
    setToasts((prev) => [...prev.slice(-2), { id, message, variant }]);
    const timer = window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, TOAST_TTL_MS);
    timersRef.current.push(timer);
  }, []);

  React.useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, []);

  const value = React.useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-0 bottom-24 z-[100] mx-auto flex w-full max-w-[480px] flex-col items-center gap-2 px-4"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            role="status"
            data-variant={item.variant}
            className={cn(
              'flex w-fit max-w-full animate-toast-in items-center gap-2 rounded-xl border px-3.5 py-2.5 text-[13px] leading-snug font-medium shadow-lg',
              item.variant === 'error'
                ? 'border-destructive/30 bg-destructive text-white'
                : item.variant === 'success'
                  ? 'border-success/30 bg-card text-foreground'
                  : 'border-border bg-card text-foreground',
            )}
          >
            {item.variant === 'success' ? (
              <CheckCircle2 className="size-4 shrink-0 text-success" />
            ) : item.variant === 'error' ? (
              <AlertCircle className="size-4 shrink-0" />
            ) : (
              <Info className="size-4 shrink-0 text-primary" />
            )}
            <span className="break-words">{item.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
