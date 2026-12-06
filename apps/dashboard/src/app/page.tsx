'use client';

/**
 * Overview: the latest analysis at a glance. Every number shown comes from
 * the API; when no analysis has run, the page explains how to start one.
 */

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { Play, Rocket } from 'lucide-react';
import { Page, Section, Stat, buttonClass, inputClass } from '@/components/page';
import { AnalysisStatusBar, isGitUrl, useAnalysisStatus } from '@/components/analysis-control';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { useProjects } from '@/lib/projects-context';
import { DataView, EmptyState } from '@/components/data-state';
import ScoreGauge from '@/components/score-gauge';
import HealthChart from '@/components/health-chart';
import OpportunitiesList from '@/components/opportunities-list';
import { FailedRunBanner, latestRuns } from '@/components/failed-run';
import { useApi } from '@/hooks/useApi';
import {
  getAnalysisHistory,
  getFindingsSummary,
  getHealthScore,
  getHealthScoreHistory,
  getOpportunities,
  getPerformanceMetrics,
  getProjects,
  triggerAnalysis,
  type ExplanationOutcome,
} from '@/lib/api';
import { formatDateTime, formatDuration, humanize, plural } from '@/lib/format';

const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;

/** First run: analyse a repository right here, follow its progress, then show the overview. */
function Welcome({ onAnalysed }: { onAnalysed: () => void }) {
  const { user } = useAuth();
  const canAnalyze = hasRole(user?.role, 'analyst');
  const isAdmin = hasRole(user?.role, 'admin');
  const projects = useApi(() => getProjects(), []);
  const status = useAnalysisStatus();
  const { reload: reloadProjects, selected, select, active } = useProjects();
  // A chosen project that was never analysed: its own repository, ready to analyse
  const [url, setUrl] = useState(selected && active && !active.lastAnalysis && isGitUrl(active.repository) ? active.repository : '');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);

  // When the run this page started finishes, show the overview
  const done = started && !status.running && status.data?.phase === 'complete';
  useEffect(() => {
    if (!done) return;
    reloadProjects();
    // Show the new analysis: a pinned project would hide it
    if (selected) select(null);
    else onAnalysed();
  }, [done, onAnalysed, reloadProjects, selected, select]);

  async function analyze(e: FormEvent) {
    e.preventDefault();
    setStarting(true);
    setError(null);
    try {
      await triggerAnalysis({ gitUrl: url.trim() });
      setStarted(true);
      status.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setStarting(false);
    }
  }

  const registered = projects.data?.length ?? 0;
  return (
    <EmptyState
      icon={<Rocket className="h-6 w-6" aria-hidden="true" />}
      title="No analysis has run yet"
      description={
        canAnalyze ? (
          <div className="space-y-3 text-left">
            <p>Paste a repository&apos;s git URL: Recurrsive clones it, analyses it (usually under a minute) and shows what it found here.</p>
            <form onSubmit={analyze} className="flex flex-col gap-2 sm:flex-row" aria-label="Analyze a repository">
              <label className="sr-only" htmlFor="first-repo">Git URL</label>
              <input
                id="first-repo"
                required
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://github.com/org/repo"
                className={`${inputClass} min-w-0 flex-1`}
                disabled={starting || status.running}
              />
              <button type="submit" disabled={starting || status.running || !url.trim()} className={buttonClass('primary')}>
                <Play className="h-4 w-4" aria-hidden="true" />
                {starting ? 'Cloning…' : 'Analyze'}
              </button>
            </form>
            {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
            {started && <AnalysisStatusBar status={status.data} />}
            <p className="text-xs">
              Private repository? {isAdmin ? <>Add a read-only token for its host under <Link href="/settings" className="underline">Settings → Repository access</Link> first.</> : 'An admin adds a read-only token for its host first.'}
              {' '}A directory on the server, or several repositories: <Link href="/projects" className="underline">Projects</Link>
              {registered > 0 ? ` (${registered} registered).` : '.'}
            </p>
          </div>
        ) : (
          'An analyst or admin runs the first analysis; this page then shows what it found.'
        )
      }
    />
  );
}

/** What the explanation step of the latest run did, in one line; a failure says why and where to look. */
function ExplanationsLine({ outcome }: { outcome: ExplanationOutcome | undefined }) {
  if (!outcome?.requested) return null;
  const covered = outcome.explained + outcome.reused;
  const parts = [
    outcome.explained > 0 ? `${outcome.explained} written${outcome.model ? ` by ${outcome.model}` : ''}` : null,
    outcome.reused > 0 ? `${outcome.reused} unchanged since they were written` : null,
    outcome.failed > 0 ? `${outcome.failed} failed` : null,
  ].filter(Boolean);
  const failing = outcome.failed > 0 || (covered === 0 && !!outcome.error);
  return (
    <p className={`text-sm ${failing ? 'text-amber-200' : 'text-text-secondary'}`} role={failing ? 'status' : undefined}>
      Explanations: {covered} of the top {outcome.considered || covered} opportunities explained
      {parts.length > 0 ? ` (${parts.join(', ')})` : ''}.
      {outcome.error ? <> {outcome.failed > 0 ? 'First failure' : 'Not run'}: {outcome.error}.</> : null}
      {failing ? <> <Link href="/settings" className="underline underline-offset-2">Settings</Link></> : null}
    </p>
  );
}

function AnalysisOverview({ lastRun }: { lastRun: { startedAt: string; durationMs: number; findingCount: number; opportunityCount: number; explanations?: ExplanationOutcome } }) {
  const health = useApi(() => getHealthScore(), []);
  const summary = useApi(() => getFindingsSummary(), []);
  const opportunities = useApi(() => getOpportunities({ status: 'open', limit: 5 }), []);
  const history = useApi(() => getHealthScoreHistory(), []);
  const metrics = useApi(() => getPerformanceMetrics(), []);

  return (
    <>
      <p className="text-sm text-text-secondary">
        Latest analysis {formatDateTime(lastRun.startedAt)} · took {formatDuration(lastRun.durationMs)} ·{' '}
        {plural(lastRun.findingCount, 'finding')} · {plural(lastRun.opportunityCount, 'open opportunity', 'open opportunities')}
      </p>
      <ExplanationsLine outcome={lastRun.explanations} />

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
                      <dd className="font-medium tabular-nums text-text-primary">{score}</dd>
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

export default function OverviewPage() {
  const runs = useApi(() => getAnalysisHistory(), []);

  return (
    <Page title="Overview" subtitle="Findings, opportunities and health from the latest analysis">
      <DataView state={runs} loadingLabel="Loading analysis history…" isEmpty={(r) => r.length === 0} empty={<Welcome onAnalysed={runs.reload} />}>
        {(r) => {
          const { lastSuccess, failedSince } = latestRuns(r);
          return (
            <>
              {failedSince[0] && <FailedRunBanner failed={failedSince[0]} lastSuccess={lastSuccess} />}
              {lastSuccess ? (
                <AnalysisOverview lastRun={lastSuccess} />
              ) : (
                <EmptyState
                  title="No successful analysis yet"
                  description="Fix what the error above names, then run the analysis again from Projects."
                />
              )}
            </>
          );
        }}
      </DataView>
    </Page>
  );
}
