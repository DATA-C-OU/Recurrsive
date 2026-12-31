/**
 * @module presentation/reports/wording
 *
 * The sentences a report says, once, for every format that shows text
 * (Markdown, HTML): the same analysis reads the same in both.
 */

import { effortSaid, plural, counted } from '#core';
import { priorityFormula } from '#opportunities';
import type { FindingDebate, FindingReading, FindingVerdict, GateHit } from '#core';
import type { AnalysisReport, ReportOpportunity } from './model.js';

/**
 * The statements of an opportunity's problem. An opportunity gathers the
 * findings of one rule and says one statement per line: a finding each,
 * then how many more there are. Every surface shows them as what they are,
 * one statement, or a list of several, never run together.
 */
export function problemStatements(problem: string): string[] {
  return problem.split('\n').map((line) => line.trim()).filter((line) => line !== '');
}

/** A labeled text in Markdown: beside its label when it is one statement, a list under the label when it is several. */
export function labelledStatements(label: string, text: string): string[] {
  const statements = problemStatements(text);
  return statements.length <= 1 ? [`**${label}:** ${statements[0] ?? ''}`] : [`**${label}:**`, '', ...statements.map((s) => `- ${s}`)];
}

/** "owner/repo · branch main · commit 0123456789 · analyzed 2026-12-08T05:30:00.000Z" */
export function projectLine(report: AnalysisReport): string {
  const p = report.project;
  return [
    p.repository ?? p.name,
    p.branch ? `branch ${p.branch}` : null,
    p.commit ? `commit ${p.commit.slice(0, 10)}` : null,
    `analyzed ${report.analyzed_at}`,
  ].filter((x): x is string => x !== null).join(' · ');
}

/** "Health index 78/100", with "from the rules that ran" when not every dimension was measured. The number is said as a number: no name of a level is put on it. */
export function healthLine(report: AnalysisReport): string {
  return `Health index ${report.health.overall}/100${report.health.complete ? '' : ', from the rules that ran'}`;
}

/** "5 validated, 1 rejected, 2 archived", or null when nothing is closed. */
export function closedLine(report: AnalysisReport): string | null {
  const c = report.opportunities.closed;
  const parts = [
    c.validated > 0 ? `${c.validated} validated` : null,
    c.rejected > 0 ? `${c.rejected} rejected` : null,
    c.archived > 0 ? `${c.archived} archived` : null,
  ].filter((x): x is string => x !== null);
  return parts.length > 0 ? parts.join(', ') : null;
}

/** The priority and what it is made of, with the opportunity's rank. */
export function priorityLine(o: ReportOpportunity): string {
  const r = o.ranking;
  return `Rank ${r.rank} of ${r.of}. Priority: ${priorityFormula(r)}.`;
}

/** The impact as the rules quantified it, or what would quantify it. */
export function impactLines(o: ReportOpportunity): string[] {
  const q = o.impact.quantification;
  const lines = [o.impact.summary];
  if (q?.status === 'quantified') {
    lines.push(`${q.metric}: ${q.low === q.high ? q.low : `${q.low}–${q.high}`} ${q.unit}${q.period ? ` per ${q.period}` : ''} (${q.formula})`);
  } else if (q?.status === 'not_quantified') {
    lines.push(q.missing_data.length > 0 ? `Not quantified. It would take: ${q.missing_data.join(', ')}.` : 'Not quantified: no runtime data measures this effect.');
  }
  return lines;
}

/** "1.8 h, size XS · skills: typescript" */
export function effortLine(o: ReportOpportunity): string {
  return [
    effortSaid({ t_shirt: o.effort.t_shirt, ...(o.effort.hours !== null ? { estimated_hours: o.effort.hours } : {}) }),
    o.effort.skills.length > 0 ? `skills: ${o.effort.skills.join(', ')}` : null,
  ].filter((x): x is string => x !== null).join(' · ');
}

/** "The first 10 of 16 are shown in detail; the table lists every one." */
export function detailedLine(shown: number, open: number): string {
  return `The first ${counted(shown)} of ${counted(open)} are shown in detail; the table lists every one.`;
}

/** Locations listed in a text report before "and N more". */
export const LOCATIONS_SHOWN = 10;

/** Who wrote a brief or an explanation, and what it may not change. */
export const BRIEF_ATTRIBUTION = "Written by a language model from this analysis: the rule engine's numbers and the explanations read together. It changes no number or rank.";
export const EXPLANATION_ATTRIBUTION = 'Written by a language model from the evidence and the code at the locations it read. It changes no number, rank, effort or impact.';

/** How a verdict reads in a sentence. */
export function verdictWords(v: FindingVerdict): string {
  return v === 'likely_false_positive' ? 'likely false positive' : v;
}

/** "confirmed: `src/a.ts:12`: why" */
export function readingLine(f: FindingReading): string {
  return `${verdictWords(f.verdict)}: \`${f.location}\`: ${f.reason}`;
}

/**
 * What its debate did to a reading, in one sentence; null when it was not
 * debated. A changed or disputed verdict says that the explanation around it
 * was written from the first reading.
 */
export function debateLine(f: FindingReading): string | null {
  const d = f.debate;
  if (!d) return null;
  const rounds = `${plural(d.rounds.length, 'round')} that added code the first reading had not seen`;
  switch (d.outcome) {
    case 'upheld':
      return `Debated: upheld after ${rounds}.`;
    case 'changed':
      return `Debated: changed from ${verdictWords(d.first.verdict)} after ${rounds} (the summary and plan were written from the first reading).`;
    case 'disputed':
      return `Debated: disputed after ${rounds}; the first reading found it ${verdictWords(d.first.verdict)} (the summary and plan were written from it).`;
    case 'unresolved':
      return `Debate unresolved${d.error ? ` (${d.error})` : ''}: the first reading stands.`;
  }
}

/** The rounds of a debate, one line each: what was looked up, the challenge and its answer, with the lines they cite. */
export function debateRoundLines(d: FindingDebate): string[] {
  const cites = (c: ReadonlyArray<{ at: string; quote: string }>) => (c.length > 0 ? ` (cites ${c.map((x) => `${x.at} "${x.quote}"`).join('; ')})` : '');
  return d.rounds.flatMap((r, i) => [
    `Round ${i + 1}: looked up ${r.lookups.map((l) => (l.kind === 'definition' ? `the definition of ${l.term}` : `where "${l.term}" appears`)).join(', ')}; shown: ${r.evidence.join('; ')}.`,
    ...(r.challenge
      ? [r.challenge.stands
        ? `  Challenge: the verdict stands${r.challenge.ungrounded ? ' (another verdict was proposed without citing a line shown, so it did not count)' : ''}. ${r.challenge.reason}${cites(r.challenge.cites)}`
        : `  Challenge: ${verdictWords(r.challenge.verdict)}. ${r.challenge.reason}${cites(r.challenge.cites)}`]
      : ['  The exchange failed.']),
    ...(r.defense
      ? [`  Answer: ${r.defense.concedes ? (r.defense.ungrounded ? 'held without citing a line shown, which counts as conceding' : 'conceded') : 'held'}. ${r.defense.reason}${cites(r.defense.cites)}`]
      : []),
  ]);
}

/**
 * What the model's reading did in one analysis, a sentence per line: how many
 * explanations were written, kept or failed, what it read and wrote, the
 * first failure, how the debated verdicts stand, and a brief that could not
 * be written. One wording for every surface that reports a run (the CLI, MCP).
 */
export function reasoningLines(e: {
  considered: number;
  explained: number;
  reused: number;
  failed: number;
  model?: string;
  error?: string;
  usage?: { input_tokens: number; output_tokens: number };
  debate?: Parameters<typeof debateSummary>[0];
  brief?: { status: string; error?: string };
}): string[] {
  const debate = debateSummary(e.debate);
  return [
    `${e.explained} written${e.model ? ` by ${e.model}` : ''}, ${e.reused} reused (unchanged since they were written), ${e.failed} failed, of ${plural(e.considered, 'open opportunity', 'open opportunities')}.`,
    ...(e.usage ? [`The model read ${plural(e.usage.input_tokens, 'token')} and wrote ${e.usage.output_tokens}.`] : []),
    ...(e.error ? [`First failure: ${e.error}`] : []),
    ...(debate ? [debate] : []),
    ...(e.brief?.status === 'failed' ? [`The brief was not written: ${e.brief.error ?? 'no reason given'}.`] : []),
  ];
}

/**
 * How the debated verdicts of an analysis stand, in one sentence, with how
 * many were debated in this analysis and how many kept from an earlier one;
 * null when there are none and none was dropped.
 */
export function debateSummary(d: { debated: number; reused: number; upheld: number; changed: number; disputed: number; unresolved: number; stale_dropped: number; error?: string } | undefined): string | null {
  if (!d) return null;
  const total = d.upheld + d.changed + d.disputed + d.unresolved;
  if (total === 0 && d.stale_dropped === 0) return null;
  const when = [
    d.debated > 0 ? `${d.debated} in this analysis` : null,
    d.reused > 0 ? `${d.reused} kept from an earlier one, the code they read unchanged` : null,
  ].filter((x): x is string => x !== null);
  const parts = [
    total > 0 ? `${plural(total, 'verdict')} checked against more of the code: ${d.upheld} upheld, ${d.changed} changed, ${d.disputed} disputed, ${d.unresolved} unresolved${when.length > 0 ? ` (${when.join('; ')})` : ''}` : null,
    d.stale_dropped > 0 ? `${plural(d.stale_dropped, 'debate')} dropped because the code ${d.stale_dropped === 1 ? 'it' : 'they'} read changed` : null,
  ].filter((x): x is string => x !== null);
  return `Debate: ${parts.join('; ')}.${d.error ? ` First failure: ${d.error}` : ''}`;
}

/** What judged a gate hit: `"high", the project's threshold`; of one the code added to, with how many places it has and had. */
export function gateThresholdText(hit: Pick<GateHit, 'threshold' | 'stated_by' | 'category' | 'rule' | 'because' | 'places'>): string {
  const by = hit.stated_by === 'rule' ? `the threshold of ${hit.rule ?? 'its rule'}`
    : hit.stated_by === 'category' ? `the threshold of ${hit.category}`
      : "the project's threshold";
  const added = hit.because === 'added' && hit.places ? ` for what the code added: ${plural(hit.places.now, 'place')} where ${hit.places.were === 1 ? '1 was' : `${hit.places.were} were`} there` : '';
  return `"${hit.threshold}", ${by}${added}`;
}

/** What the gate says of what it holds where it is, in a line under its lists. */
export const GATE_HELD_SAYS = 'Held: it was there when it was first found, and fails the gate once the code adds to it.';
