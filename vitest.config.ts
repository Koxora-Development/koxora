import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    // Application tests run in Node and inject browser APIs where needed.
    include: ['packages/**/*.test.{ts,tsx}', 'apps/**/src/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**', 'apps/*/src-tauri/**'],
    maxWorkers: 2,
  },
});
