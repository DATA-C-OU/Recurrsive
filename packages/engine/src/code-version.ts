/**
 * Which code made a result: a short hash of modules as built. One mechanism
 * for the two questions asked of it: may a file's kept facts be reused (the
 * code that extracts them is the same), and were a project's findings made
 * by the engine running now.
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** What the code is read with: another version of one may read a file another way. */
const PARSERS = ['typescript', 'tree-sitter', 'tree-sitter-python', 'tree-sitter-go'];

/** A hash of every module under the directories, by name and content, and of the parsers' versions. */
function hashOfCode(dirs: readonly string[]): string {
  const hash = createHash('sha256');
  for (const dir of dirs) {
    for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
      if (/\.(js|ts)$/.test(name) && !name.endsWith('.d.ts') && !/(^|[\\/])__tests__[\\/]/.test(name)) hash.update(name).update(readFileSync(join(dir, name)));
    }
  }
  const require = createRequire(import.meta.url);
  for (const parser of PARSERS) hash.update(`${parser}@${(require(`${parser}/package.json`) as { version: string }).version}`);
  return hash.digest('hex').slice(0, 16);
}

const here = dirname(fileURLToPath(import.meta.url));
const packageDir = (name: string): string => dirname(fileURLToPath(import.meta.resolve(name)));
const once = (make: () => string): (() => string) => {
  let value: string | undefined;
  return () => (value ??= make());
};

/**
 * The code a file's facts come from: every module of the extractors and of
 * the core they use, hashed the first time it is asked (importing the engine
 * reads nothing).
 */
export const extractorVersion = once(() => hashOfCode([join(here, 'extract'), packageDir('@recurrsive/core')]));

/**
 * The code an analysis's findings and opportunities come from: the engine,
 * the rules, the builder of opportunities and the core, as built. Two
 * analyses that carry the same value were made by the same code. A project
 * whose latest analysis carries another value than the code running now
 * shows what that version found: a rule corrected since still reports there.
 * It says which code, not which rules a project has turned off.
 */
export const engineVersion = once(() => hashOfCode([here, packageDir('@recurrsive/analyzers'), packageDir('@recurrsive/opportunities'), packageDir('@recurrsive/core')]));
