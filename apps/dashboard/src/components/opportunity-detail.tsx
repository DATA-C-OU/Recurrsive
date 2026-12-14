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
import { Bot, CheckCircle2, CircleSlash, FileCode2 } from 'lucide-react';
import clsx from 'clsx';
import { EvidenceCommits } from '@/components/evidence-commits';
import {
  CLOSED_STATUSES,
  STATUS_MOVES,
  getAnalysisHistory,
  updateOpportunityStatus,
  type AnalysisRun,
  type Citation,
  type FindingDebate,
  type FindingVerdict,
  type Opportunity,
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
import { SeverityBadge } from './category-badge';
import { OpportunityStatusBadge } from './opportunity-status-badge';
import { Inline } from './inline';
import { buttonClass, inputClass } from './page';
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

export function ImpactBlock({ opportunity }: { opportunity: Opportunity }) {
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
 * What each status means for later evidence. A validated opportunity means its original rule no longer
 * reports the tracked issue after a tracked change; this is rule-level evidence, not proof of functional
 * correctness. A disappearance without a tracked decision is shown separately as no longer detected.
 * An opportunity made from git history is validated by the history condition in its plan, not by the next
 * analysis alone.
 */
export function statusGuidance(o: Pick<Opportunity, 'status' | 'false_positive'> & { validation?: Pick<Opportunity['validation'], 'verified_by'> }): string {
  if (o.validation?.verified_by === 'history') {
    const later = 'its rule reads the git history, so it is validated only once the history it counted has changed: the validation plan below says what has to change, and when that can be';
    switch (o.status) {
      case 'proposed':
        return `Accept it before you start work: ${later}. Without a prior decision, disappearance is shown as no longer detected, not as validated.`;
      case 'accepted':
      case 'in_progress':
        return `Complete the change and mark it fixed when merged: ${later}.`;
      case 'implemented':
        return `${later[0]!.toUpperCase()}${later.slice(1)}. Until then each analysis may still find it; that is not a regression.`;
      case 'validated':
        return 'Validated. The latest analysis no longer reports this history-based finding. Its validation plan names the Git-history condition to check; this status records the rule result, not a complete test or human-review result. Tests and human review still matter.';
      default:
        break;
    }
  }
  switch (o.status) {
    case 'proposed':
      return 'Accept it before you start work. After a tracked change, a later analysis checks whether this rule still reports the issue. If it no longer does, Recurrsive records rule-level validation; that does not prove functional correctness. Without a prior decision, disappearance is shown as no longer detected, not as validated.';
    case 'accepted':
      return 'After a tracked change, analyze again. If this rule no longer reports the issue at its previous locations, Recurrsive records rule-level validation. That is not proof of functional correctness; tests and review still matter.';
    case 'in_progress':
      return 'When the change is merged, mark it fixed or analyze again. The next analysis records whether this rule still reports the issue; it does not establish functional correctness.';
    case 'implemented':
      return 'The next analysis validates the tracked opportunity when the original rule no longer reports the issue at its prior locations. This is rule-level evidence, not proof of functional correctness; tests and review still matter. If the rule still reports it, the opportunity stays open.';
    case 'validated':
      return 'The later analysis no longer reports this rule\'s tracked issue. This confirms only the rule-level result, not functional correctness; tests and review still matter. If the rule reports it again, a later analysis records a regression.';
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
function DecisionBar({ opportunity, onChanged }: { opportunity: Opportunity; onChanged?: (o: Opportunity) => void }) {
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
          <a href={opportunity.issue.url} target="_blank" rel="noopener noreferrer" className="text-accent-purple hover:underline">
            issue #{opportunity.issue.number}
          </a>{' '}
          ({opportunity.issue.state}) in the repository&apos;s tracker. Recurrsive keeps it to the decision and to what the next analysis records.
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
  validated: 'Validated by re-analysis',
  rejected: 'Rejected',
  archived: 'Archived',
};

const RESOLUTION_TEXT: Record<NonNullable<Opportunity['resolution']>, string> = {
  verified: 'Rule no longer reports the tracked issue after a tracked change',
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

const VERDICT: Record<FindingVerdict, { label: string; className: string }> = {
  confirmed: { label: 'Confirmed', className: 'border-state-success/30 bg-state-success/10 text-state-success' },
  likely_false_positive: { label: 'Likely false positive', className: 'border-state-warning/30 bg-state-warning/10 text-state-warning' },
  unclear: { label: 'Unclear', className: 'border-border bg-card text-text-secondary' },
};

/** What a debater relied on: each cited line and the words quoted from it. */
function Cites({ cites }: { cites: Citation[] }) {
  if (cites.length === 0) return null;
  return (
    <ul className="mt-0.5 space-y-0.5">
      {cites.map((c) => (
        <li key={`${c.at}|${c.quote}`} className="break-words">
          <code className="text-text-primary">{c.at}</code> “{c.quote}”
        </li>
      ))}
    </ul>
  );
}

/**
 * How a verdict was debated against more of the repository: how it ended,
 * and each round's lookups, evidence, challenge and answer. A changed or
 * disputed verdict says that the summary and plan around it were written
 * from the first reading.
 */
export function DebateNote({ debate: d }: { debate: FindingDebate }) {
  const rounds = `${plural(d.rounds.length, 'round')} that added code the first reading had not seen`;
  const ending = {
    upheld: `Debated: upheld after ${rounds}.`,
    changed: `Debated: changed from ${VERDICT[d.first.verdict].label.toLowerCase()} after ${rounds}. The summary and plan above were written from the first reading.`,
    disputed: `Debated: disputed after ${rounds}; the first reading found it ${VERDICT[d.first.verdict].label.toLowerCase()}. The summary and plan above were written from it.`,
    unresolved: `The debate could not finish${d.error ? ` (${d.error})` : ''}; the first reading stands.`,
  }[d.outcome];
  return (
    <div className="mt-1 text-xs text-text-secondary" data-testid="debate">
      <p className={d.outcome === 'changed' || d.outcome === 'disputed' ? 'text-amber-200' : undefined}>{ending}</p>
      {d.outcome !== 'upheld' ? <p>First reading ({VERDICT[d.first.verdict].label.toLowerCase()}): <Inline text={d.first.reason} /></p> : null}
      <details className="mt-1">
        <summary className="cursor-pointer text-text-primary">How it was debated</summary>
        <ol className="mt-1 list-decimal space-y-2 pl-5">
          {d.rounds.map((r, i) => (
            <li key={`round-${i + 1}`}>
              <p>
                Looked up {r.lookups.map((l) => (l.kind === 'definition' ? `the definition of ${l.term}` : `where “${l.term}” appears`)).join(', ')}.
              </p>
              <ul className="list-disc pl-4">
                {r.evidence.map((e) => (
                  <li key={e} className="break-words">{e}</li>
                ))}
              </ul>
              {r.challenge ? (
                <div className="mt-1">
                  <p>
                    <span className="font-medium text-text-primary">Challenge: </span>
                    {r.challenge.stands
                      ? `the verdict stands${r.challenge.ungrounded ? ' (another verdict was proposed without citing a line shown, so it did not count)' : ''}. `
                      : `${VERDICT[r.challenge.verdict].label.toLowerCase()}. `}
                    <Inline text={r.challenge.reason} />
                  </p>
                  <Cites cites={r.challenge.cites} />
                </div>
              ) : (
                <p className="mt-1">The exchange failed.</p>
              )}
              {r.defense ? (
                <div className="mt-1">
                  <p>
                    <span className="font-medium text-text-primary">Answer: </span>
                    {r.defense.concedes ? (r.defense.ungrounded ? 'held without citing a line shown, which counts as conceding. ' : 'conceded. ') : 'held. '}
                    <Inline text={r.defense.reason} />
                  </p>
                  <Cites cites={r.defense.cites} />
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}

/** The model's reading of this opportunity: what is wrong here, each finding it checked, its priority and effort here, a fix plan. */
export function ExplanationBlock({ explanation: e, locations }: { explanation: OpportunityExplanation; locations: number }) {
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
            Findings checked ({e.findings.length} of {plural(locations, 'location')}, those whose code the model read)
          </p>
          <ul className="mt-1 space-y-1.5" data-testid="explanation-findings">
            {e.findings.map((f) => (
              <li key={f.location} className="text-sm">
                <span className={clsx('mr-2 inline-block rounded-full border px-2 py-0.5 text-xs', VERDICT[f.verdict].className)}>
                  {VERDICT[f.verdict].label}
                </span>
                <code className="text-text-primary wrap-anywhere">{f.location}</code>
                <span className="block text-text-secondary sm:ml-2 sm:inline"><Inline text={f.reason} /></span>
                {f.debate ? <DebateNote debate={f.debate} /> : null}
              </li>
            ))}
          </ul>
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
export function PriorityBlock({ ranking: r }: { ranking: Ranking }) {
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

export default function OpportunityDetail({
  opportunity,
  onChanged,
  showTitle = true,
}: {
  opportunity: Opportunity;
  onChanged?: (o: Opportunity) => void;
  showTitle?: boolean;
}) {
  const { user } = useAuth();
  const href = useProjectHref();
  const o = opportunity;
  const { effort, confidence, other } = splitAssumptions(o.assumptions);
  const confidenceBasis = confidence ?? (o.reasoning.reasoning_trace ? `Detection basis: ${o.reasoning.reasoning_trace}` : undefined);

  return (
    <article className="space-y-4" aria-label={o.title}>
      {showTitle && (
        <header>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
            <SeverityBadge severity={o.severity} />
            <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-text-secondary">{humanize(o.category)}</span>
            <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-text-secondary">{humanize(o.type)}</span>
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
      )}

      <DecisionBar key={`${o.id}-${o.status}`} opportunity={o} onChanged={onChanged} />

      <div className="grid gap-4 md:grid-cols-2 [&>*]:min-w-0">
        <Block title="Problem">
          <Statements text={o.problem} />
        </Block>
        <Block title="Recommendation">
          <p className="text-sm text-text-primary"><Inline text={o.recommendation} /></p>
        </Block>
      </div>

      {o.explanation ? (
        <ExplanationBlock explanation={o.explanation} locations={o.locations.length} />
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

      <Block title={`Evidence (${o.evidence.length})`}>
        {o.locations.length === 0 && o.evidence.length === 0 ? (
          <p className="text-sm text-text-secondary">No evidence recorded.</p>
        ) : (
          <ul className="space-y-1.5">
            {o.evidence.map((ev) => (
              <li key={ev.id} className="flex items-start gap-2 text-sm">
                <FileCode2 className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                <span className="min-w-0">
                  <code className="text-text-primary wrap-anywhere">{ev.description}</code>
                  {/* The rule's own evidence carries the opportunity's confidence, said once above; only what differs is said here */}
                  {(ev.source !== o.reasoning.proposer || ev.confidence !== o.confidence) && (
                    <span className="ml-2 text-xs text-text-secondary">
                      {ev.source} · detection confidence {formatPercent(ev.confidence)}
                    </span>
                  )}
                  <EvidenceCommits evidence={ev} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Block>

      <OutcomeBlock opportunity={o} />


      <p className="text-xs text-text-secondary">
        ID <code>{o.id}</code>
        {o.related.length > 0 && (
          <>
            {' '}· related:{' '}
            {o.related.map((id, i) => (
              <span key={id}>
                {i > 0 && ', '}
                <Link href={href(`/opportunities/${encodeURIComponent(id)}`)} className="text-accent-purple hover:underline">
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
