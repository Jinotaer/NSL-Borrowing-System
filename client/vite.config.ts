import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

import path from 'path';

// Renderer build only. Electron loads dist/index.html via electron/main.cjs.
// Dev server default :5173 matches backend FRONTEND_ORIGIN.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:5000', changeOrigin: true },
    },
  },
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 1200 },
});
