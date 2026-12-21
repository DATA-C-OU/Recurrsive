'use client';

/**
 * A project's settings: what it analyses, its schedules, and (admins) where
 * its repository moved to and the danger zone. Deleting a project lives here,
 * behind a typed confirmation, not on the list of projects.
 */

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Calendar, MoveRight, Trash2 } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { Page, Section, Stat, inputClass } from '@/components/page';
import { DataView } from '@/components/data-state';
import { useApi } from '@/hooks/useApi';
import { deleteProject, getConfig, getSchedules, moveProject, setProjectLookup } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { useCurrentProject, useProjects } from '@/lib/projects-context';
import { formatDateTime, humanize } from '@/lib/format';

/**
 * A repository is renamed, transferred or moved; the project follows it. The
 * server decides whether the new address is the same repository, and says why
 * when it is not.
 */
function RepositoryAddress() {
  const project = useCurrentProject();
  const { reload } = useProjects();
  const [address, setAddress] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);

  async function move(e: FormEvent) {
    e.preventDefault();
    setChecking(true);
    setError(null);
    setMoved(null);
    try {
      const updated = await moveProject(project.id, address.trim());
      setMoved(updated.repository);
      setAddress('');
      reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  }

  const unchanged = address.trim() === '' || address.trim() === project.repository;
  return (
    <form onSubmit={move} className="mt-4 border-t border-white/5 pt-4" aria-label="Change where the repository is read from">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-[260px] flex-1 text-xs text-text-secondary">
          <span className="mb-1 block">The repository was renamed or moved? Its new address</span>
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder={project.repository} autoComplete="off" spellCheck={false} className={inputClass} />
        </label>
        <button type="submit" disabled={checking || unchanged} className={buttonClass('secondary')}>
          <MoveRight className="h-4 w-4" aria-hidden="true" />
          {checking ? 'Checking…' : 'Change address'}
        </button>
      </div>
      <p className="mt-2 text-xs text-text-secondary">
        Accepted when it is the same repository: both addresses have the same branches at the same commits. Results, decisions and history are kept, and pushes to
        the new address are analyzed again. Another repository is a new project.
      </p>
      {moved && (
        <p role="status" className="mt-2 text-sm text-emerald-200">
          This project now reads <span className="wrap-anywhere">{moved}</span>. Everything recorded about it is kept.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-200">
          {error}
        </p>
      )}
    </form>
  );
}

const LOOKUP_CHOICES = [
  { value: 'follow', label: 'Follow the repository, then the workspace' },
  { value: 'always', label: 'Always ask for this project' },
  { value: 'never', label: 'Never ask for this project' },
] as const;
type LookupChoice = (typeof LOOKUP_CHOICES)[number]['value'];

function choiceOf(value: boolean | null | undefined): LookupChoice {
  return value === true ? 'always' : value === false ? 'never' : 'follow';
}

/**
 * Whether this project's analyses ask osv.dev about what it installs. The
 * most specific choice wins: this project's (an admin's), then the
 * repository's own configuration, then the workspace's setting. What an
 * analysis did ask is in its coverage.
 */
function OutsideLookup() {
  const project = useCurrentProject();
  const { reload } = useProjects();
  const { user } = useAuth();
  const config = useApi(() => getConfig(), []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = choiceOf(project.lookupVulnerabilities);
  const workspace = config.data?.vulnerabilities.lookup_by_default;
  const admin = hasRole(user?.role, 'admin');

  async function choose(next: LookupChoice) {
    setSaving(true);
    setError(null);
    try {
      await setProjectLookup(project.id, next === 'always' ? true : next === 'never' ? false : null);
      reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section
      title="What analyses send outside"
      description="Known vulnerabilities: an analysis that asks sends the names and versions in the project's lockfiles to osv.dev, and nothing else. This project's choice wins; when it follows, the repository's own configuration (vulnerabilities.lookup) decides, then the workspace's setting."
    >
      <label className="block max-w-md text-xs text-text-secondary">
        <span className="mb-1 block">Known vulnerabilities for this project</span>
        <select
          value={current}
          disabled={!admin || saving}
          onChange={(e) => void choose(LOOKUP_CHOICES.find((c) => c.value === e.target.value)?.value ?? 'follow')}
          className={inputClass}
        >
          {LOOKUP_CHOICES.map((c) => (
            <option key={c.value} value={c.value}>{c.label}</option>
          ))}
        </select>
      </label>
      <p className="mt-2 text-xs text-text-secondary">
        {workspace === undefined ? '' : `The workspace's setting is ${workspace ? 'on' : 'off'}. `}
        {admin ? 'Takes effect at the next analysis.' : 'Only an admin changes it.'}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-200">
          {error}
        </p>
      )}
    </Section>
  );
}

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
    <Section title="Danger zone" className="border-red-500/30" description="Deleting the project erases its results, decisions, history, knowledge graph, exports, schedules and their reports for everyone. It cannot be undone.">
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
              <dd className="wrap-anywhere text-right text-text-primary">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
          <Stat label="Last analyzed" value={project.lastAnalysis ? formatDateTime(project.lastAnalysis) : 'Never'} />
          <Stat label="Health" value={project.healthScore ?? '—'} />
          <Stat label="Language" value={project.language ? humanize(project.language) : '—'} />
          <Stat label="Frameworks" value={project.frameworks?.length ? project.frameworks.join(', ') : '—'} />
        </div>
        {hasRole(user?.role, 'admin') && <RepositoryAddress />}
      </Section>

      <Section
        title="Schedules"
        description="Reports generated on a schedule, re-analyzing the project first"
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
          All schedules, for every project: <Link href="/scheduling" className="text-link">Schedules</Link>.
        </p>
      </Section>

      <OutsideLookup />

      {hasRole(user?.role, 'admin') && <DangerZone />}
    </Page>
  );
}
