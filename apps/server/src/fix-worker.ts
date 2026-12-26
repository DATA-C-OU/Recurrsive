/**
 * What the rules say of one finding, on a worker thread: whether it is there
 * at a commit, or whether a change settles it (`proveFix`). Each is one or
 * two readings of the whole project: CPU work, whose memory is the worker's
 * and goes when it ends, so nothing of it is held while the model writes.
 */

import { parentPort, workerData } from 'node:worker_threads';
import { isFoundAt, proveFix, sidesKeptIn, type LineEdit, type Proof } from '@recurrsive/engine';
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
  /** The change to prove; without one, whether the finding is there. */
  edits?: LineEdit[];
}

const port = parentPort;
if (!port) throw new Error('fix-worker runs as a worker thread');
const { root, commit, findingId, disabledRules, factCacheFile, sides, edits }: RulesAsked = workerData;
const at = { commit, findingId, analyze: { disabledRules, factCacheFile }, cache: sidesKeptIn(sides) };
const send = (end: JobEnd<boolean | Proof>): void => port.postMessage(end);

try {
  send({ type: 'done', result: edits ? await proveFix(root, { ...at, edits }) : await isFoundAt(root, at) });
} catch (err) {
  send({ type: 'failed', message: err instanceof Error ? err.message : String(err) });
}
port.close();
