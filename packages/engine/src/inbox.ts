/**
 * @module @recurrsive/engine/inbox
 *
 * What to do now in a project as it stands: its opportunities in the inbox's
 * sections (`@recurrsive/opportunities`), with those its gate fails on told
 * by the gate, and the gate's own verdict beside them. And where that leaves
 * the project among others: its standing, which a list of projects shows and
 * is ordered by; and what each rule found in it and came to, which the list
 * of rules shows.
 */

import { inTextOrder, type Opportunity, type OpportunityStatus } from '@recurrsive/core';
import { inboxOf, ruleOf, SEVERITY_WEIGHT, type Inbox, type InboxInput, type InboxItem, type InboxSectionKey } from '@recurrsive/opportunities';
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

/** Where a project stands: its gate's verdict and what its inbox asks, counted. */
export interface ProjectStanding {
  gate: ProjectInbox['gate'];
  /** The sections of the inbox that ask something, in order, with how many opportunities each holds. */
  asks: Array<{ key: InboxSectionKey; title: string; count: number }>;
  /** That in words: `2 came back, 5 to decide`; `nothing to do`. Before it, why the gate fails beyond the opportunities. */
  asked: string;
  /** The verdict and that, in the one line every list of projects says: `Fails the gate: 2 came back, 5 to decide`. */
  summary: string;
  /** How many opportunities ask something. */
  open: number;
  /** The one thing to do next; null when nothing is asked. */
  next: Pick<InboxItem, 'id' | 'title' | 'severity' | 'action'> | null;
}

/** How the count of a section that asks something reads in a sentence. */
const ASKED: Partial<Record<InboxSectionKey, string>> = {
  came_back: 'came back', fails_gate: 'to clear for the gate', to_decide: 'to decide', to_fix: 'accepted, to fix', to_verify: 'to verify by an analysis',
};

export function standingOf({ gate, sections, open, next }: ProjectInbox): ProjectStanding {
  const fails = gate.verdict === 'fail';
  const asks = sections.filter((s) => s.items.some((i) => i.action !== null)).map(({ key, title, items }) => ({ key, title, count: items.length }));
  // What the analysis could not judge comes first: deciding everything else leaves the gate failing
  const asked = [...gate.not_judged, asks.map(({ key, count }) => `${count} ${ASKED[key]}`).join(', ')].filter(Boolean).join(' ') || (fails ? 'what fails it is marked fixed, and time says whether it is' : 'nothing to do');
  return {
    gate, asks, asked, summary: `${fails ? 'Fails' : 'Passes'} the gate: ${asked}`, open,
    next: next && { id: next.id, title: next.title, severity: next.severity, action: next.action },
  };
}

/** What became of what a rule found: nobody has decided, it is to fix, its fix was verified, or it was rejected (as wrong, or as not worth doing). */
export type FoundState = 'open' | 'accepted' | 'fixed' | 'false_positive' | 'set_aside';

/** What one rule found in a project (its findings make one opportunity), and what became of it. */
export interface FoundByRule {
  rule: string;
  /** The opportunity's id. */
  opportunity: string;
  state: FoundState;
  /** In how many places it is now; none once it is fixed. */
  places: number;
}

const BECAME: Readonly<Record<OpportunityStatus, FoundState>> = {
  proposed: 'open', accepted: 'accepted', in_progress: 'accepted', implemented: 'accepted', validated: 'fixed', rejected: 'set_aside', archived: 'set_aside',
};

/** What each rule found in a project, by the rule's id. */
export function foundByRule(opportunities: readonly Opportunity[]): FoundByRule[] {
  return opportunities
    .map((o): FoundByRule => {
      const state = o.status === 'rejected' && o.false_positive === true ? 'false_positive' : BECAME[o.status];
      return { rule: ruleOf(o), opportunity: o.id, state, places: state === 'fixed' ? 0 : o.locations.length };
    })
    .sort((a, b) => inTextOrder(a.rule, b.rule));
}

/** A project as a list orders it; its standing is null until it is analyzed. */
export interface Standing {
  name: string;
  standing: ProjectStanding | null;
}

/**
 * The order that puts first the project that needs someone most: those that
 * fail their gate, those never analyzed, those that pass; among each, how
 * grave the next thing to do is, then how much its inbox asks, a section at
 * a time in the inbox's own order; then by name.
 */
export function byNeed(a: Standing, b: Standing): number {
  const group = ({ standing }: Standing): number => (standing === null ? 1 : standing.gate.verdict === 'fail' ? 0 : 2);
  const count = ({ standing }: Standing, key: InboxSectionKey): number => standing?.asks.find((s) => s.key === key)?.count ?? 0;
  const gravity = ({ standing }: Standing): number => (standing?.next ? SEVERITY_WEIGHT[standing.next.severity] : 0);
  const sections = Object.keys(ASKED) as InboxSectionKey[];
  return group(a) - group(b) || gravity(b) - gravity(a) || sections.reduce((order, key) => order || count(b, key) - count(a, key), 0) || inTextOrder(a.name, b.name);
}
