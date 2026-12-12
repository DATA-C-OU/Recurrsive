import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/__tests__/**/*.test.ts"],
    globalSetup: ["./test-cache-home.ts"],
    // The in-process Recurrsive server and engine log every step at info level; keep warnings and errors.
    onConsoleLog: (log) => !log.includes('"level":"info"'),
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/__tests__/**", "src/**/index.ts"],
    },
  },
});
