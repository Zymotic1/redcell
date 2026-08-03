import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Load the repo-root .env so VITE_* vars are available in dev without duplication.
export default defineConfig(({ mode }) => {
  const rootEnv = loadEnv(mode, resolve(__dirname, '../../'), '');
  return {
    plugins: [react()],
    envDir: resolve(__dirname, '../../'),
    define: {
      // Surface the loaded root env to import.meta.env for VITE_-prefixed keys.
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(rootEnv.VITE_SUPABASE_URL ?? ''),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(rootEnv.VITE_SUPABASE_ANON_KEY ?? ''),
      'import.meta.env.VITE_DEPLOYMENT_MODE': JSON.stringify(rootEnv.VITE_DEPLOYMENT_MODE ?? 'saas'),
      'import.meta.env.VITE_GATEWAY_URL': JSON.stringify(
        rootEnv.VITE_GATEWAY_URL ?? 'http://localhost:8787',
      ),
    },
    resolve: {
      // Array form: evaluated in order, first match wins. CSS subpath aliases must
      // precede the package-root regex so they aren't swallowed by it.
      alias: [
        {
          find: '@redcell/design-system/styles.css',
          replacement: resolve(__dirname, '../../packages/design-system/src/styles.css'),
        },
        {
          find: '@redcell/design-system/tokens.css',
          replacement: resolve(__dirname, '../../packages/design-system/src/tokens.css'),
        },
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
          find: /^@redcell\/llm$/,
          replacement: resolve(__dirname, '../../packages/llm/src/index.ts'),
        },
        {
          find: /^@redcell\/compliance$/,
          replacement: resolve(__dirname, '../../packages/compliance/src/index.ts'),
        },
      ],
    },
    server: { port: 3000, host: true },
    preview: { port: 3000, host: true },
  };
});
