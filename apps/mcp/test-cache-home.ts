/**
 * The tests analyze real projects, and an analysis keeps its files' facts in
 * the user's cache directory: during the tests, that is a directory of their
 * own, removed when they end, never the machine's.
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default function setup(): () => void {
  const dir = mkdtempSync(join(tmpdir(), 'recurrsive-test-cache-'));
  process.env['XDG_CACHE_HOME'] = dir;
  return () => rmSync(dir, { recursive: true, force: true });
}
