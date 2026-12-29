'use client';

/**
 * @module How current
 *
 * Beside the title of each page of a project: how current what it shows is,
 * in a few words. Pressed, it says from which code, what the server saw when
 * it last looked, and analyzes it now. On the project's Overview what a
 * person has to do something about is said in full as well (`CurrencyNotice`);
 * the other pages stay about what they are about.
 */

import Link from 'next/link';
import { ChevronDown, Loader2 } from 'lucide-react';
import clsx from 'clsx';
import { AnalysisStatusBar, AnalyzeButton, Progress, useProjectAnalysis } from '@/components/analysis-control';
import { Callout } from '@/components/callout';
import { CommitLink } from '@/components/evidence-commits';
import { Popover } from '@/components/popover';
import { useAuth } from '@/lib/auth-context';
import { formatDateTime, timeAgo } from '@/lib/format';
import { howCurrent, type HowCurrent as Currency } from '@/lib/how-current';
import { hasRole } from '@/lib/navigation';
import { useProjectHref, useProjects } from '@/lib/projects-context';

const MARK: Record<Currency['tone'], string> = { neutral: 'text-faint', info: 'text-info', warning: 'text-warning', danger: 'text-danger' };
const WORDS: Record<Currency['tone'], string> = { neutral: 'text-muted', info: 'text-info', warning: 'text-warning', danger: 'text-danger' };

export function HowCurrent() {
  const { current: project } = useProjects();
  const { user } = useAuth();
  const href = useProjectHref();
  const analysis = useProjectAnalysis();
  if (!project) return null;
  const c = howCurrent(project, analysis?.status);
  // Before its first analysis the page itself says so, and offers it
  if (!project.lastAnalysis && !c.busy) return null;
  return (
    <div data-testid="how-current">
      <Popover
        label="How current this project is"
        // Its box shows only when it is pointed at: what is read stands in line with what is above it
        className={clsx('-ml-2 inline-flex items-center gap-1.5 rounded-lg border border-transparent px-2 py-1.5 text-xs font-medium hover:border-edge hover:bg-surface', WORDS[c.tone])}
        summary={
          <>
            {c.busy
              ? <Loader2 className={clsx('h-3.5 w-3.5 animate-spin', MARK[c.tone])} aria-hidden="true" />
              : <span className={clsx('h-2 w-2 rounded-full bg-current', MARK[c.tone])} aria-hidden="true" />}
            <span className="tabular-nums">{c.short}</span>
            <ChevronDown className="h-3.5 w-3.5 text-faint" aria-hidden="true" />
          </>
        }
      >
        <div className="space-y-2 p-4">
          {project.lastAnalysis && (
            <p className="font-medium">
              Analyzed {formatDateTime(project.lastAnalysis)}{project.commit && <> at <CommitLink id={project.commit} /></>}
            </p>
          )}
          {c.says && <p className="break-words text-muted">{c.says}</p>}
          {c.progress !== null && <Progress percent={c.progress} />}
          {project.look && !c.busy && <p className="text-xs text-muted" title={formatDateTime(project.look.at)}>The server last looked {timeAgo(project.look.at)}.</p>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
            {hasRole(user?.role, 'analyst') && !c.busy && <AnalyzeButton project={project.id} size="sm" variant={c.asks ? 'primary' : 'secondary'}>Analyze now</AnalyzeButton>}
            {hasRole(user?.role, 'admin') && <Link href={href('/settings')} className="text-xs text-link">How it stays current</Link>}
          </div>
        </div>
      </Popover>
      {/* Said once when it starts, waits or ends, not at each percent */}
      <span role="status" className="sr-only">{c.busy ? (c.progress === null ? c.short : 'Analyzing') : ''}</span>
    </div>
  );
}

/** On the project's Overview: its analysis under way, or what somebody has to do for it to be current. A failed one is said there with its run. */
export function CurrencyNotice() {
  const { current: project } = useProjects();
  const analysis = useProjectAnalysis();
  if (!project) return null;
  const c = howCurrent(project, analysis?.status);
  if (c.busy) return <AnalysisStatusBar status={analysis?.status} />;
  if (!c.asks || c.tone === 'neutral' || project.lastFailure) return null;
  return <Callout tone={c.tone} role="status" data-testid="currency" title={`${c.short}.`}><span className="wrap-anywhere">{c.says}</span></Callout>;
}
