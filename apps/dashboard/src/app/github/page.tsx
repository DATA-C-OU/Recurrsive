'use client';

/**
 * GitHub (admin): what the product does in each project's repository on GitHub
 * or GitHub Enterprise. One token per host, sent once and never shown again;
 * for each project, a switch for its opportunities worked as issues and one
 * for proven fixes opened as pull requests. Turning issues on brings the
 * tracker to the record at once (the counts say what that does before it is
 * done), and the last call that failed is shown on its project until one works.
 */

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { Page, Section, inputClass } from '@/components/page';
import { ConfirmButton } from '@/components/confirm-button';
import { DataView, EmptyState } from '@/components/data-state';
import { Switch } from '@/components/switch';
import { useLiveApi } from '@/hooks/useApi';
import { deleteGitHubToken, getGitHub, setGitHubToken, turnOnGitHub, type GitHubConnection, type GitHubProject } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { formatDateTime, plural } from '@/lib/format';
import { PRODUCT } from '@/lib/product';
import { sent, type Held } from '@/lib/sent';

type Result = { ok: boolean; message: string } | null;

function Feedback({ result }: { result: Result }) {
  if (!result) return null;
  return (
    <p role={result.ok ? 'status' : 'alert'} className={`mt-2 text-sm ${result.ok ? 'text-success' : 'text-danger'}`}>
      {result.message}
    </p>
  );
}

function TokensSection({ data, onChanged }: { data: GitHubConnection; onChanged: () => void }) {
  const [host, setHost] = useState('github.com');
  const [token, setToken] = useState('');
  const [apiUrl, setApiUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Result>(null);

  async function save(held: Held) {
    const [where, secret, api] = [held('host', setHost), held('token', setToken), held('apiUrl', setApiUrl)];
    setSaving(true);
    setResult(null);
    try {
      // Accept a pasted address (https://github.com/org/repo): only its host is used
      const h = where.trim().replace(/^[a-z]+:\/\//i, '').split('/')[0] ?? '';
      const saved = await setGitHubToken(h, secret, api.trim() || undefined);
      setToken('');
      setApiUrl('');
      setResult({ ok: true, message: `Token saved for ${saved.host}. It is stored encrypted and cannot be shown again.` });
      onChanged();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  async function remove(h: string) {
    setResult(null);
    try {
      await deleteGitHubToken(h);
      onChanged();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  return (
    <Section
      id="tokens"
      title="Tokens"
      description="One per GitHub host, for every project on it. Make a fine-grained token limited to those repositories, with only what you turn on below: Issues (read and write) for issues, Contents and Pull requests (read and write) for pull requests. What it does appears as its owner's. It is not the read-only token Repository access uses to clone."
    >
      <form onSubmit={(e) => sent(e, save)} className="grid gap-2 @3xl/page:grid-cols-4 @3xl/page:items-end" aria-label="Save a GitHub token">
        <label className="text-xs text-muted">
          <span className="mb-1 block">Host</span>
          <input name="host" required value={host} onChange={(e) => setHost(e.target.value)} className={inputClass} placeholder="github.com" />
        </label>
        <label className="text-xs text-muted">
          <span className="mb-1 block">Token</span>
          <input name="token" required type="password" value={token} onChange={(e) => setToken(e.target.value)} className={inputClass} autoComplete="new-password" minLength={8} />
        </label>
        <label className="text-xs text-muted">
          <span className="mb-1 block">API address (GitHub Enterprise, optional)</span>
          <input name="apiUrl" type="url" value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} className={inputClass} placeholder="https://host/api/v3" autoComplete="off" />
        </label>
        <button type="submit" disabled={saving} className={buttonClass('primary')}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {saving ? 'Saving…' : 'Save token'}
        </button>
      </form>
      <Feedback result={result} />
      {data.hosts.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No token yet.</p>
      ) : (
        <ul className="mt-4 divide-y divide-line">
          {data.hosts.map((h) => (
            <li key={h.host} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
              <span className="min-w-0 break-words text-ink">
                <KeyRound className="mr-2 inline h-4 w-4 text-muted" aria-hidden="true" />
                {h.host}{' '}
                <span className="text-xs text-muted">
                  through {h.api_url} · saved {formatDateTime(h.created_at)} by {h.created_by}
                </span>
              </span>
              <ConfirmButton
                label={`Remove the token for ${h.host}`}
                consequence="Until one is saved again, no issue on this host is kept in step and no pull request is opened. What is there stays as it is."
                confirm="Remove token"
                keep="Keep"
                onConfirm={() => remove(h.host)}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </ConfirmButton>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** What turning issues on would do now, in words, or nothing when the tracker would not change. */
function pendingText({ to_open: opens, to_close: closes }: Pick<GitHubProject['issues'], 'to_open' | 'to_close'>): string | null {
  const parts = [
    opens > 0 ? `opens or reopens ${plural(opens, 'issue')}` : null,
    closes > 0 ? `closes ${plural(closes, 'issue')}` : null,
  ].filter((x): x is string => x !== null);
  return parts.length > 0 ? `Turning it on ${parts.join(' and ')} for decisions already made.` : null;
}

/** One thing that is turned on or off for a project, with what is to be said of it. */
function Use({ name, label, on, disabled, saving, onChange, children }: { name: string; label: string; on: boolean; disabled: boolean; saving: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1 text-xs text-muted">
        <p className="text-sm text-ink">{name}</p>
        {children}
      </div>
      <Switch checked={on} onChange={onChange} label={label} disabled={disabled} saving={saving} />
    </div>
  );
}

const since = ({ since: at, by }: { since: string | null; by: string | null }): string => `Since ${formatDateTime(at)} by ${by}`;

function Issues({ of: its }: { of: GitHubProject['issues'] }) {
  const pending = its.on ? null : pendingText(its);
  return (
    <>
      <p>{its.on ? `${since(its)} · ${plural(its.open, 'open issue')}, ${its.closed} closed` : 'What is accepted is opened as an issue, and closed when an analysis verifies the fix.'}</p>
      {pending && <p className="mt-1">{pending}</p>}
      {its.withheld > 0 && (
        <p className="mt-1 text-warning" data-testid="withheld">
          {its.public
            ? `Public repository: ${plural(its.withheld, 'security or privacy opportunity is', 'security or privacy opportunities are')} not opened as issues, where anyone could read them before the fix. Report them privately, as a security advisory.`
            : `${plural(its.withheld, 'security or privacy opportunity is', 'security or privacy opportunities are')} opened as issues only if the repository is private; its visibility is read when issues are turned on.`}
        </p>
      )}
      {its.last_error && <p role="alert" className="mt-1 break-words text-danger">The last call to the tracker failed ({formatDateTime(its.last_error.at)}): {its.last_error.message}</p>}
    </>
  );
}

function ProjectRow({ project: p, hasToken, onChanged }: { project: GitHubProject; hasToken: boolean; onChanged: () => void }) {
  const [saving, setSaving] = useState<'issues' | 'pull_requests' | null>(null);
  const [result, setResult] = useState<Result>(null);
  const isReachable = p.repository !== null && hasToken;

  async function turn(what: 'issues' | 'pull_requests', on: boolean) {
    setSaving(what);
    setResult(null);
    try {
      const r = await turnOnGitHub(p.project_id, { [what]: on });
      setResult(
        what === 'pull_requests' ? { ok: true, message: on ? `Analysts can open proven fixes as pull requests on ${r.repository}.` : 'No pull request is opened from now on. Those that were stay as they are.' }
          : !on ? { ok: true, message: 'Issues are no longer kept in step. They stay in the tracker as they are.' }
            : r.error ? { ok: false, message: `Working in ${r.repository}'s issues, but they could not be brought up to date: ${r.error}` }
              : { ok: true, message: `Working in ${r.repository}'s issues${r.changed ? `: ${plural(r.changed, 'issue')} brought up to date` : ''}.` },
      );
      onChanged();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setSaving(null);
    }
  }

  return (
    <li className="py-4" data-testid={`github-${p.slug}`}>
      <Link href={`/projects/${encodeURIComponent(p.slug)}/opportunities`} className="text-sm font-medium text-ink hover:underline">
        {p.project}
      </Link>
      <p className="break-words text-xs text-muted">{p.repository ? `${p.host}/${p.repository}` : 'Not a repository on a GitHub host: only GitHub and GitHub Enterprise are supported.'}</p>
      {p.repository !== null && (
        <div className="mt-3 grid gap-x-8 gap-y-3 @3xl/page:grid-cols-2">
          <Use name="Issues" label={`Work ${p.project}'s opportunities as issues`} on={p.issues.on} disabled={!p.issues.on && !isReachable} saving={saving === 'issues'} onChange={(on) => void turn('issues', on)}>
            <Issues of={p.issues} />
          </Use>
          <Use name="Pull requests" label={`Let ${p.project}'s proven fixes be opened as pull requests`} on={p.pull_requests.on} disabled={!p.pull_requests.on && !isReachable} saving={saving === 'pull_requests'} onChange={(on) => void turn('pull_requests', on)}>
            <p>{p.pull_requests.on ? since(p.pull_requests) : 'A fix the rules proved gets a button that opens it. Nothing is opened by itself, and nothing is merged.'}</p>
          </Use>
        </div>
      )}
      <Feedback result={result} />
    </li>
  );
}

/** What a host's projects wait for, once for all of them. */
function HostsWithoutToken({ data }: { data: GitHubConnection }) {
  const saved = new Set(data.hosts.map((h) => h.host));
  const waiting = new Map<string, number>();
  for (const p of data.projects) if (p.repository && p.host && !saved.has(p.host)) waiting.set(p.host, (waiting.get(p.host) ?? 0) + 1);
  return [...waiting].map(([host, projects]) => (
    <p key={host} className="mb-2 text-sm text-ink" data-testid="needs-token">
      Save a token for {host} above first: {projects === 1 ? 'its project waits' : `its ${plural(projects, 'project')} wait`} for it.
    </p>
  ));
}

function ProjectsSection({ data, onChanged }: { data: GitHubConnection; onChanged: () => void }) {
  const hosts = new Set(data.hosts.map((h) => h.host));
  return (
    <Section
      id="projects"
      title="Projects"
      description="Issues follow the opportunities, not the other way around: closing one by hand decides nothing. A pull request is opened by a person who presses for it, on a branch of its own. Nothing about security or privacy is opened on a public repository."
    >
      {data.projects.length === 0 ? (
        <EmptyState
          title="No projects yet"
          description={`Analyze a repository first; what ${PRODUCT.name} does in it is turned on here.`}
          action={
            <Link href="/" className={buttonClass('primary', 'sm')}>
              Go to projects
            </Link>
          }
        />
      ) : (
        <>
        <HostsWithoutToken data={data} />
        <ul className="divide-y divide-line">
          {data.projects.map((p) => (
            <ProjectRow key={p.project_id} project={p} hasToken={p.host !== null && hosts.has(p.host)} onChanged={onChanged} />
          ))}
        </ul>
        </>
      )}
    </Section>
  );
}

export default function GitHubPage() {
  const connection = useLiveApi(() => getGitHub(), []);
  return (
    <Page
      title="GitHub"
      subtitle="Work where the team already works: opportunities as issues of the project's own repository, and proven fixes opened as pull requests. Admins only: a token here can write to repositories."
    >
      <DataView state={connection} loadingLabel="Loading GitHub…">
        {(data) => (
          <>
            <TokensSection data={data} onChanged={connection.reload} />
            <ProjectsSection data={data} onChanged={connection.reload} />
          </>
        )}
      </DataView>
    </Page>
  );
}
