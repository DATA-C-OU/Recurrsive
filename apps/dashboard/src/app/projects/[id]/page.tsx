'use client';

import { useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { Page, Section, Stat } from '@/components/page';
import { DataView, EmptyState, isEmptyList } from '@/components/data-state';
import { AnalysisStatusBar, AnalyzeButton, useAnalysisStatus } from '@/components/analysis-control';
import CategoryBadge, { SeverityBadge } from '@/components/category-badge';
import OpportunityDetail, { impactLabel } from '@/components/opportunity-detail';
import FindingDetail from '@/components/finding-detail';
import { useApi } from '@/hooks/useApi';
import { useRouteParam } from '@/hooks/useRouteParam';
import { getProject, getProjectFindings, getProjectOpportunities } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { formatDateTime, formatHours, formatPercent, humanize } from '@/lib/format';

const TABS = ['Findings', 'Opportunities'] as const;
type Tab = (typeof TABS)[number];

export default function ProjectDetailPage() {
  const id = useRouteParam('id');
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('Findings');
  const status = useAnalysisStatus();
  const completedAt = status.data?.completedAt;
  const project = useApi(() => getProject(id), [id, completedAt]);
  const findings = useApi(() => getProjectFindings(id), [id, completedAt], { enabled: tab === 'Findings' });
  const opportunities = useApi(() => getProjectOpportunities(id), [id, completedAt], { enabled: tab === 'Opportunities' });

  return (
    <Page
      title={project.data?.name ?? 'Project'}
      subtitle={project.data?.description || undefined}
      actions={
        <Link href="/projects" className="inline-flex items-center gap-1.5 text-sm text-blue-300 hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All projects
        </Link>
      }
    >
      <DataView state={project} loadingLabel="Loading project…">
        {(p) => (
          <>
            <Section
              title="Repository"
              description={<code className="break-all">{p.repository}</code>}
              actions={
                hasRole(user?.role, 'analyst') ? (
                  <AnalyzeButton repository={p.repository} branch={p.branch ?? null} disabled={status.running} onStarted={status.reload} />
                ) : undefined
              }
            >
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <Stat label="Last analysed" value={p.lastAnalysis ? formatDateTime(p.lastAnalysis) : 'Never'} />
                <Stat label="Health" value={p.healthScore ?? '—'} />
                <Stat label="Language" value={p.language ? humanize(p.language) : '—'} />
                <Stat label="Frameworks" value={p.frameworks?.length ? p.frameworks.join(', ') : '—'} />
              </div>
            </Section>
            <AnalysisStatusBar status={status.data} />
          </>
        )}
      </DataView>

      <div role="tablist" aria-label="Project results" className="flex gap-1 border-b border-white/10">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`tab-${t}`}
            aria-selected={tab === t}
            aria-controls={`panel-${t}`}
            onClick={() => setTab(t)}
            className={clsx(
              '-mb-px border-b-2 px-4 py-2.5 text-sm font-medium',
              tab === t ? 'border-blue-400 text-text-primary' : 'border-transparent text-text-secondary hover:text-text-primary',
            )}
          >
            {t}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'Findings' ? (
          <DataView
            state={findings}
            loadingLabel="Loading findings…"
            isEmpty={isEmptyList}
            empty={<EmptyState title="No findings" description="This project has not been analysed, or its last analysis found nothing." />}
          >
            {(list) => (
              <ul className="space-y-2">
                {list.map((f) => (
                  <li key={f.id}>
                    <details className="group rounded-xl border border-white/10 bg-white/[0.03]">
                      <summary className="cursor-pointer list-none p-3 hover:bg-white/[0.06]">
                        <span className="flex items-center gap-3">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-text-primary">{f.title}</span>
                            <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                              <SeverityBadge severity={f.severity} />
                              <CategoryBadge category={f.category} />
                              <span>confidence {formatPercent(f.confidence)}</span>
                            </span>
                          </span>
                          <ChevronRight className="h-4 w-4 text-text-secondary transition-transform group-open:rotate-90" aria-hidden="true" />
                        </span>
                      </summary>
                      <div className="border-t border-white/10 p-4">
                        <FindingDetail finding={f} />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </DataView>
        ) : (
          <DataView
            state={opportunities}
            loadingLabel="Loading opportunities…"
            isEmpty={isEmptyList}
            empty={<EmptyState title="No opportunities" description="This project has not been analysed, or its last analysis produced none." />}
          >
            {(list) => (
              <ul className="space-y-2">
                {list.map((o) => (
                  <li key={o.id}>
                    <details className="group rounded-xl border border-white/10 bg-white/[0.03]">
                      <summary className="cursor-pointer list-none p-3 hover:bg-white/[0.06]">
                        <span className="flex items-center gap-3">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-text-primary">{o.title}</span>
                            <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                              <SeverityBadge severity={o.severity} />
                              <CategoryBadge category={o.category} />
                              <span>
                                effort {o.effort.estimated_hours !== undefined ? formatHours(o.effort.estimated_hours) : 'not estimated'}
                              </span>
                              <span>confidence {formatPercent(o.confidence)}</span>
                              <span>{impactLabel(o)}</span>
                            </span>
                          </span>
                          <ChevronRight className="h-4 w-4 text-text-secondary transition-transform group-open:rotate-90" aria-hidden="true" />
                        </span>
                      </summary>
                      <div className="border-t border-white/10 p-4">
                        <OpportunityDetail opportunity={o} showTitle={false} />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </DataView>
        )}
      </div>
    </Page>
  );
}
