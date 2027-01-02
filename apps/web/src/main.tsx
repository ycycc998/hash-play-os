import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { i18nReady } from '@web/i18n';
import '@web/index.css';
import App from '@web/App';
import { ErrorBoundary } from '@web/components/ErrorBoundary';

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found');

const root = createRoot(container);

// 等首屏语言包就绪再渲染，避免英文用户先闪一屏中文；i18nReady 自带超时，不会一直白屏。
void i18nReady.finally(() => {
  root.render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
});
