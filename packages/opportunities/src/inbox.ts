/**
 * @module opportunities/inbox
 *
 * What to do now. Every opportunity that asks something, or that the latest
 * analysis closed, once: in the first section it fits, in the order they are
 * worth a person's time, each with why it stands there and the one thing to
 * do about it. The dashboard's Overview, the CLI, the API and MCP all read
 * this, so "what is next" has one answer.
 */

import type { GateHit, KeptCode, Opportunity, OpportunityStatus, Severity } from '#core';
import { CHECK_YOURSELF, inTextOrder, placeLine, plural } from '#core';
import { filesNamed } from './outcomes.js';
import { rankingOf, rankOpportunities, SEVERITY_WEIGHT, type Ranking } from './ranking.js';
import { isClosed } from './status.js';

/** The sections, the first that fits an opportunity being the one it is in. */
export const INBOX_SECTIONS = {
  came_back: { title: 'Came back', says: 'Closed before, and open again: a fix that did not hold, or more of what was rejected as a false positive.' },
  fails_gate: { title: 'Fails the gate', says: 'What stands between the project and passing: what the code added to, and what is too severe to leave as it is.' },
  to_decide: { title: 'Needs a decision', says: 'Accept it to take it on, or reject it with the reason.' },
  to_fix: { title: 'Accepted', says: 'Decided. The analysis after the fix verifies it.' },
  to_verify: { title: 'Waiting for an analysis', says: 'Marked fixed. The next analysis says whether it is.' },
  to_wait: { title: 'Waiting for time', says: 'Marked fixed. Its rule reads the history of the code, so time says whether it is, not the next analysis.' },
  to_know: { title: 'For information', says: 'Nothing to do about it now: it waits on something outside the project, or only tells you.' },
  verified: { title: 'Fixed', says: 'Verified by the latest analysis.' },
  gone: { title: 'Gone, not counted as fixed', says: 'The latest analysis no longer finds it, and nothing shows that somebody fixed it.' },
} as const;

export type InboxSectionKey = keyof typeof INBOX_SECTIONS;

/** What an opportunity asks of a person now; nothing of one that is for information, that only time can judge, or that the latest analysis closed. */
export type InboxAction = 'decide' | 'fix' | 'analyze';

export interface InboxItem {
  id: string;
  title: string;
  severity: Severity;
  category: Opportunity['category'];
  status: OpportunityStatus;
  /** Where it ranks among the open ones and what its priority is made of. */
  ranking: Ranking;
  confidence: number;
  effort_hours: number | null;
  /** How many places it was found in, and the first of them, named: `src/a.ts:12`, `SECURITY.md (missing)`. */
  places: number;
  first_place: string | null;
  /** Why it stands in its section, in a sentence. */
  why: string;
  action: InboxAction | null;
  /** The action in words, for a surface that has no button for it; of one that waits for time, when it can be known. Empty otherwise when nothing is asked. */
  next: string;
}

export interface InboxSection {
  key: InboxSectionKey;
  title: string;
  says: string;
  /** In rank order; the closed ones by severity. */
  items: InboxItem[];
}

export interface Inbox {
  /** The sections that hold something, in order. */
  sections: InboxSection[];
  /** The one thing to do next: the first item that asks something. Null when nothing does. */
  next: InboxItem | null;
  /** How many opportunities ask something. */
  open: number;
}

export interface InboxInput {
  /** Every opportunity of the project, closed ones included. */
  opportunities: readonly Opportunity[];
  /** Those the project's gate fails on. */
  failing: readonly GateHit[];
  /** Those the gate holds where they are: it would fail on them had the code added them, and all they have was there. */
  held?: readonly GateHit[];
  /** When the latest analysis started: what was closed since is what it closed. */
  since: string;
  /** The code kept with that analysis: it knows a file the project does not have from a line in one. */
  kept?: KeptCode | null;
}

const ACTION: Readonly<Record<OpportunityStatus, InboxAction | null>> = {
  proposed: 'decide', accepted: 'fix', in_progress: 'fix', implemented: 'analyze', validated: null, rejected: null, archived: null,
};

/** Marked fixed, and judged by the history of the code: no analysis made today can say more, and nobody has anything to do. */
const waitsForTime = (o: Opportunity): boolean => o.status === 'implemented' && o.validation.verified_by === 'history';

/** The section an opportunity is in; none for one closed before the latest analysis, or by a person. */
function sectionOf(o: Opportunity, fails: boolean, since: string): InboxSectionKey | undefined {
  if (isClosed(o)) {
    if (o.status === 'validated') return (o.validated_at ?? '') >= since ? 'verified' : undefined;
    return o.status === 'archived' && o.resolution !== undefined && o.updated_at >= since ? 'gone' : undefined;
  }
  if (o.came_back_at) return 'came_back';
  if (fails) return 'fails_gate';
  // A finding of severity `info` says there is nothing to do yet; accepted, it is work like any other
  if (o.status === 'proposed') return o.severity === 'info' ? 'to_know' : 'to_decide';
  if (waitsForTime(o)) return 'to_wait';
  return o.status === 'implemented' ? 'to_verify' : 'to_fix';
}

/** What to do about an opportunity, in words; of a verified fix, what no analysis could see of it. */
function nextOf(o: Opportunity, action: InboxAction | null, hit?: GateHit): string {
  if (o.status === 'validated') return o.validation.check_yourself ? `${CHECK_YOURSELF}: ${o.validation.check_yourself}` : '';
  // What the code added is what clears the gate, and far less than all the opportunity holds
  const added = hit?.because === 'added' ? 'Fix what the code added, then analyze again: the gate clears, and what was there stays held where it is. ' : '';
  switch (action) {
    case 'decide': return `${added}${added ? 'Or decide on all of it' : 'Decide'}: accept it, or reject it with the reason.`;
    case 'fix': return 'Fix it, then analyze again: the analysis verifies the fix.';
    case 'analyze': return 'Analyze again: the analysis verifies the fix.';
    // Its rule sees a fix only as the history moves: its own first step says when
    default: return waitsForTime(o) ? o.validation.steps[0]?.description ?? '' : '';
  }
}

/** Whose threshold judged a hit, when it is not the project's: " for security". */
const whose = (hit: GateHit, o: Opportunity): string => (hit.stated_by === 'rule' ? ` for ${hit.rule ?? 'its rule'}` : hit.stated_by === 'category' ? ` for ${o.category}` : '');

/** Why the gate fails on an opportunity: as it stands, or by what the code added to what was there. */
function whyItFails(o: Opportunity, hit: GateHit): string {
  if (hit.because === 'open' || !hit.places) return `The gate fails at "${hit.threshold}" or above${whose(hit, o)}.`;
  const { now, were, in: files } = hit.places;
  const counted = were === 0 ? `${plural(now, 'place')} at "${hit.threshold}" or above, and none when it was first found` : `${plural(now, 'place')} at "${hit.threshold}" or above where ${were === 1 ? '1 was' : `${were} were`} there when it was first found`;
  return `The code added to it${files.length > 0 ? `, in ${filesNamed(files)}` : ''}: ${counted}. The gate fails on what is added at "${hit.threshold}" or above${whose(hit, o)}.`;
}

/** Why an opportunity stands in its section. */
function whyThere(o: Opportunity, section: InboxSectionKey, ranking: Ranking, hit: GateHit | undefined, held: GateHit | undefined): string {
  const rank = `Rank ${ranking.rank} of ${ranking.of}: ${ranking.formula}.`;
  // What an analysis last saw its count do: fewer since it was taken on, or more than before
  const measured = o.actual_impact ? `${o.actual_impact.summary} ` : '';
  // Why one this severe does not fail the gate: so a pass is never read as nothing to do
  const there = held ? `It was there when it was first found, so the gate holds it where it is: it fails once the code adds to it. ` : '';
  switch (section) {
    case 'came_back': return o.decision_reason ?? `Found again on ${o.came_back_at!.slice(0, 10)}, after it was verified as fixed.`;
    case 'fails_gate': return `${whyItFails(o, hit!)} ${measured}${rank}`;
    case 'to_verify':
    case 'to_wait': return o.implemented_at ? `Marked fixed on ${o.implemented_at.slice(0, 10)}.` : 'Marked fixed.';
    case 'verified': return o.actual_impact?.summary ?? 'Verified by re-analysis.';
    case 'gone': return o.decision_reason ?? 'No longer detected.';
    case 'to_fix': return `${o.status === 'in_progress' ? 'Being worked on' : 'Accepted'}, not fixed yet. ${there}${measured}${rank}`;
    // What ranks above it may be decided on already: that nobody decided on this one is why it stands here
    case 'to_decide': return `Nobody has decided on it yet. ${there}${measured}${rank}`;
    case 'to_know': return 'Of severity "info": it counts for nothing in the ranking and the health index.';
  }
}

/** What to do now, of all a project's opportunities. */
export function inboxOf({ opportunities, failing, held: heldThere = [], since, kept }: InboxInput): Inbox {
  const rankings = rankingOf(opportunities);
  const hits = new Map(failing.map((h) => [h.id, h]));
  const heldById = new Map(heldThere.map((h) => [h.id, h]));
  const held = new Map<InboxSectionKey, InboxItem[]>();
  for (const o of rankOpportunities(opportunities)) {
    const section = sectionOf(o, hits.has(o.id), since);
    if (!section) continue;
    const ranking = rankings.get(o.id)!;
    const hit = hits.get(o.id);
    // Of what the code added to, the first place is one it added: the rest was there
    const addedIn = new Set(hit?.places?.in ?? []);
    const first = o.locations.find((l) => addedIn.has(l.file)) ?? o.locations[0];
    const action = section === 'to_know' || waitsForTime(o) ? null : ACTION[o.status];
    const items = held.get(section) ?? [];
    held.set(section, items);
    items.push({
      id: o.id, title: o.title, severity: o.severity, category: o.category, status: o.status, ranking,
      confidence: o.confidence, effort_hours: o.effort.estimated_hours ?? null,
      places: o.locations.length, first_place: first ? placeLine(first, kept) : null,
      why: whyThere(o, section, ranking, hit, heldById.get(o.id)), action, next: nextOf(o, action, section === 'fails_gate' ? hit : undefined),
    });
  }
  // What is closed has no rank: the gravest first
  for (const key of ['verified', 'gone'] as const) held.get(key)?.sort((a, b) => SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity] || inTextOrder(a.title, b.title));
  const sections = (Object.keys(INBOX_SECTIONS) as InboxSectionKey[]).flatMap((key) => {
    const items = held.get(key);
    return items ? [{ key, ...INBOX_SECTIONS[key], items }] : [];
  });
  const asking = sections.flatMap((s) => s.items).filter((i) => i.action !== null);
  return { sections, next: asking[0] ?? null, open: asking.length };
}
