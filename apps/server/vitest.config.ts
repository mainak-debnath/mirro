import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Most test files boot an embedded Postgres (WASM), which is CPU-heavy to start.
    // Run a few files at a time and allow for slow starts on small CI machines.
    maxWorkers: 4,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
