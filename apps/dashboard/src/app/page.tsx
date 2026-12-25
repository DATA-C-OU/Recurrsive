'use client';

/**
 * The workspace's home: its projects. Each opens on its own pages
 * (`/projects/<slug>`); with none yet, the first repository is analyzed here.
 */

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useProjects } from '@/lib/projects-context';
import { ArrowRight, FolderGit2, Layers, Play, Plus, Rocket } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { Page, inputClass } from '@/components/page';
import { afterSlashes } from '@/components/inline';
import { DataView, EmptyState, isEmptyList } from '@/components/data-state';
import { aheadIn, AnalysisQueueBar, AnalysisStatusBar, AnalyzeButton, placeInLine, useAnalysisQueue, useAnalysisStatus } from '@/components/analysis-control';
import { useLiveApi } from '@/hooks/useApi';
import { createProject, getProjects, triggerAnalysis, type Project } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { formatDateTime, humanize } from '@/lib/format';
import { OTHER_ENGINE } from '@/components/coverage-notice';

function CreateProjectForm({ onCreated, onCancel }: { onCreated: () => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [repository, setRepository] = useState('');
  const [description, setDescription] = useState('');
  const [branch, setBranch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createProject({ name: name.trim(), repository: repository.trim(), ...(branch.trim() ? { branch: branch.trim() } : {}), description: description.trim() || undefined });
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="card space-y-3 p-5" aria-label="New project">
      <h2 className="text-sm font-semibold text-ink">New project</h2>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-xs text-muted">
          <span className="mb-1 block">Name</span>
          <input required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-muted">
          <span className="mb-1 block">Repository (path on the API server, or git URL)</span>
          <input
            required
            value={repository}
            onChange={(e) => setRepository(e.target.value)}
            placeholder="/app/repos/service or https://github.com/org/repo.git"
            className={inputClass}
          />
        </label>
      </div>
      <label className="block text-xs text-muted">
        <span className="mb-1 block">Branch (optional; git URLs only)</span>
        <input
          value={branch}
          onChange={(e) => setBranch(e.target.value)}
          placeholder="the repository's default branch, or the one you deploy (e.g. production)"
          className={inputClass}
        />
      </label>
      <label className="block text-xs text-muted">
        <span className="mb-1 block">Description (optional)</span>
        <input value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
      </label>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className={buttonClass('primary')}>
          {saving ? 'Creating…' : 'Create project'}
        </button>
        <button type="button" onClick={onCancel} className={buttonClass('secondary')}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ProjectRow({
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
  return (
    <li className="card flex flex-wrap items-center gap-4 p-4">
      <FolderGit2 className="h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <Link href={href} className="text-sm font-semibold text-ink hover:underline">
          {project.name}
        </Link>
        {/* Whole, wrapped after a slash: cut where the row ended, an address lost the repository's own name on a phone */}
        <p className="text-xs text-muted wrap-anywhere" data-testid="project-repository">
          <code>{afterSlashes(project.repository)}</code>{project.branch ? <> · branch <code>{project.branch}</code></> : null}
        </p>
        <p className="mt-0.5 text-xs text-muted">
          {project.lastAnalysis ? `Last analyzed ${formatDateTime(project.lastAnalysis)} · health ${project.healthScore}${project.engineChanged ? ` · ${OTHER_ENGINE}` : ''}` : 'Not analyzed yet'}
          {project.language ? ` · ${humanize(project.language)}` : ''}{project.frameworks?.length ? ` · ${project.frameworks.join(', ')}` : ''}
        </p>
        {(analyzing || ahead !== null) && (
          <p className="mt-0.5 text-xs text-info" data-testid="project-in-line">
            {analyzing ? 'Being analyzed now.' : `Waits its turn to be analyzed. ${placeInLine(ahead ?? 0)}.`}
          </p>
        )}
      </div>
      {/* On a phone the actions take their own line under the project, which keeps the width for its name and address */}
      <div className="flex items-center gap-2 max-sm:w-full max-sm:pl-9">
        {canEdit && (
          <AnalyzeButton project={project.id} disabled={analyzing || ahead !== null} onStarted={onAnalysisStarted} size="sm" />
        )}
        <Link href={href} className={buttonClass('secondary', 'sm')} aria-label={`Open ${project.name}`}>
          Open
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </li>
  );
}

/** No project yet: analyze a repository right here, follow its progress, then open it. */
function FirstAnalysis() {
  const router = useRouter();
  const { user } = useAuth();
  const canAnalyze = hasRole(user?.role, 'analyst');
  const isAdmin = hasRole(user?.role, 'admin');
  const { reload: reloadProjects } = useProjects();
  const [url, setUrl] = useState('');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState<string | null>(null);
  // The status of the project this page started, by name (before that, the server has none to follow)
  const status = useAnalysisStatus(started ?? undefined);

  // When the run this page started finishes, open its project
  const done = started !== null && !status.running && status.data?.phase === 'complete';
  useEffect(() => {
    if (!done || !started) return;
    reloadProjects();
    router.push(`/projects/${encodeURIComponent(started)}`);
  }, [done, started, reloadProjects, router]);

  async function analyze(e: FormEvent) {
    e.preventDefault();
    setStarting(true);
    setError(null);
    try {
      const run = await triggerAnalysis({ gitUrl: url.trim() });
      setStarted(run.project.slug);
      reloadProjects();
      status.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setStarting(false);
    }
  }

  return (
    <EmptyState
      icon={<Rocket className="h-6 w-6" aria-hidden="true" />}
      title="No project yet"
      description={
        canAnalyze ? (
          <div className="space-y-3 text-left">
            <p>Paste a repository&apos;s git URL: Recurrsive registers it as a project, clones and analyzes it (usually under a minute) and opens it.</p>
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
                disabled={starting || status.busy}
              />
              <button type="submit" disabled={starting || status.busy || !url.trim()} className={buttonClass('primary')}>
                <Play className="h-4 w-4" aria-hidden="true" />
                {starting ? 'Cloning…' : 'Analyze'}
              </button>
            </form>
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            {started && <AnalysisStatusBar status={status.data} />}
            <p className="text-xs">
              Private repository? {isAdmin ? <>Add a read-only token for its host under <Link href="/settings" className="underline">Settings → Repository access</Link> first.</> : 'An admin adds a read-only token for its host first.'}
              {' '}A specific branch or a directory on the server: <strong>New project</strong> above.
            </p>
          </div>
        ) : (
          'An analyst or admin registers the first repository; its results then appear here.'
        )
      }
    />
  );
}

export default function ProjectsPage() {
  const { user } = useAuth();
  const canEdit = hasRole(user?.role, 'analyst');
  const queue = useAnalysisQueue();
  const { reload: reloadProjects } = useProjects();
  // Refetch when the queue empties so "last analyzed" and health update.
  const projects = useLiveApi(() => getProjects(), [queue.settled]);
  const [creating, setCreating] = useState(false);

  return (
    <Page
      title="Projects"
      subtitle="Every repository this workspace analyzes; open one to see its results"
      actions={
        canEdit ? (
          <>
            {!creating && (
              <button type="button" onClick={() => setCreating(true)} className={buttonClass('primary', 'sm')}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New project
              </button>
            )}
            <Link href="/batch" className={buttonClass('secondary', 'sm')}>
              <Layers className="h-4 w-4" aria-hidden="true" />
              Analyze several
            </Link>
          </>
        ) : undefined
      }
    >
      {(projects.data?.length ?? 0) > 0 && <AnalysisQueueBar queue={queue.data} />}
      {creating && (
        <CreateProjectForm
          onCreated={() => {
            setCreating(false);
            projects.reload();
            reloadProjects();
          }}
          onCancel={() => setCreating(false)}
        />
      )}
      <DataView state={projects} loadingLabel="Loading projects…" isEmpty={isEmptyList} empty={<FirstAnalysis />}>
        {(list) => (
          <ul className="space-y-3" aria-label="Projects">
            {[...list]
              .sort((a, b) => (b.lastAnalysis ?? '').localeCompare(a.lastAnalysis ?? '') || a.name.localeCompare(b.name))
              .map((p) => (
                <ProjectRow
                  key={p.id}
                  project={p}
                  canEdit={canEdit}
                  analyzing={queue.data?.running?.projectId === p.id}
                  ahead={aheadIn(queue.data, p.id)}
                  onAnalysisStarted={() => { queue.reload(); reloadProjects(); }}
                />
              ))}
          </ul>
        )}
      </DataView>
    </Page>
  );
}
