import { resolveDeployment } from '@redcell/config';

// Resolve deployment config once from Vite's import.meta.env.
export const deployment = resolveDeployment(
  import.meta.env as unknown as Record<string, string | undefined>,
);
