/**
 * LICENSE-BOUNDARY TEST (BUILD-PLAN M4): Sliver (GPL) must never be linked into the
 * resale-path core — it is reached only as an out-of-process gRPC service. This is
 * the JS-world equivalent of "no GPL symbols in the core binary": no GPL C2 package
 * may appear as a dependency, and the Sliver broker must not import Sliver code.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

// GPL / copyleft C2 frameworks that must not enter the resale path as linked deps.
const FORBIDDEN = ['sliver', 'metasploit', 'msfrpc', 'merlin', 'covenant'];

function packageJsonFiles(): string[] {
  const out: string[] = [];
  for (const area of ['apps', 'packages']) {
    const dir = join(repoRoot, area);
    for (const name of readdirSync(dir)) {
      const p = join(dir, name, 'package.json');
      try {
        if (statSync(p).isFile()) out.push(p);
      } catch {
        /* no package.json */
      }
    }
  }
  out.push(join(repoRoot, 'package.json'));
  return out;
}

describe('GPL license boundary', () => {
  it('no workspace package depends on a GPL C2 framework', () => {
    for (const file of packageJsonFiles()) {
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
      for (const dep of deps) {
        for (const bad of FORBIDDEN) {
          expect(dep.toLowerCase().includes(bad), `${file} depends on "${dep}"`).toBe(false);
        }
      }
    }
  });

  it('the Sliver broker reaches Sliver out-of-process only (no import of Sliver code)', () => {
    const src = readFileSync(join(repoRoot, 'apps/control-plane/src/sessions/brokers.ts'), 'utf8');
    // Out-of-process marker present…
    expect(src).toMatch(/SLIVER_GRPC_URL/);
    // …and no import statement pulls in a sliver package.
    const importsSliver = /import[^;]*from\s+['"][^'"]*sliver[^'"]*['"]/i.test(src);
    expect(importsSliver).toBe(false);
  });
});
