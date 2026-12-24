/**
 * @module Analysis control
 *
 * Starts `POST /api/v1/analyze` for a project and follows
 * `GET /api/v1/analysis/status` (of the project shown, or the one named)
 * until it finishes. The server runs one analysis at a time: asked for while
 * another runs, an analysis waits its turn, and the status bar says how many
 * run before it. The workspace's pages
 * follow `GET /api/v1/analysis/queue`: what runs, for which project, and
 * what waits, without speaking for any one project.
 */

'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { useLiveApi } from '@/hooks/useApi';
import { getAnalysisQueue, getAnalysisStatus, triggerAnalysis, type AnalysisQueue, type AnalysisStatus } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { buttonClass } from '@/components/button-class';
import { plural } from '@/lib/format';
import { Callout } from '@/components/callout';
import { useProjects } from '@/lib/projects-context';

/** This project is being analyzed, or waits to be: asking for it again would change nothing. */
const BUSY = (s: AnalysisStatus | undefined) =>
  !!s && ((s.phase !== 'idle' && s.phase !== 'complete' && s.phase !== 'error') || !!s.waiting);
/** Something is under way that this status will change with: this project's analysis, or the one it waits behind. */
const RUNNING = (s: AnalysisStatus | undefined) => BUSY(s) || !!s?.running;

/** "2 analyses run before it", "It is next". */
export function placeInLine(ahead: number): string {
  return ahead === 0 ? 'It is next' : `${plural(ahead, 'analysis runs', 'analyses run')} before it`;
}

/** Whether a repository string is a git URL rather than a path on the API server. */
export function isGitUrl(repository: string): boolean {
  return /^(https?:\/\/|git@|ssh:\/\/)/.test(repository);
}

/** Ask for an analysis of a project: cloned from its address, or read where it is on the API server. */
export const analyzeProject = (repository: string, branch?: string | null) => triggerAnalysis(isGitUrl(repository) ? { gitUrl: repository, ...(branch ? { branch } : {}) } : { path: repository });

/** Poll a project's analysis status (the project shown, or `project`) while a run is in progress. */
export function useAnalysisStatus(project?: string) {
  const status = useLiveApi(() => getAnalysisStatus(project), [project]);
  const running = RUNNING(status.data);
  const { reload } = status;
  const { reload: reloadProjects } = useProjects();
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) reloadProjects(); // health and "last analyzed" changed
    wasRunning.current = running;
  }, [running, reloadProjects]);
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(reload, 1500);
    return () => clearTimeout(t);
  }, [running, status.data, reload]);
  return { ...status, running, busy: BUSY(status.data) };
}

/** How many analyses run before a project's, from the workspace's queue; null when none of it waits. */
export function aheadIn(queue: AnalysisQueue | undefined, projectId: string): number | null {
  const at = queue?.waiting.findIndex((w) => w.projectId === projectId) ?? -1;
  return at < 0 ? null : at + (queue?.running ? 1 : 0);
}

/** Poll the workspace's queue while something runs or waits; `settled` changes each time it empties. */
export function useAnalysisQueue() {
  const queue = useLiveApi(() => getAnalysisQueue(), []);
  const running = !!queue.data && (!!queue.data.running || queue.data.queued > 0);
  const { reload } = queue;
  const { reload: reloadProjects } = useProjects();
  const wasRunning = useRef(running);
  const [settled, setSettled] = useState(0);
  useEffect(() => {
    if (wasRunning.current && !running) {
      reloadProjects(); // health and "last analyzed" changed
      setSettled((n) => n + 1);
    }
    wasRunning.current = running;
  }, [running, reloadProjects]);
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(reload, 2000);
    return () => clearTimeout(t);
  }, [running, queue.data, reload]);
  return { ...queue, running, settled };
}

/** What the workspace is analyzing now, named; nothing when idle. */
export function AnalysisQueueBar({ queue }: { queue: AnalysisQueue | undefined }) {
  if (!queue?.running) return null;
  return (
    <Callout tone="info" icon={Loader2} spin role="status" aria-live="polite">
      Analyzing {queue.running.name}.{' '}
      {queue.queued > 0 && <>{plural(queue.queued, 'more waits its turn', 'more wait their turn')}{queue.waiting.length > 0 ? `: ${queue.waiting.map((w) => w.name).join(', ')}` : ''}. </>}
      One analysis runs at a time.
    </Callout>
  );
}

export function AnalysisStatusBar({ status }: { status: AnalysisStatus | undefined }) {
  if (!status) return null;
  const elsewhere = status.running && status.running.projectId !== status.project_id ? status.running : null;
  if (status.waiting) {
    return (
      <Callout tone="info" icon={Loader2} spin role="status" aria-live="polite" data-testid="analysis-waiting">
        Waiting for its turn to be analyzed{elsewhere ? `, behind ${elsewhere.name}` : ''}. {placeInLine(status.waiting.ahead)}; one analysis runs at a time.
      </Callout>
    );
  }
  if (elsewhere && (status.phase === 'idle' || status.phase === 'complete' || status.phase === 'error')) {
    return (
      <Callout tone="info" icon={Loader2} spin role="status" aria-live="polite">
        Analyzing {elsewhere.name}{status.queued > 0 ? ` (${plural(status.queued, 'more waits its turn', 'more wait their turn')})` : ''}. One analysis runs at a time; asked for now, this project waits its turn.
      </Callout>
    );
  }
  if (status.phase === 'idle') return null;
  if (status.phase === 'error') {
    return (
      <Callout tone="danger" role="alert" title="The last analysis failed">
        {status.error ?? status.message}
      </Callout>
    );
  }
  if (status.phase === 'complete') return null;
  return (
    <Callout tone="info" icon={Loader2} spin role="status" aria-live="polite">
      <p>
        Analysis {status.phase}: {status.message} ({status.progress}%)
      </p>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-fill-strong"
        role="progressbar"
        aria-label="Analysis progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={status.progress}
      >
        <div className="h-full bg-info" style={{ width: `${status.progress}%` }} />
      </div>
    </Callout>
  );
}

export function AnalyzeButton({
  repository,
  branch,
  disabled,
  onStarted,
  size = 'md',
  variant = 'secondary',
}: {
  repository: string;
  /** The project's branch, or null for the repository's default branch (required, so no caller forgets it). */
  branch: string | null;
  disabled?: boolean;
  onStarted: () => void;
  size?: 'sm' | 'md';
  /** Primary where analyzing is the one thing to do: a project that was never analyzed. */
  variant?: 'primary' | 'secondary';
}) {
  const [starting, setStarting] = useState(false);
  const { reload: reloadProjects } = useProjects();
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setStarting(true);
    setError(null);
    try {
      await analyzeProject(repository, branch);
      reloadProjects(); // a first analysis registers its project
      onStarted();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setStarting(false);
    }
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" onClick={start} disabled={disabled || starting} className={buttonClass(variant, size)}>
        {starting ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
        Analyze
      </button>
      {error && (
        <span role="alert" className="max-w-xs text-xs text-danger">
          {error}
        </span>
      )}
    </span>
  );
}
