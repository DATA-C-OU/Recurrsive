'use client';

/**
 * Overview: the latest analysis at a glance. Every number shown comes from
 * the API; when no analysis has run, the page explains how to start one.
 */

import Link from 'next/link';
import { ArrowRight, FolderGit2, Play, Rocket } from 'lucide-react';
import { Page, Section, Stat } from '@/components/page';
import { DataView, EmptyState } from '@/components/data-state';
import ScoreGauge from '@/components/score-gauge';
import HealthChart from '@/components/health-chart';
import OpportunitiesList from '@/components/opportunities-list';
import { useApi } from '@/hooks/useApi';
import {
  getAnalysisHistory,
  getFindingsSummary,
  getHealthScore,
  getHealthScoreHistory,
  getOpportunities,
  getPerformanceMetrics,
  getProjects,
} from '@/lib/api';
import { formatDateTime, formatDuration, humanize, plural } from '@/lib/format';

const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;

function Welcome() {
  const projects = useApi(() => getProjects(), []);
  return (
    <EmptyState
      icon={<Rocket className="h-6 w-6" aria-hidden="true" />}
      title="No analysis has run yet"
      description={
        <DataView state={projects} loadingLabel="Checking projects…">
          {(list) =>
            list.length > 0
              ? `${list.length} project${list.length === 1 ? ' is' : 's are'} registered. Run an analysis from the Projects page to populate this overview.`
              : 'Register a project (a repository path on the server or a git URL), then run an analysis.'
          }
        </DataView>
      }
      action={
        <Link
          href="/projects"
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
        >
          {projects.data && projects.data.length > 0 ? (
            <Play className="h-4 w-4" aria-hidden="true" />
          ) : (
            <FolderGit2 className="h-4 w-4" aria-hidden="true" />
          )}
          Go to Projects
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      }
    />
  );
}

function AnalysisOverview({ lastRun }: { lastRun: { startedAt: string; durationMs: number; findingCount: number; opportunityCount: number } }) {
  const health = useApi(() => getHealthScore(), []);
  const summary = useApi(() => getFindingsSummary(), []);
  const opportunities = useApi(() => getOpportunities({ limit: 5 }), []);
  const history = useApi(() => getHealthScoreHistory(), []);
  const metrics = useApi(() => getPerformanceMetrics(), []);

  return (
    <>
      <p className="text-sm text-text-secondary">
        Latest analysis {formatDateTime(lastRun.startedAt)} · took {formatDuration(lastRun.durationMs)} ·{' '}
        {plural(lastRun.findingCount, 'finding')} · {plural(lastRun.opportunityCount, 'open opportunity', 'open opportunities')}
      </p>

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
      <DataView state={runs} loadingLabel="Loading analysis history…" isEmpty={(r) => r.length === 0} empty={<Welcome />}>
        {(r) => <AnalysisOverview lastRun={r[0]!} />}
      </DataView>
    </Page>
  );
}
