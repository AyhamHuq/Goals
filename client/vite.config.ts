/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Where the dev server forwards /api and /health. Override with VITE_API_PROXY_TARGET
// (e.g. when the API runs on another port or host).
const apiTarget = process.env.VITE_API_PROXY_TARGET || 'http://localhost:3001';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': apiTarget,
      '/health': apiTarget,
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // For a test that hangs. The slowest take 3 s alone and several times that on a busy machine.
    testTimeout: 30_000,
  },
});
