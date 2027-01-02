import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@hash-play/shared-types': r('./packages/shared-types/src/index.ts'),
      '@hash-play/game-engine': r('./packages/game-engine/src/index.ts'),
      '@hash-play/achievement-engine': r('./packages/achievement-engine/src/index.ts'),
      '@hash-play/point-engine': r('./packages/point-engine/src/index.ts'),
      '@hash-play/database': r('./database/src/index.ts'),
      'react-router-dom': r('./apps/web/node_modules/react-router-dom'),
      i18next: r('./apps/web/node_modules/i18next'),
      '@web': r('./apps/web/src'),
      '@admin': r('./apps/admin/src'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    setupFiles: ['tests/setup.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    pool: 'forks',
    fileParallelism: false,
  },
});
