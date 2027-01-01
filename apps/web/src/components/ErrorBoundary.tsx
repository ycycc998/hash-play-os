import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { AlertCircle, House, RefreshCw } from 'lucide-react';
import { Button } from '@web/components/ui/button';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

function ErrorFallback({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      data-testid="error-boundary"
      className="mx-auto flex min-h-[60dvh] w-full max-w-[480px] flex-col items-center justify-center px-6 py-10 text-center"
    >
      <div className="inline-flex size-16 items-center justify-center rounded-3xl bg-warning/12 text-warning">
        <AlertCircle className="size-8" aria-hidden="true" />
      </div>
      <h1 className="mt-5 text-xl font-bold">{t('errorBoundary.title')}</h1>
      <p className="mt-2 max-w-[300px] text-[14px] leading-relaxed text-muted-foreground">
        {t('errorBoundary.desc')}
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Button type="button" onClick={onRetry} data-testid="error-boundary-retry">
          <RefreshCw aria-hidden="true" />
          {t('common.retry')}
        </Button>
        <Button asChild variant="outline">
          <a href="/" data-testid="error-boundary-home">
            <House aria-hidden="true" />
            {t('errorBoundary.home')}
          </a>
        </Button>
      </div>
    </div>
  );
}

/**
 * M5-F08：全局渲染错误兜底。子树渲染抛错时展示可重试界面（不白屏），
 * 重试重置边界并重新渲染子树；不向用户暴露堆栈或内部细节。
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    // 仅记录到控制台便于排查；界面只展示通用文案
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  reset = (): void => {
    this.setState({ hasError: false });
  };

  override render(): React.ReactNode {
    if (this.state.hasError) return <ErrorFallback onRetry={this.reset} />;
    return this.props.children;
  }
}

/**
 * 路由级兜底：路径变化时自动重置边界（key 变化重新挂载），
 * 避免用户停留在旧页面的错误态。必须渲染在 Router 内。
 */
export function RouteErrorBoundary({ children }: { children: React.ReactNode }) {
  const location = useLocationSafe();
  return <ErrorBoundary key={location}>{children}</ErrorBoundary>;
}

// 小的间接包装便于在测试/无 Router 场景不直接耦合路由实现
function useLocationSafe(): string {
  try {
    return useLocation().pathname;
  } catch {
    return '';
  }
}
