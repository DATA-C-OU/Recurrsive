import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    // One limit in every package (test-limits.test.ts holds them to it): tests do real work beside the whole build, and 5 s is reached there with nothing wrong
    testTimeout: 30_000,
    hookTimeout: 30_000,
    globals: true,
    environment: 'jsdom',
    include: ['src/**/__tests__/**/*.test.{ts,tsx}'],
    setupFiles: ['src/__tests__/setup.tsx'],
    css: false,
  },
});
