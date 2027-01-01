/** A file written whole or not at all. */

import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';

/**
 * Writes beside the file's place first, then puts it there: whoever reads it
 * meanwhile finds the one before, whole. Each write has a name of its own, so
 * that two at once, of one process too, never take each other's away; the
 * last one in place is the one that stands.
 */
export async function putInPlace(path: string, text: string, mode = 0o666): Promise<void> {
  const beside = `${path}.${randomUUID()}`;
  try {
    await writeFile(beside, text, { encoding: 'utf-8', mode });
    await rename(beside, path);
  } catch (err) {
    await rm(beside, { force: true });
    throw err;
  }
}
