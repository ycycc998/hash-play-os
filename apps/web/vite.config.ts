import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { devSignPlugin } from './dev/devSignPlugin.ts';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

// Mini App：base '/'，构建输出 apps/web/dist（Fastify 同源托管在 /）
export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss(), devSignPlugin({ repoRoot })],
  resolve: {
    alias: {
      '@web': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 7878,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:4000', changeOrigin: false },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
