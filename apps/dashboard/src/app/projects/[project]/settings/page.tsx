'use client';

/**
 * A project's settings: what it analyses, its schedules, and (admins) the
 * danger zone. Deleting a project lives here, behind a typed confirmation,
 * not on the list of projects.
 */

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Calendar, Trash2 } from 'lucide-react';
import { Page, Section, Stat, buttonClass, inputClass } from '@/components/page';
import { DataView } from '@/components/data-state';
import { useApi } from '@/hooks/useApi';
import { deleteProject, getSchedules } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { useCurrentProject, useProjects } from '@/lib/projects-context';
import { formatDateTime, humanize } from '@/lib/format';

function DangerZone() {
  const project = useCurrentProject();
  const router = useRouter();
  const { reload } = useProjects();
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove(e: FormEvent) {
    e.preventDefault();
    setDeleting(true);
    setError(null);
    try {
      await deleteProject(project.id);
      reload();
      router.replace('/');
    } catch (err) {
      setError(errorMessage(err));
      setDeleting(false);
    }
  }

  return (
    <Section title="Danger zone" className="border-red-500/30" description="Deleting the project erases its results, decisions, history, knowledge graph, exports and scheduled reports for everyone. Its schedules are paused. It cannot be undone.">
      <form onSubmit={remove} className="flex flex-wrap items-end gap-2" aria-label="Delete this project">
        <label className="min-w-[220px] flex-1 text-xs text-text-secondary">
          <span className="mb-1 block">
            Type <strong className="text-text-primary">{project.slug}</strong> to confirm
          </span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className={inputClass} />
        </label>
        <button type="submit" disabled={deleting || typed !== project.slug} className={buttonClass('danger')}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          {deleting ? 'Deleting…' : 'Delete project'}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-200">
          {error}
        </p>
      )}
    </Section>
  );
}

export default function ProjectSettingsPage() {
  const project = useCurrentProject();
  const { user } = useAuth();
  const schedules = useApi(() => getSchedules(), []);

  return (
    <Page title="Project settings" subtitle="What this project analyses, and when">
      <Section title="Repository">
        <dl className="grid gap-x-8 gap-y-2 text-sm md:grid-cols-2">
          {([
            ['Name', project.name],
            ['Address in the dashboard', `/projects/${project.slug}`],
            ['Repository', project.repository],
            ['Branch', project.branch ?? "The repository's default branch"],
            ...(project.description ? [['Description', project.description] as [string, string]] : []),
            ['Created', formatDateTime(project.createdAt)],
          ] as Array<[string, string]>).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-white/5 py-1.5">
              <dt className="text-text-secondary">{k}</dt>
              <dd className="break-all text-right text-text-primary">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
          <Stat label="Last analysed" value={project.lastAnalysis ? formatDateTime(project.lastAnalysis) : 'Never'} />
          <Stat label="Health" value={project.healthScore ?? '—'} />
          <Stat label="Language" value={project.language ? humanize(project.language) : '—'} />
          <Stat label="Frameworks" value={project.frameworks?.length ? project.frameworks.join(', ') : '—'} />
        </div>
      </Section>

      <Section
        title="Schedules"
        description="Reports generated on a schedule, re-analysing the project first"
        actions={
          hasRole(user?.role, 'analyst') ? (
            <Link href={`/scheduling?project=${encodeURIComponent(project.slug)}`} className={buttonClass('secondary', 'sm')}>
              <Calendar className="h-4 w-4" aria-hidden="true" />
              New schedule for this project
            </Link>
          ) : undefined
        }
      >
        <DataView state={schedules} loadingLabel="Loading schedules…">
          {(list) => {
            const mine = list.filter((s) => s.projectId === project.id);
            return mine.length === 0 ? (
              <p className="text-sm text-text-secondary">No schedule names this project.</p>
            ) : (
              <ul className="divide-y divide-white/5">
                {mine.map((s) => (
                  <li key={s.id} className="flex flex-wrap justify-between gap-2 py-2.5 text-sm">
                    <span className="text-text-primary">
                      {s.name} · <code>{s.schedule}</code> UTC · {s.status}
                    </span>
                    <span className="text-xs text-text-secondary">{s.nextRunAt ? `next ${formatDateTime(s.nextRunAt)}` : 'not scheduled'}</span>
                  </li>
                ))}
              </ul>
            );
          }}
        </DataView>
        <p className="mt-3 text-xs text-text-secondary">
          All schedules, for every project: <Link href="/scheduling" className="text-blue-300 hover:underline">Schedules</Link>.
        </p>
      </Section>

      {hasRole(user?.role, 'admin') && <DangerZone />}
    </Page>
  );
}
