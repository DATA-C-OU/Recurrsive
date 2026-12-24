/**
 * @module Opportunity detail
 *
 * Shows an opportunity exactly as the engine stated it:
 * - impact as a quantified range with its formula and assumptions, or
 *   "Impact not quantified" with the data that would be needed;
 * - effort in hours with the effort assumption;
 * - confidence with its basis;
 * - the validation plan;
 * - the LLM explanation, labeled with its model, when present.
 * Nothing here is derived or estimated by the dashboard.
 */

'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Bot, CheckCircle2, CircleSlash } from 'lucide-react';
import clsx from 'clsx';
import { Cases, Reading } from '@/components/cases';
import { placeName } from '@/components/code-block';
import { EvidenceCommits } from '@/components/evidence-commits';
import {
  CLOSED_STATUSES,
  STATUS_MOVES,
  getAnalysisHistory,
  updateOpportunityStatus,
  type AnalysisRun,
  type FindingReading,
  type Opportunity,
  type OpportunityWithCases,
  type OpportunityExplanation,
  type Ranking,
  type OpportunityStatus,
  type ImpactQuantification,
} from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useLiveApi } from '@/hooks/useApi';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { DASH, formatDateTime, formatHours, formatPercent, humanize, plural } from '@/lib/format';
import { kindLabel } from '@/lib/opportunity-kinds';
import { SeverityBadge } from './category-badge';
import { OpportunityStatusBadge } from './opportunity-status-badge';
import { Inline } from './inline';
import { buttonClass } from '@/components/button-class';
import { inputClass } from './page';
import { useProjectHref } from '@/lib/projects-context';

/** Split the engine's assumptions into the effort one, the confidence one, and the rest. */
export function splitAssumptions(assumptions: readonly string[] | undefined): {
  effort: string | undefined;
  confidence: string | undefined;
  other: string[];
} {
  const list = assumptions ?? [];
  const effort = list.find((a) => /^effort\b/i.test(a.trim()));
  const confidence = list.find((a) => /^confidence\b/i.test(a.trim()));
  return { effort, confidence, other: list.filter((a) => a !== effort && a !== confidence) };
}

function formatRange(q: Extract<ImpactQuantification, { status: 'quantified' }>): string {
  const n = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2));
  const range = q.low === q.high ? n(q.low) : `${n(q.low)}–${n(q.high)}`;
  return `${range} ${q.unit}${q.period ? ` per ${q.period}` : ''}`;
}

/** Compact impact label for lists. */
export function impactLabel(o: Pick<Opportunity, 'expected_impact'>): string {
  const q = o.expected_impact.quantification;
  if (q?.status === 'quantified') return `${q.metric}: ${formatRange(q)}`;
  return 'Impact not quantified';
}

function Block({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={clsx('rounded-xl border border-border bg-card p-4', className)}>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-secondary">{title}</h3>
      {children}
    </section>
  );
}

/**
 * A text the server writes as one statement per line (an opportunity's
 * problem: a finding each, then how many more): one paragraph when it is one
 * statement, a list when it is several.
 */
function Statements({ text }: { text: string }) {
  const statements = text.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  if (statements.length <= 1) return <p className="text-sm text-text-primary"><Inline text={statements[0] ?? ''} /></p>;
  return (
    <ul className="list-disc space-y-2 pl-5 text-sm text-text-primary marker:text-text-secondary">
      {statements.map((statement, i) => <li key={i} className="break-words"><Inline text={statement} /></li>)}
    </ul>
  );
}

/** Where it was found, by name: for an opportunity whose places the latest analysis no longer reports, or does not show yet. */
function FoundAt({ places }: { places: Opportunity['locations'] }) {
  const shown = places.slice(0, 20);
  return (
    <ul className="mt-3 space-y-1 text-xs text-text-secondary" aria-label="Where it was found">
      {shown.map((l, i) => <li key={`${placeName(l)}-${i}`}><code className="wrap-anywhere">{placeName(l)}</code></li>)}
      {places.length > shown.length && <li>and {plural(places.length - shown.length, 'more place')}</li>}
    </ul>
  );
}

function ImpactBlock({ opportunity }: { opportunity: Opportunity }) {
  const impact = opportunity.expected_impact;
  const q = impact.quantification;
  return (
    <Block title="Expected impact">
      <p className="text-sm text-text-primary">{impact.summary}</p>
      {q?.status === 'quantified' ? (
        <div className="mt-3 space-y-2" data-testid="impact-quantified">
          <p className="text-lg font-semibold text-text-primary">
            {q.metric}: <span className="tabular-nums">{formatRange(q)}</span>
          </p>
          <p className="text-sm text-text-secondary">
            <span className="font-medium text-text-primary">Formula:</span> <code className="break-words">{q.formula}</code>
          </p>
          {q.assumptions.length > 0 && (
            <div>
              <p className="text-sm font-medium text-text-primary">Assumptions</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-text-secondary">
                {q.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3" data-testid="impact-not-quantified">
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-200">
            <CircleSlash className="h-4 w-4" aria-hidden="true" />
            Impact not quantified
          </p>
          {q?.missing_data && q.missing_data.length > 0 ? (
            <>
              <p className="mt-1 text-sm text-text-secondary">Data needed to quantify it:</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-text-secondary">
                {q.missing_data.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-1 text-sm text-text-secondary">The server did not state which data is missing.</p>
          )}
        </div>
      )}
    </Block>
  );
}

/** What a person sees for each move, by where it starts: going back is said as going back. */
function moveLabel(from: OpportunityStatus, to: OpportunityStatus): string {
  if (to === 'proposed') return from === 'accepted' ? 'Back to proposed' : 'Reopen';
  if (to === 'accepted') return from === 'proposed' ? 'Accept' : 'Back to accepted';
  if (to === 'in_progress') return from === 'implemented' ? 'Back to in progress' : 'Start work';
  if (to === 'implemented') return 'Mark fixed';
  if (to === 'rejected') return 'Reject…';
  if (to === 'archived') return 'Archive';
  return humanize(to);
}

/** The move each status leads to: the one the button stands out for. */
const NEXT_MOVE: Partial<Record<OpportunityStatus, OpportunityStatus>> = { proposed: 'accepted', in_progress: 'implemented' };

/**
 * What each status means for the next analysis. The server verifies a fix only for an opportunity someone
 * decided to work on (accepted, in progress or marked fixed): what disappears without a decision may be code
 * deleted or moved, so it is shown as no longer detected, not as a verified fix. Said where the decision is made.
 * An opportunity made from the git history is verified by the history, not by the next analysis: its validation
 * plan says what has to change, and when, and this says so instead of promising the next analysis.
 */
export function statusGuidance(o: Pick<Opportunity, 'status' | 'false_positive'> & { validation?: Pick<Opportunity['validation'], 'verified_by'> }): string {
  if (o.validation?.verified_by === 'history') {
    const later = 'its rule reads the git history, so an analysis verifies the fix once the history it counted has changed: the validation plan below says what has to change, and when that can be';
    switch (o.status) {
      case 'proposed':
        return `Accept it before you fix it: ${later}. Fixed without a decision, it is shown as no longer detected, not as a verified fix.`;
      case 'accepted':
      case 'in_progress':
        return `Fix the cause the plan names, and mark it fixed when the change is merged: ${later}.`;
      case 'implemented':
        return `${later[0]!.toUpperCase()}${later.slice(1)}. Until then each analysis finds it again, which is not a regression.`;
      default:
        break;
    }
  }
  switch (o.status) {
    case 'proposed':
      return 'Accept it before you fix it: the next analysis then checks the fix and records it as verified. Fixed without a decision, it is shown as no longer detected, not as a verified fix.';
    case 'accepted':
      return 'Fix it and analyze again: the next analysis records the fix as verified when the rule no longer fires where it did.';
    case 'in_progress':
      return 'When the change is merged, mark it fixed or just analyze again: either way the next analysis checks it.';
    case 'implemented':
      return 'The next analysis verifies it when the rule no longer fires where it did; if it still fires, it stays open.';
    case 'validated':
      return 'Re-analysis found the rule no longer fires where it did. If it fires again, the next analysis reopens it as a regression.';
    case 'rejected':
      return o.false_positive
        ? 'As a false positive: it counts against this rule\'s confidence in this project, and is no longer open.'
        : 'As not worth doing: it is no longer open. Reopen it if that changes.';
    case 'archived':
      return 'It is no longer open. Reopen it if that changes.';
    default:
      return '';
  }
}

/**
 * The decision, at the top of the opportunity: one button for each move the server allows from its status,
 * the expected one standing out, and what the status means for the next analysis. Rejecting asks why first.
 */
function DecisionBar({ opportunity, onChanged }: { opportunity: Opportunity; onChanged?: (o: OpportunityWithCases) => void }) {
  const { user } = useAuth();
  const canDecide = hasRole(user?.role, 'analyst') && onChanged !== undefined;
  const moves = STATUS_MOVES[opportunity.status];
  const [rejecting, setRejecting] = useState(false);
  const [falsePositive, setFalsePositive] = useState<boolean | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState<OpportunityStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function move(to: OpportunityStatus, why?: { falsePositive: boolean; reason: string }) {
    if (!onChanged) return;
    setSaving(to);
    setError(null);
    try {
      onChanged(await updateOpportunityStatus(opportunity.id, to, why?.reason.trim() || undefined, why ? why.falsePositive : undefined));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(null);
    }
  }

  function submitRejection(e: FormEvent) {
    e.preventDefault();
    if (falsePositive === null) return;
    void move('rejected', { falsePositive, reason });
  }

  return (
    <section aria-label="Decision" className="rounded-xl border border-accent-purple/25 bg-accent-purple/[0.06] p-4">
      <div className="mb-2"><OpportunityStatusBadge status={opportunity.status} /></div>
      <p className="text-sm text-text-primary" data-testid="status-guidance">
        <span className="font-semibold">{STATUS_NAME[opportunity.status]}.</span> {statusGuidance(opportunity)}
      </p>
      {opportunity.issue && (
        <p className="mt-2 text-xs text-text-secondary" data-testid="issue-link">
          Tracked as{' '}
          <a href={opportunity.issue.url} target="_blank" rel="noopener noreferrer" className="text-link">
            issue #{opportunity.issue.number}
          </a>{' '}
          ({opportunity.issue.state}) in the repository&apos;s tracker. Recurrsive keeps it to the decision and to what the next analysis verifies.
        </p>
      )}
      {canDecide && moves.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {moves.map((to) => (
            <button
              key={to}
              type="button"
              disabled={saving !== null}
              aria-expanded={to === 'rejected' ? rejecting : undefined}
              onClick={() => (to === 'rejected' ? setRejecting((v) => !v) : void move(to))}
              className={buttonClass(NEXT_MOVE[opportunity.status] === to ? 'primary' : to === 'rejected' ? 'danger' : 'secondary', 'sm')}
            >
              {saving === to ? 'Saving…' : moveLabel(opportunity.status, to)}
            </button>
          ))}
        </div>
      )}
      {canDecide && rejecting && (
        <form onSubmit={submitRejection} className="mt-3 space-y-3 rounded-lg border border-white/10 bg-base/60 p-3">
          <fieldset className="space-y-1.5 text-sm">
            <legend className="mb-1 text-xs text-text-secondary">Why reject it?</legend>
            <label className="flex items-start gap-2 text-text-primary">
              <input type="radio" name="why" checked={falsePositive === true} onChange={() => setFalsePositive(true)} className="mt-1" />
              <span>
                The finding is wrong here (false positive)
                <span className="block text-xs text-text-secondary">Lowers this rule&apos;s confidence for the project.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-text-primary">
              <input type="radio" name="why" checked={falsePositive === false} onChange={() => setFalsePositive(false)} className="mt-1" />
              <span>
                It is real, but not worth doing
                <span className="block text-xs text-text-secondary">The rule&apos;s confidence is unchanged.</span>
              </span>
            </label>
          </fieldset>
          <label className="block text-xs text-text-secondary">
            <span className="mb-1 block">Reason (optional)</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} placeholder="e.g. generated code; checked by hand" className={inputClass} />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={falsePositive === null || saving !== null} className={buttonClass('danger', 'sm')}>
              {saving === 'rejected' ? 'Saving…' : 'Reject'}
            </button>
            <button type="button" onClick={() => setRejecting(false)} className={buttonClass('secondary', 'sm')}>
              Cancel
            </button>
          </div>
          <p className="text-xs text-text-secondary">
            To accept one location on purpose instead, put <code>recurrsive-ignore &lt;rule&gt; -- &lt;reason&gt;</code> on its line.
          </p>
        </form>
      )}
      {!canDecide && moves.length > 0 && user && (
        <p className="mt-2 text-xs text-text-secondary">Analysts and admins record decisions on opportunities.</p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-state-danger">
          {error}
        </p>
      )}
    </section>
  );
}

/** A status as a person says it. */
const STATUS_NAME: Record<OpportunityStatus, string> = {
  proposed: 'Not decided yet',
  accepted: 'Accepted',
  in_progress: 'In progress',
  implemented: 'Marked fixed',
  validated: 'Fix verified',
  rejected: 'Rejected',
  archived: 'Archived',
};

const RESOLUTION_TEXT: Record<NonNullable<Opportunity['resolution']>, string> = {
  verified: 'Verified by re-analysis: the rule no longer reports it',
  no_longer_detected: 'No longer detected (not counted as a fix)',
  suppressed: 'Suppressed in the repository (accepted on purpose, not counted as a fix)',
};

/** What was decided and what re-analysis measured, when there is anything to say. */
function OutcomeBlock({ opportunity: o }: { opportunity: Opportunity }) {
  const rows: Array<[string, string]> = [];
  if (o.resolution) rows.push(['Closed by', RESOLUTION_TEXT[o.resolution]]);
  if (o.status === 'rejected' && o.false_positive !== undefined) {
    rows.push(['Rejected as', o.false_positive ? 'A false positive (lowers the rule\'s confidence)' : 'Real, but not worth doing']);
  }
  if (o.decision_reason) rows.push(['Reason', o.decision_reason]);
  if (o.implemented_at) rows.push(['Implemented', formatDateTime(o.implemented_at)]);
  if (o.validated_at) rows.push(['Validated', formatDateTime(o.validated_at)]);
  if (o.actual_impact?.summary) rows.push(['Measured', o.actual_impact.summary]);
  if (rows.length === 0) return null;
  return (
    <Block title="Outcome">
      <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[max-content_1fr]" data-testid="outcome">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-text-secondary">{k}</dt>
            <dd className="break-words text-text-primary">{v}</dd>
          </div>
        ))}
      </dl>
    </Block>
  );
}

/** The model's reading of this opportunity: what is wrong here, each finding it checked, its priority and effort here, a fix plan. */
function ExplanationBlock({ explanation: e, locations, apart }: { explanation: OpportunityExplanation; locations: number; /** The readings of places this page shows no code of. */ apart: readonly FindingReading[] }) {
  return (
    <Block title="Explanation" className="border-purple-500/30 bg-purple-500/[0.06]">
      <p className="mb-2 flex flex-wrap items-center gap-2 text-xs text-purple-100" data-testid="explanation-label">
        <Bot className="h-4 w-4" aria-hidden="true" />
        Written by a language model ({e.model}) on {formatDateTime(e.generated_at)}. It reads the rule&apos;s findings and numbers in
        this project&apos;s context and changes none of them.
      </p>
      <p className="text-sm text-text-primary"><Inline text={e.summary} /></p>
      {e.findings.length > 0 && (
        <div className="mt-3">
          <p className="text-sm font-medium text-text-primary">
            {apart.length === e.findings.length ? 'Findings checked' : 'Findings checked beside their code'} ({e.findings.length} of {plural(locations, 'location')}, those whose code the model read)
          </p>
          {apart.length > 0 && (
            <ul className="mt-1 space-y-1.5" data-testid="explanation-findings">
              {apart.map((f) => (
                <li key={f.location}>
                  <code className="text-sm text-text-primary wrap-anywhere">{f.location}</code>
                  <Reading reading={f} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <p className="mt-3 text-sm text-text-primary" data-testid="explanation-priority">
        <span className="font-medium">Priority here: </span>
        {e.priority}
      </p>
      <p className="mt-2 text-sm text-text-primary" data-testid="explanation-effort">
        <span className="font-medium">Effort here: </span>
        {e.effort}
      </p>
      {e.steps.length > 0 && (
        <div className="mt-3">
          <p className="text-sm font-medium text-text-primary">Fix plan</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-text-primary">
            {e.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
      )}
      {e.caveats.length > 0 && (
        <div className="mt-3">
          <p className="text-sm font-medium text-text-primary">Caveats</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-text-secondary">
            {e.caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
    </Block>
  );
}

/** Where it ranks and what its priority is made of: the rule engine's formula with this opportunity's numbers. */
function PriorityBlock({ ranking: r }: { ranking: Ranking }) {
  return (
    <Block title="Priority">
      <p className="text-lg font-semibold tabular-nums text-text-primary" data-testid="priority-rank">
        {r.rank !== null ? `Rank ${r.rank} of ${r.of} open` : 'Not ranked (decided)'}
        {r.rank !== null && <> <span className="ml-1 text-sm font-normal text-text-secondary">score {r.score.toFixed(2)}</span></>}
      </p>
      {r.rank !== null ? (
        <p className="mt-1 text-sm tabular-nums text-text-secondary" data-testid="priority-formula">
          {r.formula}
        </p>
      ) : (
        <p className="mt-1 text-sm text-text-secondary">Decided opportunities need no more work, so they rank below every open one.</p>
      )}
      <p className="mt-1 text-xs text-text-secondary">
        Open opportunities are ranked by this value, the risk a fix removes per hour of work: the severity weights of its locations (critical 40, high 10, medium 3, low 1) times the rule&apos;s confidence, divided by the effort. The score is 1 − e^(−priority/10).
      </p>
    </Block>
  );
}

/** Why the latest analysis left this open opportunity without an explanation, from what that run recorded. */
export function missingExplanationReason(run: AnalysisRun | undefined, opportunityId: string): { text: string; settings: boolean } {
  const e = run?.explanations;
  if (!run) return { text: 'This project has no successful analysis yet; explanations are written after one.', settings: false };
  if (!e?.requested) {
    return { text: 'The latest analysis did not ask the model for explanations. They are written after each analysis when language-model explanations are on in Workspace settings.', settings: true };
  }
  const failure = e.failures?.find((f) => f.opportunity_id === opportunityId);
  if (failure) return { text: `The model's explanation failed in the latest analysis: ${failure.error}. The next analysis tries again.`, settings: false };
  if (e.explained + e.reused === 0 && e.failed === 0 && e.error) return { text: `Explanations were not written in the latest analysis: ${e.error}.`, settings: true };
  return { text: 'It was not open when the latest analysis explained the open opportunities; the next analysis explains it.', settings: false };
}

function MissingExplanation({ opportunityId, isAdmin }: { opportunityId: string; isAdmin: boolean }) {
  const history = useLiveApi(() => getAnalysisHistory(), []);
  if (history.loading || history.error || !history.data) return null;
  const reason = missingExplanationReason(history.data.find((r) => r.status === 'success'), opportunityId);
  return (
    <Block title="Explanation">
      <p className="text-sm text-text-secondary" data-testid="explanation-missing">
        <Bot className="mr-1.5 inline h-4 w-4" aria-hidden="true" />
        No explanation yet. {reason.text}
        {reason.settings && isAdmin ? <> <Link href="/settings" className="underline underline-offset-2">Workspace settings</Link></> : null}
      </p>
    </Block>
  );
}

/**
 * What is wrong, and where: case by case with the code of each. Without
 * cases (the latest analysis found nothing of it, or they are being read) as
 * it was stated, with the places it was found at and the commits it counted.
 */
function WhatIsWrong({ opportunity: o }: { opportunity: Opportunity & Partial<OpportunityWithCases> }) {
  const cases = o.cases ?? [];
  if (cases.length > 0) {
    const count = o.case_count ?? cases.length;
    return (
      <Block title={count > 1 ? `What is wrong, and where (${count})` : 'What is wrong, and where'}>
        <Cases cases={cases} count={count} note={o.code_note ?? null} readings={o.explanation?.findings ?? []} />
      </Block>
    );
  }
  const counted = o.evidence.filter((ev) => ev.type !== 'code');
  return (
    <Block title="Problem">
      <Statements text={o.problem} />
      {o.locations.length > 0 && <FoundAt places={o.locations} />}
      {counted.map((ev) => (
        <div key={ev.id} className="mt-3 text-sm text-text-secondary">
          <p>{ev.description}</p>
          <EvidenceCommits evidence={ev} />
        </div>
      ))}
    </Block>
  );
}

/** What it is, at a glance: its severity, kind and rank, its title and its rule. */
function Head({ opportunity: o }: { opportunity: Opportunity }) {
  return (
    <header>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <SeverityBadge severity={o.severity} />
        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-text-secondary">{humanize(o.category)}</span>
        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-text-secondary">{kindLabel(o.type)}</span>
        {o.ranking.rank !== null && (
          <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 tabular-nums text-text-secondary">
            Rank {o.ranking.rank} of {o.ranking.of}
          </span>
        )}
      </div>
      <h2 className="text-xl font-bold leading-snug text-text-primary">{o.title}</h2>
      <p className="mt-1 text-xs text-text-secondary">
        Rule {o.reasoning.proposer.replace(/^rule:/, '')} · updated {formatDateTime(o.updated_at)}
      </p>
    </header>
  );
}

export default function OpportunityDetail({
  opportunity,
  onChanged,
}: {
  /** With its cases, once they are read: a list gives an opportunity without them. */
  opportunity: Opportunity & Partial<OpportunityWithCases>;
  onChanged?: (o: OpportunityWithCases) => void;
}) {
  const { user } = useAuth();
  const href = useProjectHref();
  const o = opportunity;
  const { effort, confidence, other } = splitAssumptions(o.assumptions);
  const beside = new Set((o.cases ?? []).flatMap((c) => c.locations.map((l) => `${l.file}:${l.start_line ?? ''}`)));
  const confidenceBasis = confidence ?? (o.reasoning.reasoning_trace ? `Detection basis: ${o.reasoning.reasoning_trace}` : undefined);

  return (
    <article className="space-y-4" aria-label={o.title}>
      <Head opportunity={o} />

      <DecisionBar key={`${o.id}-${o.status}`} opportunity={o} onChanged={onChanged} />

      <WhatIsWrong opportunity={o} />

      <Block title="Recommendation">
        <p className="text-sm text-text-primary"><Inline text={o.recommendation} /></p>
      </Block>

      {o.explanation ? (
        <ExplanationBlock explanation={o.explanation} locations={o.locations.length} apart={o.explanation.findings.filter((f) => !beside.has(f.location))} />
      ) : CLOSED_STATUSES.has(o.status) ? null : (
        <MissingExplanation opportunityId={o.id} isAdmin={hasRole(user?.role, 'admin')} />
      )}

      <ImpactBlock opportunity={o} />

      <PriorityBlock ranking={o.ranking} />

      <div className="grid gap-4 md:grid-cols-2">
        <Block title="Effort">
          <p className="text-lg font-semibold tabular-nums text-text-primary" data-testid="effort-hours">
            {o.effort.estimated_hours !== undefined ? formatHours(o.effort.estimated_hours) : 'Not estimated'}
            <span className="ml-2 text-sm font-normal text-text-secondary">size {o.effort.t_shirt.toUpperCase()}</span>
          </p>
          {effort ? (
            <p className="mt-1 text-sm text-text-secondary">{effort}</p>
          ) : (
            <p className="mt-1 text-sm text-text-secondary">The server did not state how this estimate was made.</p>
          )}
          {o.effort.skills_required.length > 0 && (
            <p className="mt-2 text-xs text-text-secondary">Skills: {o.effort.skills_required.join(', ')}</p>
          )}
        </Block>
        <Block title="Confidence">
          <p className="text-lg font-semibold tabular-nums text-text-primary" data-testid="confidence">
            {formatPercent(o.confidence)}
          </p>
          <p className="mt-1 text-sm text-text-secondary">{confidenceBasis ?? 'The server did not state a basis for this confidence.'}</p>
        </Block>
      </div>

      {other.length > 0 && (
        <Block title="Other assumptions">
          <ul className="list-disc space-y-1 pl-5 text-sm text-text-secondary">
            {other.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Block>
      )}

      <Block title="Validation plan">
        {o.validation.steps.length > 0 ? (
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-text-primary" data-testid="validation-steps">
            {o.validation.steps.map((s, i) => (
              <li key={`${i}-${s.description}`}>
                {s.description} <span className="text-xs text-text-secondary">({humanize(s.type)})</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-text-secondary">No validation steps were provided.</p>
        )}
        {o.validation.success_criteria.length > 0 && (
          <div className="mt-3">
            <p className="text-sm font-medium text-text-primary">Success criteria</p>
            <ul className="mt-1 space-y-1 text-sm text-text-secondary">
              {o.validation.success_criteria.map((c) => (
                <li key={c} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-300" aria-hidden="true" />
                  {c}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Block>

      {(o.risk.description || o.risk.mitigations.length > 0) && (
        <Block title={`Risk of the change: ${o.risk.level}`}>
          <p className="text-sm text-text-primary">{o.risk.description}</p>
          {o.risk.mitigations.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-text-secondary">
              {o.risk.mitigations.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
        </Block>
      )}

      <OutcomeBlock opportunity={o} />

      <p className="text-xs text-text-secondary">
        ID <code>{o.id}</code>
        {o.related.length > 0 && (
          <>
            {' '}· related:{' '}
            {o.related.map((id, i) => (
              <span key={id}>
                {i > 0 && ', '}
                <Link href={href(`/opportunities/${encodeURIComponent(id)}`)} className="text-link">
                  {id.slice(0, 8)}
                </Link>
              </span>
            ))}
          </>
        )}
        {o.related.length === 0 && ` · created ${formatDateTime(o.created_at) || DASH}`}
      </p>
    </article>
  );
}
