"use client";

/**
 * @module ProjectRow
 *
 * One project in the workspace's list: whether it passes its gate, what it
 * asks, and the one thing to do next, as its own Overview says them. The
 * whole row opens the project; the next thing opens itself.
 */

import Link from 'next/link';
import { AnalyzeButton, placeInLine } from '@/components/analysis-control';
import { Tag } from '@/components/callout';
import { SeverityBadge } from '@/components/category-badge';
import { OTHER_ENGINE } from '@/components/coverage-notice';
import { afterSlashes } from '@/components/inline';
import type { Project } from '@/lib/api';
import { formatCount, formatDateTime, humanize, timeAgo } from '@/lib/format';

export function ProjectRow({
  project,
  canEdit,
  analyzing,
  ahead,
  onAnalysisStarted,
}: {
  project: Project;
  canEdit: boolean;
  /** This project is the one being analyzed now. */
  analyzing: boolean;
  /** How many analyses run before this project's, when one of it waits; null when none does. */
  ahead: number | null;
  onAnalysisStarted: () => void;
}) {
  const href = `/projects/${encodeURIComponent(project.slug)}`;
  const { standing } = project;
  const fails = standing?.gate.verdict === 'fail';
  return (
    <li className="card relative flex flex-wrap items-start gap-x-6 gap-y-3 p-4 hover:bg-raised">
      <div className="min-w-0 flex-1 basis-72 space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {/* The row's one way in: the link is as large as the row, and what else can be pressed lies above it */}
          <Link href={href} className="text-sm font-semibold text-ink after:absolute after:inset-0 after:rounded-xl hover:underline">{project.name}</Link>
          {standing && <Tag tone={fails ? 'danger' : 'success'} title={standing.gate.summary}>{fails ? 'Gate fails' : 'Gate passes'}</Tag>}
        </div>
        <p className="text-sm text-ink first-letter:uppercase" data-testid="project-asks">
          {standing ? standing.asked : project.lastAnalysis ? 'Open it to see what it asks' : 'Not analyzed yet'}
        </p>
        {standing?.next && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted" data-testid="project-next">
            Next: <SeverityBadge severity={standing.next.severity} />
            <Link href={`${href}/opportunities/${encodeURIComponent(standing.next.id)}`} className="relative text-link">{standing.next.title}</Link>
          </p>
        )}
        {/* Whole, wrapped after a slash: cut where the row ended, an address lost the repository's own name on a phone */}
        <p className="text-xs text-muted wrap-anywhere" data-testid="project-repository">
          <code>{afterSlashes(project.repository)}</code>{project.branch ? <> · branch <code>{project.branch}</code></> : null}
          {project.language ? ` · ${humanize(project.language)}` : ''}
          {project.lastAnalysis ? <> · <span title={formatDateTime(project.lastAnalysis)}>analyzed {timeAgo(project.lastAnalysis)}</span>{project.engineChanged ? ` ${OTHER_ENGINE}` : ''}</> : null}
        </p>
        {project.lastFailure && !analyzing && ahead === null && (
          <p className="text-sm text-danger wrap-anywhere" data-testid="project-failure">
            The latest analysis failed <span title={formatDateTime(project.lastFailure.at)}>{timeAgo(project.lastFailure.at)}</span>: {project.lastFailure.error}
          </p>
        )}
        {project.look?.found === 'unreachable' && <p className="text-sm text-warning wrap-anywhere" data-testid="project-unreachable">{project.look.says}</p>}
        {(analyzing || ahead !== null) && (
          <p className="text-xs text-info" data-testid="project-in-line">
            {analyzing ? 'Being analyzed now.' : `Waits its turn to be analyzed. ${placeInLine(ahead ?? 0)}.`}
          </p>
        )}
      </div>
      <div className="flex items-center gap-4">
        {project.healthScore !== null && (
          <span className="text-xs text-muted">Health <span className="text-lg font-semibold tabular-nums text-ink">{formatCount(project.healthScore)}</span></span>
        )}
        {canEdit && (
          <span className="relative"><AnalyzeButton project={project.id} disabled={analyzing || ahead !== null} onStarted={onAnalysisStarted} size="sm" /></span>
        )}
      </div>
    </li>
  );
}
