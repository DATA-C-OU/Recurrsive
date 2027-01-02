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
    // One limit in every package (test-limits.test.ts holds them to it): it is there to end a test that hangs, and says nothing of how fast the machine is
    testTimeout: 180_000,
    hookTimeout: 180_000,
    globals: true,
    environment: 'jsdom',
    include: ['src/**/__tests__/**/*.test.{ts,tsx}'],
    setupFiles: ['src/__tests__/setup.tsx'],
    css: false,
  },
});
