/**
 * @module Opportunity detail
 *
 * An opportunity read top to bottom: what is wrong with its code, how to fix
 * it, the decision (beside them where there is room), then what it all rests
 * on, one line each that opens: rank and formula, effort and confidence with
 * their basis, impact as a quantified range or what is missing to state one,
 * how the fix is verified, the model's reading, labeled as one. Shown exactly
 * as the engine stated it: nothing here is derived or estimated by the page.
 */

'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Bot } from 'lucide-react';
import { Cases, Reading, someClosed } from '@/components/cases';
import { placeName, PlaceText } from '@/components/code-block';
import { keyShown, moveKey, moveLabel, RejectForm, sayDecided, takeBack } from '@/components/decide';
import { EvidenceCommits } from '@/components/evidence-commits';
import { Example } from '@/components/example';
import { FixWith } from '@/components/fix-with';
import { More, Opens, Rows, RowSummary } from '@/components/opens';
import { Steps } from '@/components/steps';
import { WrittenFix } from '@/components/written-fix';
import {
  CLOSED_STATUSES,
  STATUS_MOVES,
  getAnalysisHistory,
  getOpportunity,
  ruleOf,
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
import { DASH, formatCount, formatDateTime, formatHours, formatPercent, humanize, plural } from '@/lib/format';
import { useActions } from '@/hooks/useActions';
import { kindLabel } from '@/lib/opportunity-kinds';
import { AlsoCalled } from './also-called';
import { SeverityBadge } from './category-badge';
import { Inline } from './inline';
import { buttonClass } from '@/components/button-class';
import { TellUs } from '@/components/tell-us';
import { useProjectHref } from '@/lib/projects-context';
import { PRODUCT } from '@/lib/product';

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

/** A part of the page under its name, with what can be done with all of it. `under` is the level of the title it stands under. */
function Part({ title, under, action, children }: { title: string; under: 1 | 2; action?: ReactNode; children: ReactNode }) {
  const Name = under === 1 ? 'h2' : 'h3';
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <Name className="text-sm font-semibold text-ink">{title}</Name>
        {action}
      </div>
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
  if (statements.length <= 1) return <p className="text-sm text-ink"><Inline text={statements[0] ?? ''} /></p>;
  return (
    <ul className="list-disc space-y-2 pl-5 text-sm text-ink marker:text-muted">
      {statements.map((statement, i) => <li key={i} className="break-words"><Inline text={statement} /></li>)}
    </ul>
  );
}

/** Where it was found, by name: for an opportunity whose places the latest analysis no longer reports, or does not show yet. */
function FoundAt({ places }: { places: Opportunity['locations'] }) {
  const shown = places.slice(0, 20);
  return (
    <ul className="mt-3 space-y-1 text-xs text-muted" aria-label="Where it was found">
      {shown.map((l, i) => <li key={`${placeName(l)}-${i}`}><code className="wrap-anywhere"><PlaceText name={placeName(l)} /></code></li>)}
      {places.length > shown.length && <li>and {plural(places.length - shown.length, 'more place')}</li>}
    </ul>
  );
}

function ImpactRow({ opportunity }: { opportunity: Opportunity }) {
  const q = opportunity.expected_impact.quantification;
  if (q?.status === 'quantified') {
    return (
      <Opens summary={<RowSummary name="Impact">{q.metric}: <span className="tabular-nums">{formatRange(q)}</span></RowSummary>} data-testid="impact-quantified">
        <p className="text-sm text-muted">
          <span className="font-medium text-ink">Formula:</span> <code className="break-words">{q.formula}</code>
        </p>
        {q.assumptions.length > 0 && (
          <div>
            <p className="text-sm font-medium text-ink">Assumptions</p>
            <Listed items={q.assumptions} />
          </div>
        )}
      </Opens>
    );
  }
  return (
    <Opens summary={<RowSummary name="Impact">Not quantified</RowSummary>} data-testid="impact-not-quantified">
      {q?.missing_data && q.missing_data.length > 0 ? (
        <div>
          <p className="text-sm text-muted">Data needed to quantify it:</p>
          <Listed items={q.missing_data} />
        </div>
      ) : (
        <p className="text-sm text-muted">No runtime data measures this effect.</p>
      )}
    </Opens>
  );
}

/** Several short texts, one under the other. */
function Listed({ items }: { items: readonly string[] }) {
  return (
    <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-muted">
      {items.map((item) => <li key={item}>{item}</li>)}
    </ul>
  );
}

/** The move each status leads to: the one the button stands out for. */
const NEXT_MOVE: Partial<Record<OpportunityStatus, OpportunityStatus>> = { proposed: 'accepted', in_progress: 'implemented' };

/**
 * What each status means for the next analysis, said where the decision is made. The server verifies a fix of an
 * opportunity someone decided to work on (accepted, in progress or marked fixed), and of one nobody decided on when
 * the code of every file it was found in changed; what else disappears is shown as no longer detected.
 * An opportunity made from the git history is verified by the history, not by the next analysis: its validation
 * plan says what has to change, and when, and this says so instead of promising the next analysis.
 */
export function statusGuidance(o: Pick<Opportunity, 'status' | 'false_positive'> & { validation?: Pick<Opportunity['validation'], 'verified_by'> }): string {
  if (o.validation?.verified_by === 'history') {
    const later = 'its rule reads the git history, so an analysis verifies the fix once the history it counted has changed: "How a fix is verified", below, says what has to change, and when that can be';
    switch (o.status) {
      case 'proposed':
        return `Accept it to take it on, or reject it with the reason. When it is fixed, ${later}; one nobody accepted is then shown as no longer detected, not as a verified fix.`;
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
      return 'Accept it to take it on, or reject it with the reason. Fixed before anyone decides, the next analysis verifies it too, if every file it was found in has changed.';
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
 * The decision: one button for each move the server allows from its status, the expected one standing out, what
 * the status means for the next analysis, and what was decided and measured so far. Rejecting asks why first.
 */
function DecisionBar({ opportunity, onChanged }: { opportunity: Opportunity; onChanged?: (o: OpportunityWithCases) => void }) {
  const { user } = useAuth();
  const canDecide = hasRole(user?.role, 'analyst') && onChanged !== undefined;
  const moves = STATUS_MOVES[opportunity.status];
  const [rejecting, setRejecting] = useState(false);
  const [saving, setSaving] = useState<OpportunityStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const from = opportunity.status;
  const before = opportunity.before_decision;

  /** Read it again, with its cases, and hand it to the page. */
  const readAgain = async () => onChanged?.(await getOpportunity(opportunity.id));

  async function save(status: OpportunityStatus, act: () => Promise<void>) {
    setSaving(status);
    setError(null);
    try {
      await act();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(null);
    }
  }
  const move = (to: OpportunityStatus, why?: { falsePositive: boolean; reason: string }) => save(to, async () => {
    onChanged?.(await updateOpportunityStatus(opportunity.id, to, why?.reason.trim() || undefined, why?.falsePositive));
    sayDecided(to, [opportunity], 0, () => void readAgain());
  });
  const undo = (to: OpportunityStatus) => save(to, () => takeBack([opportunity.id], () => void readAgain()));
  const press = (to: OpportunityStatus) => (to === 'rejected' ? setRejecting((v) => !v) : void move(to));

  // Undone, it goes back by itself: the button that would only take it there is not needed beside it
  const offered = moves.filter((to) => to !== before?.status || moveKey(from, to) !== undefined);
  useActions('open', 'This opportunity', canDecide && saving === null ? offered.flatMap((to) => {
    const key = moveKey(from, to);
    return key ? [{ key, says: moveLabel(from, to), run: () => press(to) }] : [];
  }) : []);

  return (
    <section aria-label="Decision" className="rounded-lg border border-edge bg-raised p-4">
      <p className="mb-1 text-sm font-semibold text-ink" data-testid="status">{STATUS_NAME[opportunity.status]}</p>
      <p className="text-sm text-muted" data-testid="status-guidance">{statusGuidance(opportunity)}</p>
      {opportunity.status === 'rejected' && opportunity.false_positive && (
        <p className="mt-1 text-sm text-muted">Is the rule wrong for others too? <TellUs rule={ruleOf(opportunity)}>Tell its makers</TellUs>, on their public tracker. Nothing of yours is filled in.</p>
      )}
      <Outcome opportunity={opportunity} />
      {opportunity.issue && (
        <p className="mt-2 text-xs text-muted" data-testid="issue-link">
          Tracked as{' '}
          <a href={opportunity.issue.url} target="_blank" rel="noopener noreferrer" className="text-link">
            {opportunity.issue.label}
          </a>{' '}
          ({opportunity.issue.state}) in {opportunity.issue.system}. {PRODUCT.name} keeps it to the decision and to what the next analysis verifies.
        </p>
      )}
      {canDecide && (offered.length > 0 || before) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {offered.map((to) => (
            <button
              key={to}
              type="button"
              disabled={saving !== null}
              aria-expanded={to === 'rejected' ? rejecting : undefined}
              {...keyShown(moveKey(from, to))}
              onClick={() => press(to)}
              className={buttonClass(NEXT_MOVE[from] === to ? 'primary' : to === 'rejected' ? 'danger' : 'secondary', 'sm')}
            >
              {saving === to ? 'Saving…' : moveLabel(from, to)}
            </button>
          ))}
          {before && (
            <button type="button" disabled={saving !== null} onClick={() => void undo(before.status)} className={buttonClass('secondary', 'sm')} title={`Back to ${STATUS_NAME[before.status].toLowerCase()}, as it was before the latest decision`}>
              Undo
            </button>
          )}
        </div>
      )}
      {canDecide && rejecting && (
        <RejectForm saving={saving === 'rejected'} onCancel={() => setRejecting(false)} onReject={(falsePositive, reason) => void move('rejected', { falsePositive, reason })}>
          <p className="text-xs text-muted">
            To accept one location on purpose instead, put <code>{PRODUCT.ignoreMarker} &lt;rule&gt; -- &lt;reason&gt;</code> on its line.
          </p>
        </RejectForm>
      )}
      {!canDecide && moves.length > 0 && user && (
        <p className="mt-2 text-xs text-muted">Analysts and admins record decisions on opportunities.</p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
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
function Outcome({ opportunity: o }: { opportunity: Opportunity }) {
  const rows: Array<[string, string]> = [];
  if (o.resolution) rows.push(['Closed by', RESOLUTION_TEXT[o.resolution]]);
  if (o.status === 'rejected' && o.false_positive !== undefined) {
    rows.push(['Rejected as', o.false_positive ? 'A false positive (lowers the rule\'s confidence)' : 'Real, but not worth doing']);
  }
  if (o.decision_reason) rows.push(['Reason', o.decision_reason]);
  if (o.implemented_at) rows.push(['Marked fixed', formatDateTime(o.implemented_at)]);
  if (o.validated_at) rows.push(['Verified', formatDateTime(o.validated_at)]);
  if (o.status === 'validated' && o.validation.check_yourself) rows.push(['Check yourself', o.validation.check_yourself]);
  if (o.actual_impact?.summary) rows.push(['Measured', o.actual_impact.summary]);
  if (rows.length === 0) return null;
  return (
    <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 border-t border-line pt-3 text-sm" data-testid="outcome">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 break-words text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Who wrote what a model wrote, and what that changes: nothing. */
function WrittenByModel({ explanation: e }: { explanation: OpportunityExplanation }) {
  return (
    <p className="text-xs text-muted" data-testid="explanation-label">
      <Bot className="mr-1.5 inline h-4 w-4 align-text-bottom" aria-hidden="true" />
      Written by a language model ({e.model}) on {formatDateTime(e.generated_at)}. It reads the rule&apos;s findings and numbers in
      this project&apos;s context and changes none of them.
    </p>
  );
}

/** How to fix it: what the rule recommends, the model's plan for this project when it wrote one, what no analysis will see of it, and the way to hand it to a coding agent. */
function HowToFix({ opportunity: o }: { opportunity: Opportunity & Partial<OpportunityWithCases> }) {
  const plan = o.explanation?.steps ?? [];
  return (
    <>
      <p className="max-w-[var(--rc-reading-max)] text-sm text-ink"><Inline text={o.recommendation} /></p>
      {plan.length > 0 && (
        <div className="mt-3 max-w-[var(--rc-reading-max)]" data-testid="explanation-plan">
          <p className="text-sm text-muted">In this project, by the language model&apos;s reading of it:</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-ink">
            {plan.map((s) => <li key={s}><Inline text={s} /></li>)}
          </ol>
        </div>
      )}
      {o.validation.check_yourself && (
        <p className="mt-3 max-w-[var(--rc-reading-max)] text-sm text-ink" data-testid="check-yourself">
          <span className="font-medium">Check yourself: </span><Inline text={o.validation.check_yourself} />
        </p>
      )}
      {o.example && (
        <More className="mt-3 text-sm" summary="See it done, in a small example">
          <p className="max-w-[var(--rc-reading-max)] pb-1 text-muted">Not this project&apos;s code: what the rule finds (−) and what it advises (+), as the rule itself reads them.</p>
          <Example example={o.example} />
        </More>
      )}
      {o.fix && <FixWith {...o.fix} />}
    </>
  );
}

/** The model's reading of this opportunity: what is wrong here, each finding it checked, its priority and effort here. Open: somebody asked for it. */
function ExplanationRow({ explanation: e, locations, apart }: { explanation: OpportunityExplanation; locations: number; /** The readings of places this page shows no code of. */ apart: readonly FindingReading[] }) {
  return (
    <Opens open summary={<RowSummary name="The model's reading">{plural(e.findings.length, 'finding')} checked</RowSummary>} data-testid="explanation">
      <WrittenByModel explanation={e} />
      <p className="text-sm text-ink"><Inline text={e.summary} /></p>
      {e.findings.length > 0 && (
        <div>
          <p className="text-sm text-muted">
            It checked {e.findings.length} of {plural(locations, 'location')}, those whose code it read{apart.length === 0 ? ': what it says of each stands beside its code, above.' : apart.length < e.findings.length ? '. What it says of the others stands beside their code, above:' : ':'}
          </p>
          {apart.length > 0 && (
            <ul className="mt-1 space-y-1.5" data-testid="explanation-findings">
              {apart.map((f) => (
                <li key={f.location}>
                  <code className="text-sm text-ink wrap-anywhere"><PlaceText name={f.location} /></code>
                  <Reading reading={f} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <p className="text-sm text-ink" data-testid="explanation-priority">
        <span className="font-medium">Priority here: </span>
        {e.priority}
      </p>
      <p className="text-sm text-ink" data-testid="explanation-effort">
        <span className="font-medium">Effort here: </span>
        {e.effort}
      </p>
      {e.caveats.length > 0 && (
        <div>
          <p className="text-sm font-medium text-ink">Caveats</p>
          <Listed items={e.caveats} />
        </div>
      )}
    </Opens>
  );
}

/** Where it ranks and what its priority is made of: the rule engine's formula with this opportunity's numbers. */
function PriorityRow({ ranking: r }: { ranking: Ranking }) {
  return (
    <Opens
      id="priority"
      summary={<RowSummary name="Priority"><span className="tabular-nums" data-testid="priority-rank">{r.rank !== null ? `Rank ${r.rank} of ${r.of} open` : 'Not ranked (decided)'}</span></RowSummary>}
    >
      {r.rank !== null
        ? <p className="text-sm tabular-nums text-ink" data-testid="priority-formula">{r.formula}</p>
        : <p className="text-sm text-muted">Decided opportunities need no more work, so they rank below every open one.</p>}
      <p className="text-sm text-muted">
        Open opportunities are ranked by this value, the risk a fix removes per hour of work: the severity weights of its locations (critical 40, high 10, medium 3, low 1, info 0) times the rule&apos;s confidence, divided by the hours of effort.
      </p>
    </Opens>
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
    <Opens summary={<RowSummary name="The model's reading">None yet</RowSummary>}>
      <p className="text-sm text-muted" data-testid="explanation-missing">
        {reason.text}
        {reason.settings && isAdmin ? <> <Link href="/settings" className="text-link">Settings</Link></> : null}
      </p>
    </Opens>
  );
}

/**
 * What is wrong, and where: case by case with the code of each. Without
 * cases (the latest analysis found nothing of it, or they are being read) as
 * it was stated, with the places it was found at and the commits it counted.
 */
function WhatIsWrong({ opportunity: o, under, onChanged }: { opportunity: Opportunity & Partial<OpportunityWithCases>; under: 1 | 2; onChanged?: (o: OpportunityWithCases) => void }) {
  const [all, setAll] = useState(false);
  const href = useProjectHref();
  const cases = o.cases ?? [];
  const count = o.case_count ?? cases.length;
  const { fixes } = o;
  // Its findings as the Findings page lists them: every one, a page at a time, to be asked where
  const findings = <Link href={href(`/findings?rule=${encodeURIComponent(ruleOf(o))}`)} className="text-sm text-link" data-testid="its-findings">Its findings, listed</Link>;
  if (cases.length > 0) {
    return (
      <Part
        under={under}
        title={count > 1 ? `What is wrong, and where (${formatCount(count)})` : 'What is wrong, and where'}
        action={<span className="flex flex-wrap items-baseline gap-x-4 gap-y-1">{someClosed(cases) && <button type="button" aria-pressed={all} onClick={() => setAll((v) => !v)} className="text-sm text-link">{all ? 'Open the first alone' : 'Open every place'}</button>}{findings}</span>}
      >
        <Cases cases={cases} count={count} note={o.code_note ?? null} readings={o.explanation?.findings ?? o.readings ?? []} all={all}
          beneath={fixes && onChanged && ((c, first) => <WrittenFix opportunity={o.id} finding={c.finding_id} fixes={fixes} onAsked={async () => onChanged(await getOpportunity(o.id))} first={first} />)} />
      </Part>
    );
  }
  const counted = o.evidence.filter((ev) => ev.type !== 'code');
  return (
    <Part under={under} title="What is wrong, and where" action={o.locations.length > 0 && findings}>
      <Statements text={o.problem} />
      {o.locations.length > 0 && <FoundAt places={o.locations} />}
      {counted.map((ev) => (
        <div key={ev.id} className="mt-3 text-sm text-muted">
          <p>{ev.description}</p>
          <EvidenceCommits evidence={ev} />
        </div>
      ))}
    </Part>
  );
}

/** What it is, at a glance: how grave, of what kind, where it ranks and what it takes; and why it matters. */
function Head({ opportunity: o, titled }: { opportunity: Opportunity; titled: boolean }) {
  return (
    <header className="space-y-2">
      {!titled && <h2 className="text-lg font-semibold leading-snug text-ink">{o.title}</h2>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
        <SeverityBadge severity={o.severity} />
        <span>{humanize(o.category)}</span>
        <span>{kindLabel(o.type)}</span>
        {o.ranking.rank !== null && <a href="#priority" className="tabular-nums text-link">Rank {o.ranking.rank} of {o.ranking.of}</a>}
        {o.effort.estimated_hours !== undefined && <span className="tabular-nums">{formatHours(o.effort.estimated_hours)} of effort</span>}
        <span className="tabular-nums">{formatPercent(o.confidence)} confidence</span>
      </div>
      <p className="max-w-[var(--rc-reading-max)] text-sm text-ink" data-testid="why-it-matters"><Inline text={o.expected_impact.summary} /></p>
      <AlsoCalled names={o.known_as} />
    </header>
  );
}

/** How the fix is checked, and what has to hold then. */
function ValidationRow({ validation: v }: { validation: Opportunity['validation'] }) {
  return (
    <Opens summary={<RowSummary name="How a fix is verified">{v.verified_by === 'history' ? 'By the git history, as it moves on' : 'By the next analysis'}</RowSummary>}>
      {v.steps.length > 0 ? (
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ink" data-testid="validation-steps">
          {v.steps.map((s, i) => (
            <li key={`${i}-${s.description}`}>
              {s.description} <span className="text-xs text-muted">({humanize(s.type)})</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted">No validation steps were provided.</p>
      )}
      {v.success_criteria.length > 0 && (
        <div>
          <p className="text-sm font-medium text-ink">Success criteria</p>
          <Listed items={v.success_criteria} />
        </div>
      )}
    </Opens>
  );
}

/** Which rule and which opportunity this is, since when, and what it is related to. */
function RecordRow({ opportunity: o }: { opportunity: Opportunity }) {
  const href = useProjectHref();
  return (
    <Opens summary={<RowSummary name="Rule"><code className="wrap-anywhere">{o.reasoning.proposer.replace(/^rule:/, '')}</code></RowSummary>}>
      <p className="text-sm"><Link href={`/rules#${ruleOf(o)}`} className="text-link">The rule: how sure it is and from what, and what it found in every project here</Link></p>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted">ID</dt>
        <dd className="min-w-0"><code className="wrap-anywhere">{o.id}</code></dd>
        <dt className="text-muted">First found</dt>
        <dd>{formatDateTime(o.created_at) || DASH}</dd>
        <dt className="text-muted">Updated</dt>
        <dd>{formatDateTime(o.updated_at) || DASH}</dd>
        {o.related.length > 0 && (
          <>
            <dt className="text-muted">Related</dt>
            <dd className="flex flex-wrap gap-x-3">
              {o.related.map((id) => <Link key={id} href={href(`/opportunities/${encodeURIComponent(id)}`)} className="text-link">{id.slice(0, 8)}</Link>)}
            </dd>
          </>
        )}
      </dl>
    </Opens>
  );
}

/** What the opportunity rests on, one line each that opens. */
function RestsOn({ opportunity: o }: { opportunity: Opportunity & Partial<OpportunityWithCases> }) {
  const { user } = useAuth();
  const { effort, confidence, other } = splitAssumptions(o.assumptions);
  const beside = new Set((o.cases ?? []).flatMap((c) => c.locations.map((l) => `${l.file}:${l.start_line ?? ''}`)));
  const basis = confidence ?? (o.reasoning.reasoning_trace ? `Detection basis: ${o.reasoning.reasoning_trace}` : undefined);
  return (
    <Rows>
      {o.explanation ? (
        <ExplanationRow explanation={o.explanation} locations={o.locations.length} apart={o.explanation.findings.filter((f) => !beside.has(f.location))} />
      ) : CLOSED_STATUSES.has(o.status) ? null : (
        <MissingExplanation opportunityId={o.id} isAdmin={hasRole(user?.role, 'admin')} />
      )}
      <PriorityRow ranking={o.ranking} />
      <Opens summary={<RowSummary name="Effort"><span className="tabular-nums" data-testid="effort-hours">{o.effort.estimated_hours !== undefined ? formatHours(o.effort.estimated_hours) : 'Not estimated'}, size {o.effort.t_shirt.toUpperCase()}</span></RowSummary>}>
        <p className="text-sm text-muted">{effort ?? 'The server did not state how this estimate was made.'}</p>
        {o.effort.skills_required.length > 0 && <p className="text-sm text-muted">Skills: {o.effort.skills_required.join(', ')}</p>}
      </Opens>
      <Opens summary={<RowSummary name="Confidence"><span className="tabular-nums" data-testid="confidence">{formatPercent(o.confidence)}</span></RowSummary>}>
        <p className="text-sm text-muted">{basis ?? 'The server did not state a basis for this confidence.'}</p>
      </Opens>
      <ImpactRow opportunity={o} />
      <ValidationRow validation={o.validation} />
      {(o.risk.description || o.risk.mitigations.length > 0) && (
        <Opens summary={<RowSummary name="Risk of the change">{humanize(o.risk.level)}</RowSummary>}>
          <p className="text-sm text-ink">{o.risk.description}</p>
          {o.risk.mitigations.length > 0 && <Listed items={o.risk.mitigations} />}
        </Opens>
      )}
      {other.length > 0 && (
        <Opens summary={<RowSummary name="Assumptions">{other.length}</RowSummary>}>
          <Listed items={other} />
        </Opens>
      )}
      <RecordRow opportunity={o} />
    </Rows>
  );
}

export default function OpportunityDetail({
  opportunity: o,
  onChanged,
  titled = false,
}: {
  /** With its cases, once they are read: a list gives an opportunity without them. */
  opportunity: Opportunity & Partial<OpportunityWithCases>;
  onChanged?: (o: OpportunityWithCases) => void;
  /** Whether its title is already the page's. */
  titled?: boolean;
}) {
  const under = titled ? 1 : 2;
  // One a server of an earlier version answers has none
  const steps = o.steps ?? [];
  // Read in this order everywhere; where there is room the decision stands beside what it is about, and stays in sight
  return (
    <article className="@container space-y-6" aria-label={o.title}>
      <Head opportunity={o} titled={titled} />
      <div className="grid gap-x-8 gap-y-6 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6 @4xl:col-start-1">
          {steps.length > 0 && <Part under={under} title="Start here"><Steps steps={steps} count={o.case_count ?? 0} /></Part>}
          <WhatIsWrong opportunity={o} under={under} onChanged={onChanged} />
          <Part under={under} title="How to fix it"><HowToFix opportunity={o} /></Part>
        </div>
        <div className="min-w-0 @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1">
          <div className="@4xl:sticky @4xl:top-[var(--stick,5rem)]"><DecisionBar key={`${o.id}-${o.status}`} opportunity={o} onChanged={onChanged} /></div>
        </div>
        <div className="min-w-0 @4xl:col-start-1">
          <Part under={under} title="What it rests on"><RestsOn opportunity={o} /></Part>
        </div>
      </div>
    </article>
  );
}
