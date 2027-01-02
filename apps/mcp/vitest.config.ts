import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // One limit in every package (test-limits.test.ts holds them to it): it is there to end a test that hangs, and says nothing of how fast the machine is
    testTimeout: 180_000,
    hookTimeout: 180_000,
    globals: true,
    environment: "node",
    include: ["src/**/__tests__/**/*.test.ts"],
    globalSetup: ["./test-cache-home.ts"],
    // The in-process the product server and engine log every step at info level; keep warnings and errors.
    onConsoleLog: (log) => !log.includes('"level":"info"'),
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/__tests__/**", "src/**/index.ts"],
    },
  },
});
