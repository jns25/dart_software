import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The dev server proxies API and WebSocket to the Willy Pally server (default port 4410).
const server = process.env.WP_SERVER ?? 'http://127.0.0.1:4410';

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.WP_WEB_PORT ?? 5173),
    strictPort: true,
    proxy: {
      '/api': server,
      '/ws': { target: server.replace(/^http/, 'ws'), ws: true },
    },
  },
  build: { outDir: 'dist', sourcemap: true },
});
