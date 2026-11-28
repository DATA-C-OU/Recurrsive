/**
 * @module Analysis control
 *
 * Starts `POST /api/v1/analyze` for a project and follows
 * `GET /api/v1/analysis/status` until it finishes. The server runs one
 * analysis at a time, so the status shown is the server's current run.
 */

'use client';

import { useEffect, useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { useApi } from '@/hooks/useApi';
import { getAnalysisStatus, triggerAnalysis, type AnalysisStatus } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { buttonClass } from './page';

const RUNNING = (s: AnalysisStatus | undefined) =>
  !!s && s.phase !== 'idle' && s.phase !== 'complete' && s.phase !== 'error';

/** Whether a repository string is a git URL rather than a path on the API server. */
export function isGitUrl(repository: string): boolean {
  return /^(https?:\/\/|git@|ssh:\/\/)/.test(repository);
}

/** Poll the server's analysis status while a run is in progress. */
export function useAnalysisStatus() {
  const status = useApi(() => getAnalysisStatus(), []);
  const running = RUNNING(status.data);
  const { reload } = status;
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(reload, 1500);
    return () => clearTimeout(t);
  }, [running, status.data, reload]);
  return { ...status, running };
}

export function AnalysisStatusBar({ status }: { status: AnalysisStatus | undefined }) {
  if (!status || status.phase === 'idle') return null;
  if (status.phase === 'error') {
    return (
      <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
        Last analysis failed: {status.error ?? status.message}
      </p>
    );
  }
  if (status.phase === 'complete') return null;
  return (
    <div role="status" aria-live="polite" className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-sm text-blue-100">
      <div className="flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span>
          Analysis {status.phase}: {status.message} ({status.progress}%)
        </span>
      </div>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10"
        role="progressbar"
        aria-label="Analysis progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={status.progress}
      >
        <div className="h-full bg-blue-400" style={{ width: `${status.progress}%` }} />
      </div>
    </div>
  );
}

export function AnalyzeButton({
  repository,
  disabled,
  onStarted,
  size = 'md',
}: {
  repository: string;
  disabled?: boolean;
  onStarted: () => void;
  size?: 'sm' | 'md';
}) {
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setStarting(true);
    setError(null);
    try {
      await triggerAnalysis(isGitUrl(repository) ? { gitUrl: repository } : { path: repository });
      onStarted();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setStarting(false);
    }
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" onClick={start} disabled={disabled || starting} className={buttonClass('primary', size)}>
        {starting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
        Analyze
      </button>
      {error && (
        <span role="alert" className="max-w-xs text-xs text-red-200">
          {error}
        </span>
      )}
    </span>
  );
}
