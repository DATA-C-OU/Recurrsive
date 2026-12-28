/**
 * What is asked of a project for a fix, on a worker thread: whether the
 * finding is there at a commit, whether a change settles it (`proveFix`), or
 * how the rest of the project does the same thing (`lookInto`). Each reads the
 * whole project, once or twice: CPU work, whose memory is the worker's and
 * goes when it ends, so nothing of it is held while the model writes.
 */

import { parentPort, workerData } from 'node:worker_threads';
import { isFoundAt, proveFix, sidesKeptIn, type LineEdit, type Proof } from '@recurrsive/engine';
import { lookInto, type Looked, type LooksFor } from '@recurrsive/reasoning';
import type { JobEnd } from './worker-job.js';

/** One finding of a project's files at a commit: only data, as a worker receives it. */
export interface RulesAsked {
  root: string;
  commit: string;
  findingId: string;
  disabledRules: string[];
  /** Where the facts of the files are kept from one reading to the next. */
  factCacheFile: string;
  /** Where the analysis of the commit is kept, which every proof is made against. */
  sides: string;
  /** The change to prove; with neither this nor `looks`, whether the finding is there. */
  edits?: LineEdit[];
  /** What to look for in the project. */
  looks?: LooksFor;
}

const port = parentPort;
if (!port) throw new Error('fix-worker runs as a worker thread');
const { root, commit, findingId, disabledRules, factCacheFile, sides, edits, looks }: RulesAsked = workerData;
const at = { commit, findingId, analyze: { disabledRules, factCacheFile }, cache: sidesKeptIn(sides) };
const send = (end: JobEnd<boolean | Proof | Looked>): void => port.postMessage(end);

try {
  send({ type: 'done', result: looks ? await lookInto(root, looks) : edits ? await proveFix(root, { ...at, edits }) : await isFoundAt(root, at) });
} catch (err) {
  send({ type: 'failed', message: err instanceof Error ? err.message : String(err) });
}
port.close();
