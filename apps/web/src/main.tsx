import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@web/i18n';
import '@web/index.css';
import App from '@web/App';
import { ErrorBoundary } from '@web/components/ErrorBoundary';

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found');

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
