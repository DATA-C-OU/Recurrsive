/**
 * The evaluation corpus: public repositories at pinned commits, fetched once
 * and kept in a cache directory. Shared by the scripts that measure the
 * rules (precision.mjs) and the model's readings (reasoning-eval.mjs), so
 * both read the same code.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { FETCH_VERSIONS, versionsToFetch } from '../packages/engine/dist/index.js';

/** A clone of the repository at the commit, made once and kept in the cache, with the older versions of files that the analysis reads from its history. */
export async function checkout(cache, url, commit) {
  const dir = join(cache, `${url.split('/').slice(-2).join('-')}-${commit.slice(0, 12)}`);
  const git = (...a) => execFileSync('git', a, { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
  if (!existsSync(join(dir, '.git'))) {
    mkdirSync(dir, { recursive: true });
    git('-C', dir, 'init', '-q');
    git('-C', dir, 'remote', 'add', 'origin', url);
    // The whole history without file contents (the rules that read history need it), then the commit's files
    git('-C', dir, 'fetch', '-q', '--filter=blob:none', 'origin', commit);
    git('-C', dir, '-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD');
  } else if (existsSync(join(dir, '.git', 'shallow'))) {
    git('-C', dir, 'fetch', '-q', '--filter=blob:none', '--unshallow', 'origin', commit); // a cache made before history was read
  }
  if (git('-C', dir, 'rev-parse', 'HEAD') !== commit) throw new Error(`${dir} is not at ${commit}`);
  const versions = await versionsToFetch(dir);
  if (versions.length > 0) execFileSync('git', ['-C', dir, ...FETCH_VERSIONS], { input: `${versions.join('\n')}\n`, stdio: ['pipe', 'ignore', 'pipe'] });
  return dir;
}
