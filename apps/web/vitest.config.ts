import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: /^@redcell\/design-system$/,
        replacement: resolve(__dirname, '../../packages/design-system/src/index.ts'),
      },
      {
        find: /^@redcell\/config$/,
        replacement: resolve(__dirname, '../../packages/config/src/index.ts'),
      },
      {
        find: /^@redcell\/policy$/,
        replacement: resolve(__dirname, '../../packages/policy/src/index.ts'),
      },
      {
        find: /^@redcell\/compliance$/,
        replacement: resolve(__dirname, '../../packages/compliance/src/index.ts'),
      },
    ],
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
