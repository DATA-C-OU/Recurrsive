/**
 * @module Opportunity detail
 *
 * Shows an opportunity exactly as the engine stated it:
 * - impact as a quantified range with its formula and assumptions, or
 *   "Impact not quantified" with the data that would be needed;
 * - effort in hours with the effort assumption;
 * - confidence with its basis;
 * - the validation plan;
 * - the LLM explanation, labelled with its model, when present.
 * Nothing here is derived or estimated by the dashboard.
 */

'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Bot, CheckCircle2, CircleSlash, FileCode2 } from 'lucide-react';
import clsx from 'clsx';
import {
  OPPORTUNITY_STATUSES,
  updateOpportunityStatus,
  type Opportunity,
  type OpportunityStatus,
  type ImpactQuantification,
} from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { DASH, formatDateTime, formatHours, formatPercent, humanize } from '@/lib/format';
import { SeverityBadge } from './category-badge';
import { buttonClass, inputClass } from './page';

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
    <section className={clsx('rounded-xl border border-white/10 bg-white/[0.03] p-4', className)}>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-secondary">{title}</h3>
      {children}
    </section>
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

function StatusControl({ opportunity, onChanged }: { opportunity: Opportunity; onChanged: (o: Opportunity) => void }) {
  const [status, setStatus] = useState<OpportunityStatus>(opportunity.status);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      onChanged(await updateOpportunityStatus(opportunity.id, status, reason.trim() || undefined));
      setReason('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Status</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as OpportunityStatus)}
            className={clsx(inputClass, 'w-44')}
          >
            {OPPORTUNITY_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-[200px] flex-1 text-xs text-text-secondary">
          <span className="mb-1 block">Reason (optional)</span>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={2000}
            placeholder="e.g. false positive: generated code"
            className={inputClass}
          />
        </label>
        <button type="submit" disabled={saving || (status === opportunity.status && !reason.trim())} className={buttonClass('primary')}>
          {saving ? 'Saving…' : 'Update status'}
        </button>
      </div>
      <p className="text-xs text-text-secondary">
        Decisions carry over to the next analysis; rejections and confirmations recalibrate this rule&apos;s confidence for the project.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-200">
          {error}
        </p>
      )}
    </form>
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
  const o = opportunity;
  const { effort, confidence, other } = splitAssumptions(o.assumptions);
  const confidenceBasis = confidence ?? (o.reasoning.reasoning_trace ? `Detection basis: ${o.reasoning.reasoning_trace}` : undefined);
  const canDecide = hasRole(user?.role, 'analyst') && onChanged;

  return (
    <article className="space-y-4" aria-label={o.title}>
      {showTitle && (
        <header>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
            <SeverityBadge severity={o.severity} />
            <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-text-secondary">{humanize(o.category)}</span>
            <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-text-secondary">{humanize(o.type)}</span>
            <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-blue-100">
              Status: {humanize(o.status)}
            </span>
          </div>
          <h2 className="text-xl font-bold leading-snug text-text-primary">{o.title}</h2>
          <p className="mt-1 text-xs text-text-secondary">
            Rule {o.reasoning.proposer.replace(/^rule:/, '')} · updated {formatDateTime(o.updated_at)}
          </p>
        </header>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Block title="Problem">
          <p className="text-sm text-text-primary">{o.problem}</p>
        </Block>
        <Block title="Recommendation">
          <p className="text-sm text-text-primary">{o.recommendation}</p>
        </Block>
      </div>

      <ImpactBlock opportunity={o} />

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
                  <code className="break-all text-text-primary">{ev.description}</code>
                  <span className="ml-2 text-xs text-text-secondary">
                    {ev.source} · detection confidence {formatPercent(ev.confidence)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Block>

      {o.explanation ? (
        <Block title="Explanation" className="border-purple-500/30 bg-purple-500/[0.06]">
          <p className="mb-2 flex flex-wrap items-center gap-2 text-xs text-purple-100" data-testid="explanation-label">
            <Bot className="h-4 w-4" aria-hidden="true" />
            Written by a language model ({o.explanation.model}) on {formatDateTime(o.explanation.generated_at)}. It explains
            the rule finding; the figures above come from the rule engine, not the model.
          </p>
          <p className="text-sm text-text-primary">{o.explanation.summary}</p>
          {o.explanation.steps.length > 0 && (
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-text-primary">
              {o.explanation.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          )}
          {o.explanation.caveats.length > 0 && (
            <div className="mt-2">
              <p className="text-sm font-medium text-text-primary">Caveats</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-text-secondary">
                {o.explanation.caveats.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          )}
        </Block>
      ) : null}

      {canDecide && (
        <Block title="Decision">
          <StatusControl key={`${o.id}-${o.status}`} opportunity={o} onChanged={onChanged} />
        </Block>
      )}

      <p className="text-xs text-text-secondary">
        ID <code>{o.id}</code>
        {o.related.length > 0 && (
          <>
            {' '}· related:{' '}
            {o.related.map((id, i) => (
              <span key={id}>
                {i > 0 && ', '}
                <Link href={`/opportunities/${encodeURIComponent(id)}`} className="text-blue-300 hover:underline">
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
