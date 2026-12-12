import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/__tests__/**/*.test.ts"],
    // The tests run real analyses (each on its own worker thread, about half a second to start), real clones and git servers:
    // a test that analyzes several times under the parallel load of the whole build needs more than vitest's 5 s
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/__tests__/**", "src/**/index.ts"],
    },
  },
});

