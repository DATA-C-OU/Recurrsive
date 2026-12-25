import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // One limit in every package (test-limits.test.ts holds them to it): tests do real work beside the whole build, and 5 s is reached there with nothing wrong
    testTimeout: 30_000,
    hookTimeout: 30_000,
    globals: true,
    environment: "node",
    include: ["src/**/__tests__/**/*.test.ts"],
    // No suite asks the real DNS: a name means the same with a network and without one
    setupFiles: ["src/__tests__/helpers/no-outside-names.ts", "src/__tests__/helpers/answers-as-described.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/__tests__/**", "src/**/index.ts"],
    },
  },
});

