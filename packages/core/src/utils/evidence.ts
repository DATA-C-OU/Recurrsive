/**
 * Evidence as every surface reads it: one way to tell what a piece of
 * evidence holds, and one way to write a commit, so the dashboard, the
 * reports, the CLI, the MCP server and the model are shown the same lines.
 */

import type { Evidence, HistoryEvidence } from '../types/opportunities.js';
import { HistoryEvidenceSchema } from '../types/opportunities.js';
import type { CommitFact } from '../types/facts.js';
import { HISTORY_DEFAULTS } from '../constants/index.js';

/**
 * Whether a commit counts as a repair of each file it changed: its subject
 * says it repairs something, and it is not a mass edit. A commit over
 * `HISTORY_DEFAULTS.maxChangeset` files (a formatting pass, a rename sweep,
 * "fix lint everywhere") says nothing about any one of them, for fixes as
 * for which files change together.
 */
export function repairsItsFiles(commit: Pick<CommitFact, 'fix' | 'files'>): boolean {
  return commit.fix && commit.files <= HISTORY_DEFAULTS.maxChangeset;
}

/** The commits a piece of `historical` evidence lists, or null when it is another kind of evidence. */
export function historyEvidenceOf(evidence: Pick<Evidence, 'type' | 'data'>): HistoryEvidence | null {
  if (evidence.type !== 'historical') return null;
  const parsed = HistoryEvidenceSchema.safeParse(evidence.data);
  return parsed.success ? parsed.data : null;
}

/** One commit on one line: its day, its id, "[fix]" when the rule read it as a repair, its subject. */
export function commitLine(commit: HistoryEvidence['commits'][number]): string {
  return `${commit.at.slice(0, 10)} ${commit.id}${commit.fix ? ' [fix]' : ''} ${commit.subject}`;
}

/** A piece of evidence as lines of text: what it is, then the commits it lists, when it lists any. */
export function evidenceLines(evidence: Pick<Evidence, 'type' | 'description' | 'data'>): string[] {
  return [evidence.description, ...(historyEvidenceOf(evidence)?.commits.map(commitLine) ?? [])];
}
