/**
 * @module @recurrsive/engine/inbox
 *
 * What to do now in a project as it stands: its opportunities in the inbox's
 * sections (`@recurrsive/opportunities`), with those its gate fails on told
 * by the gate, and the gate's own verdict beside them.
 */

import { inboxOf, type Inbox, type InboxInput } from '@recurrsive/opportunities';
import { describeGateVerdict, evaluateGate, notJudged, type GateInput } from './gate.js';

export interface ProjectInbox extends Inbox {
  /**
   * Whether the project passes its gate as it stands, that in the sentence
   * every surface says, and why it fails beyond the opportunities listed: what
   * the analysis could not judge, which deciding or fixing one does not clear.
   */
  gate: { verdict: 'pass' | 'fail'; summary: string; not_judged: string[] };
}

/** The gate's input, with when the analysis the opportunities come from started and the code kept with it. */
export function projectInbox(input: GateInput & Pick<InboxInput, 'since' | 'kept'>): ProjectInbox {
  const verdict = evaluateGate(input);
  return {
    ...inboxOf({ opportunities: input.opportunities, failing: verdict.failing, since: input.since, kept: input.kept ?? null }),
    gate: { verdict: verdict.verdict, summary: describeGateVerdict(verdict), not_judged: notJudged(input) },
  };
}
