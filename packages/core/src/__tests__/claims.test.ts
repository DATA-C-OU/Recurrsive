/**
 * Claims the repository's documents make about installing Recurrsive, held
 * to what is true: no package of this workspace is published to a registry
 * (docs/ROADMAP.md, "Installing"), so no document may tell anyone to install
 * one from there.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../../..');
const SKIPPED = new Set(['node_modules', 'dist', '.next', '.turbo', '.git', '.claude', '.recurrsive', 'coverage', '__tests__']);

/** Documents people read: Markdown anywhere, and the website's pages. */
function documents(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIPPED.has(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return documents(path);
    const rel = relative(ROOT, path);
    return /\.mdx?$/.test(name) || (rel.startsWith(join('apps', 'website', 'src')) && /\.(tsx|json)$/.test(name)) ? [path] : [];
  });
}

/** A command that fetches a Recurrsive package from a registry: `pnpm add @recurrsive/core`, `npm i -g recurrsive`, `npx recurrsive`. */
const REGISTRY_INSTALL = /\b(?:(?:pnpm|yarn|bun)\s+(?:add|dlx)|npm\s+(?:install|i|add|exec)|npx|pnpx|bunx)\s+(?:-\S+\s+)*@?recurrsive\b/;

describe('what the documents say about installing', () => {
  const files = documents(ROOT);

  it('reads the documents of the repository', () => {
    expect(files.map((f) => relative(ROOT, f))).toEqual(expect.arrayContaining(['README.md', join('packages', 'graph', 'README.md'), join('docs', 'ROADMAP.md')]));
    expect(files.some((f) => relative(ROOT, f).startsWith(join('apps', 'website', 'src')))).toBe(true);
  });

  it('none tells anyone to install a Recurrsive package from a registry: none is published', () => {
    const offending: string[] = [];
    for (const file of files) {
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        // The roadmap names the command as what does not exist yet
        if (REGISTRY_INSTALL.test(line) && !/⛔/.test(line)) offending.push(`${relative(ROOT, file)}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
    }
    expect(offending, 'say how it is used from the repository (README.md, "Use it"), or publish the package first and remove this guard').toEqual([]);
  });

  it('recognises the commands it guards against', () => {
    for (const line of ['pnpm add @recurrsive/core', 'npm install -g recurrsive', 'npm i @recurrsive/cli', 'npx recurrsive analyze .', 'yarn add @recurrsive/graph', 'npx -y @recurrsive/mcp']) {
      expect(REGISTRY_INSTALL.test(line), line).toBe(true);
    }
    for (const line of ['pnpm install && pnpm build', 'node apps/cli/dist/bin.js analyze .', 'recurrsive analyze .', 'pnpm --filter @recurrsive/graph build', 'npx playwright test']) {
      expect(REGISTRY_INSTALL.test(line), line).toBe(false);
    }
  });
});
