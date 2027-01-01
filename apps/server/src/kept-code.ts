/**
 * The code each project's results point at (see `keepCode` in core), kept
 * beside its latest analysis and never in it: what a list of findings loads
 * stays small, and turning the setting off deletes every line kept without
 * touching a result.
 */

import type { KeptCode } from '#core';
import { keepCodeIn } from '#engine';
import { getAnalysisSettings } from './analysis-settings.js';
import { folderOf } from './personal.js';
import { store } from './store.js';

const TABLE = 'analysis_code';

interface StoredCode {
  /** The analysis it was kept with. */
  runId: string;
  code: KeptCode;
}

/** The record of an analysis whose code this server was told not to keep. */
const without = ({ runId, code }: StoredCode): StoredCode => ({ runId, code: { files: {}, off: 'workspace', ...(code.absent ? { absent: code.absent } : {}) } });

/**
 * Keep the code of a project's latest analysis, in place of the one before.
 * The setting is read again here: it may have been turned off while the
 * analysis ran.
 */
export async function saveKeptCode(projectPath: string, runId: string, code: KeptCode): Promise<void> {
  const stored: StoredCode = { runId, code };
  await store.set<StoredCode>(TABLE, projectPath, (await getAnalysisSettings()).keep_code === false ? without(stored) : stored);
}

/** The code kept with an analysis; null when none was, or when what is kept is another analysis'. */
export async function keptCodeOf(projectPath: string, runId: string | undefined): Promise<KeptCode | null> {
  const stored = await store.get<StoredCode>(TABLE, projectPath);
  return stored && stored.runId === runId ? stored.code : null;
}

/** Delete the code kept with every project's analysis. Each says from then on that this server keeps none. */
export async function forgetKeptCode(): Promise<void> {
  for (const [projectPath, stored] of await store.entries<StoredCode>(TABLE)) {
    const folder = folderOf(projectPath);
    if (folder) await keepCodeIn(folder, without(stored).code);
    await store.set<StoredCode>(TABLE, projectPath, without(stored));
  }
}
