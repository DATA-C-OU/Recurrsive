'use client';

/**
 * A project's Overview: its latest successful analysis at a glance, a newer
 * failed run and why, its policy pass rate, and Analyze. Every number comes
 * from the API; a project never analysed says how to start.
 */

import Link from 'next/link';
import { Bot, Rocket } from 'lucide-react';
import { Page, Section, Stat } from '@/components/page';
import { Inline } from '@/components/inline';
import { AnalysisStatusBar, AnalyzeButton, useAnalysisStatus } from '@/components/analysis-control';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { useCurrentProject, useProjectHref, useProjects } from '@/lib/projects-context';
import { DataView, EmptyState } from '@/components/data-state';
import ScoreGauge from '@/components/score-gauge';
import { CoverageNotice, dimensionScoreText } from '@/components/coverage-notice';
import HealthChart from '@/components/health-chart';
import OpportunitiesList from '@/components/opportunities-list';
import { FailedRunBanner, latestRuns } from '@/components/failed-run';
import { useLiveApi } from '@/hooks/useApi';
import {
  getAnalysisBrief,
  getAnalysisHistory,
  getFindingsSummary,
  getHealthScore,
  getHealthScoreHistory,
  getOpportunities,
  getComplianceReport,
  getPerformanceMetrics,
  type BriefItem,
  type ExplanationOutcome,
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
    <p className={`text-sm ${failing ? 'text-amber-200' : 'text-text-secondary'}`} role={failing ? 'status' : undefined}>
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
      <p className="text-sm text-amber-200" role="status">The brief of this analysis was not written: {outcome.brief.error}.</p>
    ) : null;
  }
  const item = (i: BriefItem) => (
    <>
      <Link href={href(`/opportunities/${encodeURIComponent(i.opportunity_id)}`)} className="font-medium text-blue-300 hover:underline">
        {i.title}
      </Link>
      <span className="ml-2 text-xs text-text-secondary">
        {i.rank !== null ? `rank ${i.rank}` : `decided since: ${humanize(i.status)}`}
      </span>
      <span className="block text-text-secondary"><Inline text={i.why} /></span>
    </>
  );
  return (
    <Section
      title="Brief"
      className="border border-purple-500/30 bg-purple-500/[0.06]"
      description={
        <span className="inline-flex flex-wrap items-center gap-1" data-testid="brief-label">
          <Bot className="h-4 w-4" aria-hidden="true" />
          Written by a language model ({b.model}) on {formatDateTime(b.generated_at)} from this analysis: the rule engine&apos;s numbers and the
          explanations read together. It changes no number or rank.
        </span>
      }
    >
      <p className="text-sm text-text-primary"><Inline text={b.summary} /></p>
      <h3 className="mt-4 text-sm font-semibold text-text-primary">Start with</h3>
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
    </Section>
  );
}

function AnalysisOverview({ lastRun }: { lastRun: { startedAt: string; durationMs: number; findingCount: number; opportunityCount: number; explanations?: ExplanationOutcome } }) {
  const health = useLiveApi(() => getHealthScore(), []);
  const summary = useLiveApi(() => getFindingsSummary(), []);
  const opportunities = useLiveApi(() => getOpportunities({ status: 'open', limit: 5 }), []);
  const history = useLiveApi(() => getHealthScoreHistory(), []);
  const metrics = useLiveApi(() => getPerformanceMetrics(), []);

  return (
    <>
      <p className="text-sm text-text-secondary">
        Latest analysis {formatDateTime(lastRun.startedAt)} · took {formatDuration(lastRun.durationMs)} ·{' '}
        {plural(lastRun.findingCount, 'finding')} · {plural(lastRun.opportunityCount, 'open opportunity', 'open opportunities')}
      </p>
      <CoverageNotice coverage={health.data?.coverage} />
      <ExplanationsLine outcome={lastRun.explanations} />
      <BriefSection outcome={lastRun.explanations} />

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
                      <dd className={score === null ? "text-text-secondary" : "font-medium tabular-nums text-text-primary"}>{dimensionScoreText(score)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </Section>
          )}
        </DataView>

        <div className="lg:col-span-2">
          <DataView state={summary} loadingLabel="Loading findings…">
            {(s) => (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                <Stat label="Findings" value={s.total} />
                {SEVERITIES.map((sev) => (
                  <Stat key={sev} label={humanize(sev)} value={s.by_severity[sev] ?? 0} />
                ))}
              </div>
            )}
          </DataView>
          <div className="mt-4">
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
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        <div className="xl:col-span-3">
          <DataView state={history} loadingLabel="Loading history…">
            {(points) => <HealthChart data={points} />}
          </DataView>
        </div>
        <div className="xl:col-span-2">
          <DataView state={opportunities} loadingLabel="Loading opportunities…">
            {(page) => <OpportunitiesList opportunities={page.data} />}
          </DataView>
        </div>
      </div>
    </>
  );
}

/** How the project's opportunities fare against the workspace's policy sets. */
function PoliciesLine() {
  const compliance = useLiveApi(() => getComplianceReport(), []);
  if (!compliance.data || compliance.data.total_opportunities === 0) return null;
  const c = compliance.data;
  return (
    <Section title="Policies" description="The built-in policy sets, applied to this project's open opportunities. A report: nothing is prevented by it">
      <p className="text-sm text-text-primary">
        {c.compliant} of {c.total_opportunities} open opportunities pass every policy ({c.compliance_rate}%)
        {c.blocked > 0 ? ` · ${c.blocked} blocked` : ''}
        {c.needs_approval > 0 ? ` · ${c.needs_approval} would need approval` : ''} ·{' '}
        <Link href="/policies" className="text-blue-300 hover:underline">
          {c.policy_sets_active} active policy {c.policy_sets_active === 1 ? 'set' : 'sets'}
        </Link>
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
            title="Not analysed yet"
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
                  <AnalysisOverview lastRun={lastSuccess} />
                  <PoliciesLine />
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
