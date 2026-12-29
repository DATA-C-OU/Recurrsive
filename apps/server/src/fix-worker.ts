/**
 * What is asked of a project for a fix, in a process of its own: whether the
 * finding is there at a commit, whether a change settles it (`proveFix`), or
 * how the rest of the project does the same thing (`lookInto`). Each reads the
 * whole project, once or twice: CPU work, whose memory is the job's and
 * goes when it ends, so nothing of it is held while the model writes.
 */

import { isFoundAt, proveFix, sidesKeptIn, type LineEdit, type Proof } from '@recurrsive/engine';
import { lookInto, type Looked, type LooksFor } from '@recurrsive/reasoning';
import { doJob } from './job.js';

/** One finding of a project's files at a commit: only data, as a job receives it. */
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

doJob<RulesAsked, boolean | Proof | Looked>(({ root, commit, findingId, disabledRules, factCacheFile, sides, edits, looks }) => {
  const at = { commit, findingId, analyze: { disabledRules, factCacheFile }, cache: sidesKeptIn(sides) };
  if (looks) return lookInto(root, looks);
  return edits ? proveFix(root, { ...at, edits }) : isFoundAt(root, at);
});
