'use client';

/**
 * A project's Overview: its latest successful analysis at a glance, a newer
 * failed run and why, whether it passes its gate, and Analyze. Every number comes
 * from the API; a project never analyzed says how to start.
 */

import Link from 'next/link';
import { Bot, ChevronRight, Rocket } from 'lucide-react';
import { Page, Section, Stat } from '@/components/page';
import { Inline } from '@/components/inline';
import { AnalysisStatusBar, AnalyzeButton, useAnalysisStatus } from '@/components/analysis-control';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { useCurrentProject, useProjectHref, useProjects } from '@/lib/projects-context';
import { DataView, EmptyState, ErrorState } from '@/components/data-state';
import ScoreGauge from '@/components/score-gauge';
import { CoverageNotice, DimensionScore } from '@/components/coverage-notice';
import HealthChart from '@/components/health-chart';
import OpportunitiesList from '@/components/opportunities-list';
import { SeverityBadge } from '@/components/category-badge';
import { FailedRunBanner, latestRuns } from '@/components/failed-run';
import { useLiveApi } from '@/hooks/useApi';
import {
  getAnalysisBrief,
  getAnalysisHistory,
  getFindingsSummary,
  getHealthScore,
  getHealthScoreHistory,
  getOpportunities,
  getGate,
  getOutcomes,
  getPerformanceMetrics,
  type BriefItem,
  type ExplanationOutcome,
  type Gate,
  type GateHit,
  type OutcomeKind,
} from '@/lib/api';
import { formatDateTime, formatDuration, humanize, plural } from '@/lib/format';

const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;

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
    <p className={`text-sm ${failing ? 'text-state-warning' : 'text-text-secondary'}`} role={failing ? 'status' : undefined}>
      {notRun ? (
        <>Explanations were not written: {outcome.error}.</>
      ) : (
        <>
          Explanations: {covered} of {plural(outcome.considered, 'open opportunity', 'open opportunities')} explained
          {parts.length > 0 ? ` (${parts.join(', ')})` : ''}.
          {outcome.usage ? ` The model read ${plural(outcome.usage.input_tokens, 'token')} and wrote ${outcome.usage.output_tokens.toLocaleString('en')}.` : null}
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
      <p className="text-sm text-state-warning" role="status">The brief of this analysis was not written: {outcome.brief.error}.</p>
    ) : null;
  }
  const item = (i: BriefItem) => (
    <>
      <Link href={href(`/opportunities/${encodeURIComponent(i.opportunity_id)}`)} className="font-medium text-accent-purple hover:underline">
        {i.title}
      </Link>
      <span className="ml-2 text-xs text-text-secondary">
        {i.rank !== null ? `#${i.rank} in the ranking` : `decided since: ${humanize(i.status)}`}
      </span>
      <span className="block text-text-secondary"><Inline text={i.why} /></span>
    </>
  );
  return (
    <details className="glass-card group border border-accent-purple/30 bg-accent-purple/10 p-5">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-text-primary">
        <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" aria-hidden="true" />
        <Bot className="h-4 w-4" aria-hidden="true" />
        The model&apos;s reading of this analysis
      </summary>
      <p className="mt-2 text-xs text-text-secondary" data-testid="brief-label">
        Written by a language model ({b.model}) on {formatDateTime(b.generated_at)} from this analysis: the rule engine&apos;s numbers and the
        explanations read together. It changes no number or rank; where its order differs from the ranking, it says why.
      </p>
      <p className="mt-3 text-sm text-text-primary"><Inline text={b.summary} /></p>
      <h3 className="mt-4 text-sm font-semibold text-text-primary">Where it would start</h3>
      <ol className="mt-1 list-decimal space-y-2 pl-5 text-sm" data-testid="brief-start">
        {b.start_with.map((i) => (
          <li key={i.opportunity_id}>{item(i)}</li>
        ))}
      </ol>
      {b.likely_noise.length > 0 && (
        <>
          <h3 className="mt-4 text-sm font-semibold text-text-primary">Probably noise here</h3>
          <ul className="mt-1 list-disc space-y-2 pl-5 text-sm" data-testid="brief-noise">
            {b.likely_noise.map((i) => (
              <li key={i.opportunity_id}>{item(i)}</li>
            ))}
          </ul>
        </>
      )}
      <h3 className="mt-4 text-sm font-semibold text-text-primary">Health score</h3>
      <p className="mt-1 text-sm text-text-primary"><Inline text={b.health} /></p>
    </details>
  );
}

/** What each outcome means, keeping rule-level evidence distinct from functional correctness. */
const OUTCOME_SAID: Array<{ kind: OutcomeKind; label: string; tone: string }> = [
  { kind: 'regressed', label: 'Rule reported the issue again after validation', tone: 'text-state-danger' },
  { kind: 'validated', label: 'Tracked issue no longer reported by rule', tone: 'text-state-success' },
  { kind: 'progress', label: 'Rule reports fewer occurrences', tone: 'text-state-info' },
  { kind: 'resolved_untracked', label: 'No longer detected without a tracked decision', tone: 'text-text-secondary' },
  { kind: 'suppressed', label: 'Suppressed in the repository (not validated)', tone: 'text-text-secondary' },
];

/**
 * Did what was done since the analysis before work: each opportunity the
 * latest analysis records as a rule-level validation, regression, progress, or
 * disappearance without a tracked decision, linked to where it is decided.
 */
function SinceLastAnalysis({ lastRun, first }: { lastRun: Run; first: boolean }) {
  const href = useProjectHref();
  const outcomes = useLiveApi(() => getOutcomes(100), [lastRun.startedAt]);
  const opportunities = useLiveApi(() => getOpportunities({ limit: 200 }), [lastRun.startedAt]);
  const titles = new Map((opportunities.data?.data ?? []).map((o) => [o.id, o.title]));
  const since = (outcomes.data ?? []).filter((o) => o.at >= lastRun.startedAt && o.kind !== 'new');
  const untracked = since.some((o) => o.kind === 'resolved_untracked');
  return (
    <Section title="Since the analysis before" description="What the same rules reported after the previous analysis, in light of the decisions recorded in between.">
      {first ? (
        <p className="text-sm text-text-secondary">This is the project&apos;s first analysis: a later run can show which tracked issues the same rules no longer report.</p>
      ) : outcomes.error ? (
        <ErrorState error={outcomes.error} onRetry={outcomes.reload} title="Could not load what changed" />
      ) : outcomes.data === undefined ? (
        <p className="text-sm text-text-secondary">Loading…</p>
      ) : since.length === 0 ? (
        <p className="text-sm text-text-secondary">No tracked issue stopped being reported or came back since the previous analysis.</p>
      ) : (
        <ul className="space-y-2" aria-label="What changed since the analysis before">
          {OUTCOME_SAID.flatMap(({ kind, label, tone }) =>
            since.filter((o) => o.kind === kind).map((o, i) => (
              <li key={`${o.opportunityId}-${kind}-${i}`} className="text-sm">
                <span className={`font-medium ${tone}`}>{label}</span>
                <span className="text-text-secondary"> · </span>
                <Link href={href(`/opportunities/${encodeURIComponent(o.opportunityId)}`)} className="text-accent-purple hover:underline">
                  {titles.get(o.opportunityId) ?? o.ruleId}
                </Link>
                <span className="block text-xs text-text-secondary">{o.counts}</span>
              </li>
            )),
          )}
        </ul>
      )}
      {untracked && (
        <p className="mt-3 text-xs text-text-secondary">
          To record a rule-level validation, accept the opportunity before changing it. A later analysis can then compare the same rule; this still does not establish functional correctness.
        </p>
      )}
    </Section>
  );
}

/** A link to a commit on the host that serves the repository, when it is one whose addresses are known. */
function commitHref(repository: string, sha: string): string | undefined {
  const m = /^https:\/\/(github\.com|gitlab\.com)\/([^/]+\/[^/]+?)(\.git)?\/?$/.exec(repository);
  return m ? `https://${m[1]}/${m[2]}/${m[1] === 'gitlab.com' ? '-/' : ''}commit/${sha}` : undefined;
}

type Run = { startedAt: string; durationMs: number; findingCount: number; opportunityCount: number; commit?: string; explanations?: ExplanationOutcome };

function AnalysisOverview({ lastRun, first }: { lastRun: Run; first: boolean }) {
  const project = useCurrentProject();
  const health = useLiveApi(() => getHealthScore(), []);
  const summary = useLiveApi(() => getFindingsSummary(), []);
  const opportunities = useLiveApi(() => getOpportunities({ status: 'open', limit: 5 }), []);
  const history = useLiveApi(() => getHealthScoreHistory(), []);
  const metrics = useLiveApi(() => getPerformanceMetrics(), []);
  const href = useProjectHref();
  const gate = useLiveApi(() => getGate(), []);
  const g = gate.data;
  const blocking = new Set((g?.failing ?? []).map((h) => h.id));
  const commitLink = lastRun.commit ? commitHref(project.repository, lastRun.commit) : undefined;

  return (
    <>
      {/* Which code this speaks for, what it found, and whether the project passes: before anything else */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-text-secondary" data-testid="analysis-strip">
        <span>
          Analyzed {formatDateTime(lastRun.startedAt)}
          {lastRun.commit && (
            <>
              {' '}at{' '}
              {commitLink ? (
                <a href={commitLink} target="_blank" rel="noopener noreferrer" className="font-mono text-accent-purple hover:underline">{lastRun.commit.slice(0, 7)}</a>
              ) : (
                <code>{lastRun.commit.slice(0, 7)}</code>
              )}
            </>
          )}
        </span>
        <span>· {plural(lastRun.findingCount, 'finding')} · {plural(lastRun.opportunityCount, 'open opportunity', 'open opportunities')}</span>
        {g && (
          <a
            href="#gate"
            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${g.verdict === 'pass' ? 'border-emerald-400/40 bg-emerald-500/10 text-state-success' : 'border-red-400/40 bg-red-500/10 text-state-danger'}`}
          >
            {g.verdict === 'pass' ? 'Gate passes' : `Gate fails on ${plural(g.failing.length, 'opportunity', 'opportunities')}`}
          </a>
        )}
      </div>
      <CoverageNotice coverage={health.data?.coverage} />

      <div className="grid gap-6 xl:grid-cols-5">
        <div className="xl:col-span-3">
          <DataView state={opportunities} loadingLabel="Loading opportunities…">
            {(page) => <OpportunitiesList opportunities={page.data} title="Do next" blocking={blocking} />}
          </DataView>
        </div>
        <div className="xl:col-span-2">
          <SinceLastAnalysis lastRun={lastRun} first={first} />
        </div>
      </div>

      {g && <GateSection g={g} />}

      <div className="grid gap-4 lg:grid-cols-3">
        <DataView state={health} loadingLabel="Loading health score…">
          {(h) => (
            <Section title="Health score" description="From the latest analysis, 0–100">
              <div className="flex items-center gap-6">
                <ScoreGauge value={h.overall_health} size={110} label="Health" />
                <dl className="flex-1 space-y-1.5 text-sm">
                  {Object.entries(h.dimensions).map(([dim, score]) => (
                    <div key={dim} className="flex justify-between gap-2">
                      <dt className="text-text-secondary">{humanize(dim)}</dt>
                      <dd><DimensionScore dimension={dim} score={score} /></dd>
                    </div>
                  ))}
                </dl>
              </div>
            </Section>
          )}
        </DataView>
        <div className="space-y-4 lg:col-span-2">
          <DataView state={summary} loadingLabel="Loading findings…">
            {(s) => (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                <Stat label="Findings" value={s.total} href={s.total > 0 ? href("/findings") : undefined} />
                {SEVERITIES.map((sev) => (
                  <Stat
                    key={sev}
                    label={humanize(sev)}
                    value={s.by_severity[sev] ?? 0}
                    href={(s.by_severity[sev] ?? 0) > 0 ? href(`/findings?severity=${sev}`) : undefined}
                  />
                ))}
              </div>
            )}
          </DataView>
          <DataView state={history} loadingLabel="Loading history…">
            {(points) => <HealthChart data={points} />}
          </DataView>
        </div>
      </div>

      <BriefSection outcome={lastRun.explanations} />

      {/* How the analysis itself went: for whoever looks after it, not for deciding what to do */}
      <details className="glass-card group p-5">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-text-primary">
          <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" aria-hidden="true" />
          About this analysis
        </summary>
        <div className="mt-3 space-y-3">
          <p className="text-sm text-text-secondary">Took {formatDuration(lastRun.durationMs)}.</p>
          <ExplanationsLine outcome={lastRun.explanations} />
          <DataView state={metrics} loadingLabel="Loading analysis metrics…">
            {(list) =>
              list.length === 0 ? null : (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  {list.map((m) => (
                    <Stat key={m.label} label={m.label} value={`${m.value} ${m.unit}`} />
                  ))}
                </div>
              )
            }
          </DataView>
        </div>
      </details>
    </>
  );
}

/** How many of the gate's warnings the Overview lists before it counts the rest. */
const WARNINGS_SHOWN = 5;

/** One opportunity the gate fails on or warns about, linked to where it is decided. */
function GateHitItem({ hit, href }: { hit: GateHit; href: (path: string) => string }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
      <SeverityBadge severity={hit.severity} />
      <Link href={href(`/opportunities/${encodeURIComponent(hit.id)}`)} className="font-medium text-accent-purple hover:underline">
        {hit.title}
      </Link>
      {hit.stated_by !== 'project' && (
        <span className="text-xs text-text-secondary">
          judged at &quot;{hit.threshold}&quot;, the threshold of {hit.stated_by === 'rule' ? hit.rule ?? 'its rule' : humanize(hit.category).toLowerCase()}
        </span>
      )}
    </li>
  );
}

/**
 * Whether the project passes its gate as it stands: the same answer the CLI
 * exits with and the API and MCP give. It reads the open opportunities, so a
 * decision recorded here changes it at once.
 */
function GateSection({ g }: { g: Gate }) {
  const href = useProjectHref();
  const passes = g.verdict === 'pass';
  return (
    <Section id="gate" title="Gate" description={g.rules_summary}>
      <p className="flex flex-wrap items-center gap-2 text-sm text-text-primary" role="status" data-testid="gate-verdict">
        <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${passes ? 'border-emerald-400/40 bg-emerald-500/10 text-state-success' : 'border-red-400/40 bg-red-500/10 text-state-danger'}`}>
          {passes ? 'Passes' : 'Fails'}
        </span>
        {g.summary}
      </p>
      {g.failing.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label="Opportunities that fail the gate">
          {g.failing.map((hit) => <GateHitItem key={hit.id} hit={hit} href={href} />)}
        </ul>
      )}
      {g.warnings.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-text-secondary">{plural(g.warnings.length, 'more opportunity', 'more opportunities')} warn without failing the gate</summary>
          <ul className="mt-2 space-y-2" aria-label="Opportunities the gate warns about">
            {g.warnings.slice(0, WARNINGS_SHOWN).map((hit) => <GateHitItem key={hit.id} hit={hit} href={href} />)}
          </ul>
          {g.warnings.length > WARNINGS_SHOWN && (
            <p className="mt-2 text-xs text-text-secondary">
              and {g.warnings.length - WARNINGS_SHOWN} more, among the <Link href={href('/opportunities')} className="text-accent-purple hover:underline">open opportunities</Link>.
            </p>
          )}
        </details>
      )}
      {g.notes.map((note) => <p key={note} className="mt-3 text-sm text-state-warning">{note}</p>)}
      <p className="mt-3 text-xs text-text-secondary">
        {g.failing.length > 0 ? 'Rule-level validation (the original rule no longer reports the tracked issue) or a recorded decision clears it; this is not proof of functional correctness. ' : ''}
        {g.in_force.source === 'repository'
          ? <>The rules are the project&apos;s own, read from <code>{g.in_force.file}</code> at its latest analysis.</>
          : <>These are the default rules: the project states its own under <code>gate</code> in <code>.recurrsive/config.json</code>, in its repository.</>}
        {' '}<code>recurrsive analyze --gate</code> exits with the same verdict.
      </p>
    </Section>
  );
}

export default function OverviewPage() {
  const project = useCurrentProject();
  const { user } = useAuth();
  const canAnalyze = hasRole(user?.role, 'analyst');
  const status = useAnalysisStatus();
  const { reload: reloadProjects } = useProjects();
  // Reload when a run completes, so a new analysis appears without a page reload
  const runs = useLiveApi(() => getAnalysisHistory(), [status.data?.completedAt]);

  return (
    <Page
      title="Overview"
      subtitle={`${project.repository}${project.branch ? ` · branch ${project.branch}` : ''}`}
      actions={
        canAnalyze ? (
          <AnalyzeButton
            repository={project.repository}
            branch={project.branch ?? null}
            disabled={status.running}
            onStarted={() => {
              status.reload();
              reloadProjects();
            }}
            size="sm"
          />
        ) : undefined
      }
    >
      <AnalysisStatusBar status={status.data} />
      <DataView
        state={runs}
        loadingLabel="Loading analysis history…"
        isEmpty={(r) => r.length === 0}
        empty={
          <EmptyState
            icon={<Rocket className="h-6 w-6" aria-hidden="true" />}
            title="Not analyzed yet"
            description={canAnalyze ? 'Analyze it (above) to see its findings, opportunities and health here.' : 'An analyst or admin runs its first analysis; this page then shows what it found.'}
          />
        }
      >
        {(r) => {
          const { lastSuccess, failedSince } = latestRuns(r);
          return (
            <>
              {failedSince[0] && <FailedRunBanner failed={failedSince[0]} lastSuccess={lastSuccess} />}
              {lastSuccess ? (
                <>
                  <AnalysisOverview lastRun={lastSuccess} first={r.filter((x) => x.status === 'success').length < 2} />
                </>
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
