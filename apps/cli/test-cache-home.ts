/**
 * The tests analyze real projects, and an analysis keeps its files' facts in
 * the user's cache directory; a command also reads what its person signed in
 * to and the model they chose. During the tests both are directories of their
 * own, removed when they end, never the machine's.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PRODUCT } from '#core';

export default function setup(): () => void {
  const dir = mkdtempSync(join(tmpdir(), 'test-home-'));
  process.env['XDG_CACHE_HOME'] = join(dir, 'cache');
  process.env[PRODUCT.setting('CONFIG_DIR')] = join(dir, 'config');
  return () => rmSync(dir, { recursive: true, force: true });
}
