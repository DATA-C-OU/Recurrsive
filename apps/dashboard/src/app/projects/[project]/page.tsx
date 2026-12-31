'use client';

/**
 * A project's Overview: what to do now, and why. The one thing to do next
 * with its code, everything that asks for a decision, a fix or an analysis,
 * and what the latest analysis found fixed; above it, which code this speaks
 * for and whether the project passes its gate. The numbers are a page away,
 * under Health and Findings. A project never analyzed says how to start.
 */

import Link from 'next/link';
import { Rocket } from 'lucide-react';
import { Page, Stat } from '@/components/page';
import { PlaceText } from '@/components/code-block';
import { Inline } from '@/components/inline';
import { InboxView } from '@/components/inbox';
import { Opens, Rows } from '@/components/opens';
import { AnalyzeButton, useProjectAnalysis } from '@/components/analysis-control';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { CommitLink } from '@/components/evidence-commits';
import { useCurrentProject, useProjectHref } from '@/lib/projects-context';
import { DataView, EmptyState } from '@/components/data-state';
import { Callout, Tag } from '@/components/callout';
import { CoverageNotice } from '@/components/coverage-notice';
import { FailedRunBanner, latestRuns } from '@/components/failed-run';
import { CurrencyNotice } from '@/components/how-current';
import { useLiveApi } from '@/hooks/useApi';
import {
  getAnalysisBrief,
  getAnalysisHistory,
  getGate,
  getHealthScore,
  getInbox,
  getPerformanceMetrics,
  type BriefItem,
  type ExplanationOutcome,
  type Inbox,
} from '@/lib/api';
import { formatCount, formatDateTime, formatDuration, humanize, plural, repositoryName } from '@/lib/format';
import { PRODUCT } from '@/lib/product';

/** What the explanation step of the latest run did, in one line; a failure says why and where to look. */
function ExplanationsLine({ outcome }: { outcome: ExplanationOutcome | undefined }) {
  if (!outcome?.requested) return null;
  const covered = outcome.explained + outcome.reused;
  const notRun = covered === 0 && outcome.failed === 0 && !!outcome.error;
  const parts = [
    outcome.explained > 0 ? `${outcome.explained} written${outcome.model ? ` by ${outcome.model}` : ''}` : null,
    outcome.reused > 0 ? `${outcome.reused} unchanged since they were written` : null,
    outcome.failed > 0 ? `${outcome.failed} failed` : null,
  ].filter(Boolean);
  const failing = outcome.failed > 0 || notRun;
  return (
    <p className={`text-sm ${failing ? 'text-warning' : 'text-muted'}`} role={failing ? 'status' : undefined}>
      {notRun ? (
        <>Explanations were not written: {outcome.error}.</>
      ) : (
        <>
          Explanations: {covered} of {plural(outcome.considered, 'open opportunity', 'open opportunities')} explained
          {parts.length > 0 ? ` (${parts.join(', ')})` : ''}.
          {outcome.usage ? ` The model read ${plural(outcome.usage.input_tokens, 'token')} and wrote ${formatCount(outcome.usage.output_tokens)}.` : null}
          {outcome.error ? <> First failure: {outcome.error}.</> : null}
        </>
      )}
      <DebateLine debate={outcome.debate} />
      {failing ? <> <Link href="/settings" className="underline underline-offset-2">Settings</Link></> : null}
    </p>
  );
}

/**
 * How the debated verdicts of the latest analysis stand (whichever analysis
 * debated them), how many were debated in it and how many kept from an
 * earlier one; and debates dropped because the code they read changed.
 */
function DebateLine({ debate: d }: { debate: ExplanationOutcome['debate'] }) {
  if (!d) return null;
  const total = d.upheld + d.changed + d.disputed + d.unresolved;
  if (total === 0 && d.stale_dropped === 0) return null;
  const when = [
    d.debated > 0 ? `${d.debated} in this analysis` : null,
    d.reused > 0 ? `${d.reused} kept from an earlier one, the code they read unchanged` : null,
  ].filter(Boolean);
  const standing = [`${d.upheld} upheld`, `${d.changed} changed`, `${d.disputed} disputed`, ...(d.unresolved > 0 ? [`${d.unresolved} unresolved`] : [])].join(', ');
  return (
    <span className="block" data-testid="debate-line">
      Debate:{' '}
      {total > 0 ? `${plural(total, 'verdict')} checked against more of the code: ${standing}${when.length > 0 ? ` (${when.join('; ')})` : ''}` : null}
      {d.stale_dropped > 0 ? `${total > 0 ? '; ' : ''}${plural(d.stale_dropped, 'debate')} dropped because the code ${d.stale_dropped === 1 ? 'it' : 'they'} read changed` : null}.
      {d.error ? ` First failure: ${d.error}.` : null}
    </span>
  );
}

/**
 * The model's brief of the latest analysis: where to start, what looks like
 * noise here and what drives the health index, read from the rule engine's
 * numbers and the explanations. Shown only when the analysis has one; a brief
 * that failed says why.
 */
function BriefSection({ outcome }: { outcome: ExplanationOutcome | undefined }) {
  const brief = useLiveApi(() => getAnalysisBrief(), []);
  const href = useProjectHref();
  if (brief.loading || brief.error) return null;
  const b = brief.data;
  if (!b) {
    return outcome?.brief?.status === 'failed' ? (
      <p className="px-3 py-2 text-sm text-warning" role="status">The brief of this analysis was not written: {outcome.brief.error}.</p>
    ) : null;
  }
  const item = (i: BriefItem) => (
    <>
      <Link href={href(`/opportunities/${encodeURIComponent(i.opportunity_id)}`)} className="font-medium text-link">
        {i.title}
      </Link>
      <span className="ml-2 text-xs text-muted">
        {i.rank !== null ? `#${i.rank} in the ranking` : `decided since: ${humanize(i.status)}`}
      </span>
      <span className="block text-muted"><Inline text={i.why} /></span>
    </>
  );
  return (
    <Opens summary="The model's reading of this analysis">
      <p className="text-xs text-muted" data-testid="brief-label">
        Written by a language model ({b.model}) on {formatDateTime(b.generated_at)} from this analysis: the rule engine&apos;s numbers and the
        explanations read together. It changes no number or rank; where its order differs from the ranking, it says why.
      </p>
      <p className="mt-3 text-sm text-ink"><Inline text={b.summary} /></p>
      <h3 className="mt-4 text-sm font-semibold text-ink">Where it would start</h3>
      <ol className="mt-1 list-decimal space-y-2 pl-5 text-sm" data-testid="brief-start">
        {b.start_with.map((i) => (
          <li key={i.opportunity_id}>{item(i)}</li>
        ))}
      </ol>
      {b.likely_noise.length > 0 && (
        <>
          <h3 className="mt-4 text-sm font-semibold text-ink">Probably noise here</h3>
          <ul className="mt-1 list-disc space-y-2 pl-5 text-sm" data-testid="brief-noise">
            {b.likely_noise.map((i) => (
              <li key={i.opportunity_id}>{item(i)}</li>
            ))}
          </ul>
        </>
      )}
      <h3 className="mt-4 text-sm font-semibold text-ink">Health score</h3>
      <p className="mt-1 text-sm text-ink"><Inline text={b.health} /></p>
    </Opens>
  );
}

type Run = { completedAt: string; durationMs: number; findingCount: number; opportunityCount: number; commit?: string; explanations?: ExplanationOutcome };

/** Which code this speaks for, whether the project passes, and the way to its numbers, in one line. */
function AnalysisStrip({ lastRun, inbox }: { lastRun: Run; inbox: Inbox | undefined }) {
  const href = useProjectHref();
  const health = useLiveApi(() => getHealthScore(), []);
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted" data-testid="analysis-strip">
        {inbox && (
          <span role="status" data-testid="gate-verdict">
            <a href="#gate" title={inbox.gate.summary}>
              <Tag tone={inbox.gate.verdict === 'pass' ? 'success' : 'danger'}>{inbox.gate.verdict === 'pass' ? 'Gate passes' : 'Gate fails'}</Tag>
            </a>
          </span>
        )}
        <span>
          {/* When it completed: the moment Health, History and the header mean by "analyzed" */}
          Analyzed {formatDateTime(lastRun.completedAt)}
          {lastRun.commit && <> at <CommitLink id={lastRun.commit} /></>}
        </span>
        <Link href={href('/findings')} className="text-link">{plural(lastRun.findingCount, 'finding')}</Link>
        {health.data && <Link href={href('/health')} className="text-link">Health {health.data.overall_health}</Link>}
      </div>
      {inbox && inbox.gate.not_judged.length > 0 && (
        <Callout tone="danger" role="alert" title="The gate fails whatever is decided below.">
          {inbox.gate.not_judged.map((reason) => <p key={reason}>{reason}</p>)}
        </Callout>
      )}
      <CoverageNotice coverage={health.data?.coverage} />
    </>
  );
}

function AnalysisOverview({ lastRun, first }: { lastRun: Run; first: boolean }) {
  const inbox = useLiveApi(() => getInbox(), [lastRun.completedAt]);
  const closed = inbox.data?.sections.some((s) => s.key === 'verified' || s.key === 'gone' || s.key === 'came_back');
  return (
    <>
      <AnalysisStrip lastRun={lastRun} inbox={inbox.data} />
      <DataView state={inbox} loadingLabel="Loading what to do next…">{(data) => <InboxView inbox={data} />}</DataView>
      {inbox.data && !closed && (
        <p className="text-sm text-muted" data-testid="since-before">
          {first
            ? 'This is the project\'s first analysis: the one after a fix says whether it worked.'
            : 'Since the analysis before: no fix verified, and none came back.'}
        </p>
      )}
      <Rows>
        <BriefSection outcome={lastRun.explanations} />
        <GateRules />
        <AboutAnalysis lastRun={lastRun} />
      </Rows>
    </>
  );
}

/** By which rules the project is judged, what they say of what was not read, and where they come from. */
function GateRules() {
  const gate = useLiveApi(() => getGate(), []);
  const g = gate.data;
  if (!g) return null;
  const held = g.held?.length ?? 0;
  // The severity what is held is held at, when one threshold judged all of it
  const thresholds = new Set((g.held ?? []).map((h) => h.threshold));
  const heldAt = thresholds.size === 1 ? [...thresholds][0] : null;
  return (
    <Opens id="gate" summary="How the gate judges this project" data-testid="gate-rules">
      <p className="text-sm text-ink">{g.summary} {g.rules_summary}</p>
      {held > 0 && (
        <p className="text-sm text-muted">
          {g.verdict === 'fail' ? `${plural(held, 'more opportunity', 'more opportunities')}${heldAt ? ` at "${heldAt}" or above` : ''} ${held === 1 ? 'was' : 'were'} there when first found. ` : ''}
          What was there does not fail the gate: the project is held to adding no more of it, and each fails once the code adds to it.
        </p>
      )}
      {/* A passing gate's own sentence counts its warnings: said here only where that sentence does not */}
      {g.verdict === 'fail' && g.warnings.length > 0 && (
        <p className="text-sm text-muted">{plural(g.warnings.length, 'opportunity warns', 'opportunities warn')} without failing it.</p>
      )}
      {g.notes.map((note) => <p key={note} className="text-sm text-muted">{note}</p>)}
      <p className="text-sm text-muted">
        {g.failing.length > 0 ? 'A verified fix or a recorded decision clears it. ' : ''}
        {g.in_force.source === 'repository'
          ? <>The rules are the project&apos;s own, read from {g.in_force.file ? <code className="wrap-anywhere"><PlaceText name={g.in_force.file} /></code> : 'its repository'} at its latest analysis.</>
          : <>These are the default rules: the project states its own under <code>gate</code> in <code>{PRODUCT.folder}/config.json</code>, in its repository.</>}
        {' '}<code>{PRODUCT.command} analyze --gate</code> exits with the same verdict.
      </p>
    </Opens>
  );
}

/** How the analysis itself went: for whoever looks after it, not for deciding what to do. */
function AboutAnalysis({ lastRun }: { lastRun: Run }) {
  const metrics = useLiveApi(() => getPerformanceMetrics(), []);
  return (
    <Opens summary="About this analysis">
      <p className="text-sm text-muted">
        Took {formatDuration(lastRun.durationMs)}
        {lastRun.explanations?.duration_ms !== undefined ? `, ${formatDuration(lastRun.explanations.duration_ms)} of it for the model's explanations` : ''}.
      </p>
      <ExplanationsLine outcome={lastRun.explanations} />
      <DataView state={metrics} loadingLabel="Loading analysis metrics…">
        {(list) =>
          list.length === 0 ? null : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {list.map((m) => <Stat key={m.label} label={m.label} value={`${m.value} ${m.unit}`} />)}
            </div>
          )
        }
      </DataView>
    </Opens>
  );
}

export default function OverviewPage() {
  const project = useCurrentProject();
  const { user } = useAuth();
  const canAnalyze = hasRole(user?.role, 'analyst');
  // The project's analysis is read once for all its pages, and said above each of them
  const analysis = useProjectAnalysis();
  const busy = analysis?.busy ?? false;
  // Reload when a run completes, so a new analysis appears without a page reload
  const runs = useLiveApi(() => getAnalysisHistory(), [analysis?.status?.completedAt]);

  return (
    <Page
      title="Overview"
      subtitle={`${repositoryName(project.repository)}${project.branch ? ` · branch ${project.branch}` : ''}`}
      actions={
        // Once it has been analyzed, or tried: before that the page itself offers the first analysis, once
        canAnalyze && (runs.data?.length ?? 0) > 0 ? (
          <AnalyzeButton project={project.id} variant={project.lastAnalysis ? 'secondary' : 'primary'} size="sm" />
        ) : undefined
      }
    >
      <CurrencyNotice />
      <DataView
        state={runs}
        loadingLabel="Loading analysis history…"
        isEmpty={(r) => r.length === 0}
        empty={
          <EmptyState
            icon={<Rocket className="h-6 w-6" aria-hidden="true" />}
            title="Not analyzed yet"
            description={
              busy
                ? 'Its first analysis has been asked for. This page shows what it found once it has run.'
                : `An analysis reads the repository and changes nothing in it. What to do first, the findings behind it and the health index then stand here.${canAnalyze ? '' : ' An analyst or admin runs the first one.'}`
            }
            {...(canAnalyze && !busy ? { action: <AnalyzeButton project={project.id} variant="primary" /> } : {})}
          />
        }
      >
        {(r) => {
          const { lastSuccess, failedSince } = latestRuns(r);
          return (
            <>
              {failedSince[0] && <FailedRunBanner failed={failedSince[0]} lastSuccess={lastSuccess} />}
              {lastSuccess ? (
                <AnalysisOverview lastRun={lastSuccess} first={r.filter((x) => x.status === 'success').length < 2} />
              ) : (
                <EmptyState title="No successful analysis yet" description="Fix what the error above names, then analyze again." />
              )}
            </>
          );
        }}
      </DataView>
    </Page>
  );
}
