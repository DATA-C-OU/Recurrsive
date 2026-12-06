'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useProjects } from '@/lib/projects-context';
import { FolderGit2, Plus, Trash2 } from 'lucide-react';
import { Page, buttonClass, inputClass } from '@/components/page';
import { DataView, EmptyState, isEmptyList } from '@/components/data-state';
import { AnalysisStatusBar, AnalyzeButton, useAnalysisStatus } from '@/components/analysis-control';
import { useApi } from '@/hooks/useApi';
import { createProject, deleteProject, getProjects, type Project } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { formatDateTime, humanize } from '@/lib/format';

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
    <form onSubmit={submit} className="glass-card space-y-3 p-5" aria-label="New project">
      <h2 className="text-sm font-semibold text-text-primary">New project</h2>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Name</span>
          <input required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-text-secondary">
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
      <label className="block text-xs text-text-secondary">
        <span className="mb-1 block">Branch (optional; git URLs only)</span>
        <input
          value={branch}
          onChange={(e) => setBranch(e.target.value)}
          placeholder="the repository's default branch, or the one you deploy (e.g. production)"
          className={inputClass}
        />
      </label>
      <label className="block text-xs text-text-secondary">
        <span className="mb-1 block">Description (optional)</span>
        <input value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-200">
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
  canDelete,
  analysisRunning,
  onAnalysisStarted,
  onDeleted,
}: {
  project: Project;
  canEdit: boolean;
  /** Deleting erases results, decisions and history for everyone: admins only. */
  canDelete: boolean;
  analysisRunning: boolean;
  onAnalysisStarted: () => void;
  onDeleted: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const { selected, select, reload: reloadProjects } = useProjects();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setError(null);
    try {
      await deleteProject(project.id);
      if (selected === project.id) select(null);
      reloadProjects();
      onDeleted();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <li className="glass-card flex flex-wrap items-center gap-4 p-4">
      <FolderGit2 className="h-5 w-5 shrink-0 text-purple-300" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <Link href={`/projects/${encodeURIComponent(project.id)}`} className="text-sm font-semibold text-text-primary hover:underline">
          {project.name}
        </Link>
        <p className="truncate text-xs text-text-secondary">
          <code>{project.repository}</code>{project.branch ? <> · branch <code>{project.branch}</code></> : null}
        </p>
        <p className="mt-0.5 text-xs text-text-secondary">
          {project.lastAnalysis ? `Last analysed ${formatDateTime(project.lastAnalysis)} · health ${project.healthScore}` : 'Not analysed yet'}
          {project.language ? ` · ${humanize(project.language)}` : ''}{project.frameworks?.length ? ` · ${project.frameworks.join(', ')}` : ''}
        </p>
        {error && (
          <p role="alert" className="mt-1 text-xs text-red-200">
            {error}
          </p>
        )}
      </div>
      {canEdit && (
        <div className="flex items-center gap-2">
          {project.lastAnalysis && (
            <button
              type="button"
              onClick={() => { select(project.id); router.push('/'); }}
              className={buttonClass('secondary', 'sm')}
              aria-label={`Show ${project.name} on every page`}
            >
              Show
            </button>
          )}
          <AnalyzeButton repository={project.repository} branch={project.branch ?? null} disabled={analysisRunning} onStarted={onAnalysisStarted} size="sm" />
          {!canDelete ? null : confirming ? (
            <>
              <span className="text-xs text-text-secondary">Deletes its results, decisions and history.</span>
              <button type="button" onClick={remove} className={buttonClass('danger', 'sm')}>
                Confirm delete
              </button>
              <button type="button" onClick={() => setConfirming(false)} className={buttonClass('secondary', 'sm')}>
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className={buttonClass('secondary', 'sm')}
              aria-label={`Delete project ${project.name}`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export default function ProjectsPage() {
  const { user } = useAuth();
  const canEdit = hasRole(user?.role, 'analyst');
  const canDelete = hasRole(user?.role, 'admin');
  const status = useAnalysisStatus();
  // Refetch when a run completes so "last analysed" and health update.
  const projects = useApi(() => getProjects(), [status.data?.completedAt]);
  const [creating, setCreating] = useState(false);

  return (
    <Page
      title="Projects"
      subtitle="Repositories registered for analysis"
      actions={
        canEdit && !creating ? (
          <button type="button" onClick={() => setCreating(true)} className={buttonClass('primary', 'sm')}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New project
          </button>
        ) : undefined
      }
    >
      <AnalysisStatusBar status={status.data} />
      {creating && (
        <CreateProjectForm
          onCreated={() => {
            setCreating(false);
            projects.reload();
          }}
          onCancel={() => setCreating(false)}
        />
      )}
      <DataView
        state={projects}
        loadingLabel="Loading projects…"
        isEmpty={isEmptyList}
        empty={
          <EmptyState
            title="No projects yet"
            description={canEdit ? 'Create a project to analyse a repository.' : 'An analyst or admin can register repositories for analysis.'}
          />
        }
      >
        {(list) => (
          <ul className="space-y-3" aria-label="Projects">
            {[...list]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((p) => (
                <ProjectRow
                  key={p.id}
                  project={p}
                  canEdit={canEdit}
                  canDelete={canDelete}
                  analysisRunning={status.running}
                  onAnalysisStarted={status.reload}
                  onDeleted={projects.reload}
                />
              ))}
          </ul>
        )}
      </DataView>
    </Page>
  );
}
