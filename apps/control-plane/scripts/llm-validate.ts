/**
 * CLI: live-validate every configured provider using the env secret resolver.
 * Usage: pnpm --filter @redcell/control-plane llm:validate
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { PROVIDERS, defaultSettingsFor, envSecretResolver, type LlmProviderId } from '@redcell/llm';
import { validateProvider } from '../src/llm/validate.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, '../../../.env') });

async function main() {
  const resolver = envSecretResolver(process.env);
  const ids = Object.keys(PROVIDERS) as LlmProviderId[];
  for (const id of ids) {
    const def = PROVIDERS[id];
    const configured = defaultSettingsFor(id);
    // Prefer env-configured model where present.
    if (id === 'anthropic' && process.env.DRAFTER_MODEL) configured.model = process.env.DRAFTER_MODEL;
    if (id === 'openai' && process.env.OPENAI_MODEL) configured.model = process.env.OPENAI_MODEL;

    if (def.secretEnv && !resolver.has(def.secretEnv)) {
      console.log(`  - ${def.label}: SKIP (no ${def.secretEnv})`);
      continue;
    }
    process.stdout.write(`  - ${def.label} (${configured.model}) ... `);
    const r = await validateProvider(configured, resolver);
    console.log(r.ok ? `OK ${r.latencyMs}ms — ${r.detail}` : `FAIL — ${r.error}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
