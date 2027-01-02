import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // One limit in every package (test-limits.test.ts holds them to it): it is there to end a test that hangs, and says nothing of how fast the machine is
    testTimeout: 180_000,
    hookTimeout: 180_000,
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

