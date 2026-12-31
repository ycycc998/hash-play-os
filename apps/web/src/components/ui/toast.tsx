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
              'glass-bar flex w-fit max-w-full animate-toast-in items-center gap-2.5 rounded-[20px] border border-[var(--glass-border)] px-4 py-3 text-[14px] leading-snug font-medium text-foreground shadow-[var(--shadow-float)]',
              item.variant === 'error'
                ? 'border-transparent bg-[linear-gradient(135deg,#dc2626_0%,#e11d48_100%)] text-white'
                : '',
            )}
          >
            {item.variant === 'success' ? (
              <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-success/12 text-success">
                <CheckCircle2 className="size-4" aria-hidden="true" />
              </span>
            ) : item.variant === 'error' ? (
              <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
            ) : (
              <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
                <Info className="size-4" aria-hidden="true" />
              </span>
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
