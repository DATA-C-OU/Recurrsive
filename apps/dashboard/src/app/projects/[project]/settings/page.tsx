'use client';

/**
 * A project's settings: its name, what it analyses, its schedules, and
 * (admins) where its repository moved to and the danger zone. Deleting a project lives here,
 * behind a typed confirmation, not on the list of projects.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Calendar, MoveRight, Trash2 } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { Page, Section, inputClass } from '@/components/page';
import { DataView } from '@/components/data-state';
import { useApi } from '@/hooks/useApi';
import { deleteProject, describeProject, getConfig, getSchedules, moveProject, setKeepCurrent, setExplained, setModelReads, setProjectLookup } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { isGitUrl } from '@/components/analyze-repositories';
import { hasRole } from '@/lib/navigation';
import { usePersonal } from '@/lib/personal';
import { PRODUCT } from '@/lib/product';
import { useCurrentProject, useProjects } from '@/lib/projects-context';
import { sent, type Held } from '@/lib/sent';
import { formatDateTime, humanize, plural, timeAgo } from '@/lib/format';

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

  async function move(held: Held) {
    const to = held('address', setAddress).trim();
    setMoved(null);
    if (to === project.repository) {
      setError('That is the address it is read from already.');
      return;
    }
    setChecking(true);
    setError(null);
    try {
      const updated = await moveProject(project.id, to);
      setMoved(updated.repository);
      setAddress('');
      reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  }

  return (
    <form onSubmit={(e) => sent(e, move)} className="mt-4 border-t border-line pt-4" aria-label="Change where the repository is read from">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-[260px] flex-1 text-xs text-muted">
          <span className="mb-1 block">The repository was renamed or moved? Its new address</span>
          <input name="address" required value={address} onChange={(e) => setAddress(e.target.value)} placeholder={project.repository} autoComplete="off" spellCheck={false} className={inputClass} />
        </label>
        <button type="submit" disabled={checking} className={buttonClass('secondary')}>
          <MoveRight className="h-4 w-4" aria-hidden="true" />
          {checking ? 'Checking…' : 'Change address'}
        </button>
      </div>
      <p className="mt-2 text-xs text-muted">
        Accepted when it is the same repository: both addresses have the same branches at the same commits. Results, decisions and history are kept, and pushes to
        the new address are analyzed again. Another repository is a new project.
      </p>
      {moved && (
        <p role="status" className="mt-2 text-sm text-success">
          This project now reads <span className="wrap-anywhere">{moved}</span>. Everything recorded about it is kept.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}

/** Yes or no for this project, or as the workspace has it. */
function OwnChoice({ label, says, value, disabled, onChange }: {
  label: string;
  /** What following is, a yes and a no. */
  says: { follow: string; yes: string; no: string };
  value: boolean | null | undefined;
  disabled: boolean;
  onChange: (value: boolean | null) => void;
}) {
  return (
    <label className="mt-2 block max-w-md text-xs text-muted">
      <span className="mb-1 block">{label}</span>
      <select value={value === true ? 'yes' : value === false ? 'no' : 'follow'} disabled={disabled} onChange={(e) => onChange(e.target.value === 'follow' ? null : e.target.value === 'yes')} className={inputClass}>
        <option value="follow">{says.follow}</option>
        <option value="yes">{says.yes}</option>
        <option value="no">{says.no}</option>
      </select>
    </label>
  );
}

/** A change to this project that is saved as it is made, and what refused it. */
function useSaved() {
  const { reload } = useProjects();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(change: () => Promise<unknown>) {
    setSaving(true);
    setError(null);
    try {
      await change();
      reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }
  return { saving, save, refused: error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p> };
}

/** Whether the server keeps this project current by itself, and what it saw when it last looked. */
function StayingCurrent({ canEdit }: { canEdit: boolean }) {
  const project = useCurrentProject();
  const config = useApi(() => getConfig(), []);
  const { saving, save, refused } = useSaved();
  const workspace = config.data?.current;
  return (
    <Section title="Staying current" description={`The server looks at the repository${workspace ? ` every ${plural(workspace.looks_every_minutes, 'minute')}` : ''}, and analyzes it again when it is out of date`}>
      <p className="max-w-prose text-sm text-ink" data-testid="look">
        {!project.staysCurrent
          ? 'It does not look at this project: a person, a schedule or a push asks for its analyses.'
          : project.look
            ? <>{project.look.says} <span className="text-muted" title={formatDateTime(project.look.at)}>Looked at {timeAgo(project.look.at)}.</span></>
            : project.lastAnalysis ? 'It has not looked at this project yet.' : 'It looks at this project from its first analysis on.'}
      </p>
      <OwnChoice
        label="This project"
        says={{ follow: `Follow the workspace${workspace ? ` (${workspace.kept ? 'on' : 'off'})` : ''}`, yes: 'Keep it current', no: 'Leave it to whoever asks' }}
        value={project.keepCurrent}
        disabled={!canEdit || saving}
        onChange={(keepCurrent) => void save(() => setKeepCurrent(project.id, keepCurrent))}
      />
      {refused}
    </Section>
  );
}

/**
 * What of this project may be sent outside, which an admin decides: whether
 * its analyses ask osv.dev about what it installs, and whether a model may
 * read it. Of the lookup the most specific choice wins: this project's, then
 * the repository's own configuration, then the workspace's setting; what an
 * analysis did ask is in its coverage.
 */
function SentOutside() {
  const project = useCurrentProject();
  const { user } = useAuth();
  const config = useApi(() => getConfig(), []);
  const { saving, save, refused } = useSaved();
  const workspace = config.data?.vulnerabilities.lookup_by_default;
  const admin = hasRole(user?.role, 'admin');

  return (
    <Section
      title="What is sent outside"
      description={admin ? undefined : 'Only an admin changes these.'}
    >
      <label className="flex items-start gap-2 text-sm text-ink">
        <input type="checkbox" className="mt-1" disabled={!admin || saving} checked={project.modelReads !== false} onChange={(e) => { const reads = e.target.checked; void save(() => setModelReads(project.id, reads)); }} />
        <span>
          Let the language model read this project
          <span className="block text-xs text-muted">
            {config.data?.reasoning.configured === false ? 'No model is configured on this server, so none reads it today. ' : ''}
            Off, the assistant cannot look into it, its analyses are not explained and no fix of it is written. Its name, its health and what it asks still stand in the
            list of projects, which the assistant reads. What a model wrote until now stays.
          </span>
        </span>
      </label>
      <OwnChoice
        label="Explanations of its analyses"
        says={{ follow: `Follow the workspace${config.data ? ` (${config.data.reasoning.enabled_by_default ? 'on' : 'off'})` : ''}`, yes: 'Explain them', no: 'Explain none, unless an admin asks for it' }}
        value={project.explained}
        disabled={!admin || saving || project.modelReads === false}
        onChange={(explained) => void save(() => setExplained(project.id, explained))}
      />
      <p className="mt-2 max-w-prose text-xs text-muted">
        An explained analysis sends what its open opportunities rest on, with short excerpts of the code, whoever started it: a person, a schedule, a push
        or the server, to keep the project current.
      </p>
      <p className="mt-5 max-w-prose text-xs text-muted">
        An analysis that looks up known vulnerabilities sends the names and versions in the project&apos;s lockfiles to osv.dev, and nothing else. This
        project&apos;s choice wins; when it follows, the repository&apos;s own configuration (<code>vulnerabilities.lookup</code>) decides, then the workspace&apos;s setting.
      </p>
      <OwnChoice
        label="Known vulnerabilities for this project"
        says={{ follow: 'Follow the repository, then the workspace', yes: 'Always ask for this project', no: 'Never ask for this project' }}
        value={project.lookupVulnerabilities}
        disabled={!admin || saving}
        onChange={(lookup) => void save(() => setProjectLookup(project.id, lookup))}
      />
      <p className="mt-2 text-xs text-muted">
        {workspace === undefined ? '' : `The workspace's setting is ${workspace ? 'on' : 'off'}. `}
        Takes effect at the next analysis.
      </p>
      {refused}
    </Section>
  );
}

function DangerZone() {
  const project = useCurrentProject();
  const personal = usePersonal();
  const router = useRouter();
  const { reload } = useProjects();
  const [typed, setTyped] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove(held: Held) {
    // Whatever sent the form, nothing is deleted unless it holds the project's own address
    if (held('confirm', setTyped) !== project.slug) {
      setError(`Type ${project.slug} exactly as it is written to delete this project.`);
      return;
    }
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
    <Section title="Danger zone" className="border-danger/30" description={personal && !isGitUrl(project.repository)
      ? `Deleting the project takes it out of this dashboard. What its analyses and your decisions left is in its folder (${PRODUCT.folder}), and stays there.`
      : 'Deleting the project erases its results, decisions, history, knowledge graph, schedules and their reports for everyone. It cannot be undone.'}>
      <form onSubmit={(e) => sent(e, remove)} className="flex flex-wrap items-end gap-2" aria-label="Delete this project">
        <label className="min-w-[220px] flex-1 text-xs text-muted">
          <span className="mb-1 block">
            Type <strong className="text-ink">{project.slug}</strong> to confirm
          </span>
          <input name="confirm" required value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} className={inputClass} />
        </label>
        <button type="submit" disabled={deleting} className={buttonClass('danger')}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          {deleting ? 'Deleting…' : 'Delete project'}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </Section>
  );
}

/** What people call the project and what is said of it; its address in the dashboard stays, so links to it keep working. */
function About({ canEdit }: { canEdit: boolean }) {
  const project = useCurrentProject();
  const { reload } = useProjects();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [state, setState] = useState<{ saving?: boolean; saved?: boolean; error?: string }>({});
  const unchanged = name.trim() === project.name && description.trim() === project.description;

  async function save(held: Held) {
    const [called, said] = [held('name', setName).trim(), held('description', setDescription).trim()];
    setState({ saving: true });
    try {
      await describeProject(project.id, { name: called, description: said });
      setState({ saved: true });
      reload();
    } catch (err) {
      setState({ error: errorMessage(err) });
    }
  }

  return (
    <Section title="Name" description="What it is called on every page and in every report. Its address in the dashboard stays the same.">
      <form onSubmit={(e) => sent(e, save)} className="space-y-3" aria-label="Name this project">
        <div className="grid gap-3 @3xl/page:grid-cols-2">
          <label className="text-xs text-muted">
            <span className="mb-1 block">Name</span>
            <input name="name" value={name} onChange={(e) => { setName(e.target.value); setState({}); }} required maxLength={200} disabled={!canEdit} autoComplete="off" className={inputClass} />
          </label>
          <label className="text-xs text-muted">
            <span className="mb-1 block">Description (optional)</span>
            <input name="description" value={description} onChange={(e) => { setDescription(e.target.value); setState({}); }} maxLength={2000} disabled={!canEdit} autoComplete="off" className={inputClass} />
          </label>
        </div>
        {canEdit
          ? <button type="submit" disabled={state.saving || unchanged} className={buttonClass('secondary')}>{state.saving ? 'Saving…' : 'Save'}</button>
          : <p className="text-xs text-muted">An analyst or admin changes it.</p>}
        {state.saved && unchanged && <p role="status" className="text-sm text-success">Saved.</p>}
        {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      </form>
    </Section>
  );
}

export default function ProjectSettingsPage() {
  const project = useCurrentProject();
  const { user } = useAuth();
  const schedules = useApi(() => getSchedules(), []);

  return (
    <Page title="Project settings" subtitle="What it is called, which repository and branch it reads, and when">
      <About canEdit={hasRole(user?.role, 'analyst')} />

      <Section title="Repository">
        <dl className="grid gap-x-8 gap-y-2 text-sm @3xl/page:grid-cols-2">
          {([
            ['Repository', project.repository],
            ['Branch', project.branch ?? "The repository's default branch"],
            ['Written in', project.language ? [humanize(project.language), ...(project.frameworks ?? [])].join(', ') : 'Known after its first analysis'],
            ['Address in the dashboard', `/projects/${project.slug}`],
            ['Added', formatDateTime(project.createdAt)],
          ] as Array<[string, string]>).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-line py-1.5">
              <dt className="text-muted">{k}</dt>
              <dd className="wrap-anywhere text-right text-ink">{v}</dd>
            </div>
          ))}
        </dl>
        {hasRole(user?.role, 'admin') && <RepositoryAddress />}
      </Section>

      <StayingCurrent canEdit={hasRole(user?.role, 'analyst')} />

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
              <p className="text-sm text-muted">No schedule names this project.</p>
            ) : (
              <ul className="divide-y divide-line">
                {mine.map((s) => (
                  <li key={s.id} className="flex flex-wrap justify-between gap-2 py-2.5 text-sm">
                    <span className="text-ink">
                      {s.name} · <code>{s.schedule}</code> UTC · {s.status}
                    </span>
                    <span className="text-xs text-muted">{s.nextRunAt ? `next ${formatDateTime(s.nextRunAt)}` : 'not scheduled'}</span>
                  </li>
                ))}
              </ul>
            );
          }}
        </DataView>
        <p className="mt-3 text-xs text-muted">
          All schedules, for every project: <Link href="/scheduling" className="text-link">Schedules</Link>.
        </p>
      </Section>

      <SentOutside />

      {hasRole(user?.role, 'admin') && <DangerZone />}
    </Page>
  );
}
