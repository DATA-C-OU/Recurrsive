import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // One limit in every package (test-limits.test.ts holds them to it): tests do real work beside the whole build, and 5 s is reached there with nothing wrong
    testTimeout: 30_000,
    hookTimeout: 30_000,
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
