'use client';

/**
 * Issue tracking (admin): each project's opportunities worked in its
 * repository's own issue tracker (GitHub or GitHub Enterprise), kept true by
 * Recurrsive. One token per host, sent once and never shown again; one switch
 * per project. Turning a project on brings its tracker to the record at once
 * (the counts say what that does before it is done), and the last call that
 * failed is shown on its project until one works.
 */

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { Page, Section, inputClass } from '@/components/page';
import { ConfirmButton } from '@/components/confirm-button';
import { DataView, EmptyState } from '@/components/data-state';
import { Switch } from '@/components/switch';
import { useLiveApi } from '@/hooks/useApi';
import {
  deleteIssueToken,
  getIssueConnections,
  setIssueToken,
  setIssueTracking,
  type IssueConnections,
  type IssueTrackingProject,
} from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { formatDateTime, plural } from '@/lib/format';

type Result = { ok: boolean; message: string } | null;

function Feedback({ result }: { result: Result }) {
  if (!result) return null;
  return (
    <p role={result.ok ? 'status' : 'alert'} className={`mt-2 text-sm ${result.ok ? 'text-success' : 'text-danger'}`}>
      {result.message}
    </p>
  );
}

function TokensSection({ data, onChanged }: { data: IssueConnections; onChanged: () => void }) {
  const [host, setHost] = useState('github.com');
  const [token, setToken] = useState('');
  const [apiUrl, setApiUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Result>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setResult(null);
    try {
      // Accept a pasted address (https://github.com/org/repo): only its host is used
      const h = host.trim().replace(/^[a-z]+:\/\//i, '').split('/')[0] ?? '';
      const saved = await setIssueToken(h, token, apiUrl.trim() || undefined);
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
      await deleteIssueToken(h);
      onChanged();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  return (
    <Section
      id="tokens"
      title="Tokens"
      description="One per GitHub host, used for every tracked project on it. Use a fine-grained token limited to the tracked repositories with Issues: read and write and nothing else: issues and comments appear as the token's owner. It is not the read-only token Repository access uses to clone."
    >
      <form onSubmit={save} className="grid gap-2 @3xl/page:grid-cols-4 @3xl/page:items-end" aria-label="Save an issues token">
        <label className="text-xs text-muted">
          <span className="mb-1 block">Host</span>
          <input required value={host} onChange={(e) => setHost(e.target.value)} className={inputClass} placeholder="github.com" />
        </label>
        <label className="text-xs text-muted">
          <span className="mb-1 block">Token</span>
          <input required type="password" value={token} onChange={(e) => setToken(e.target.value)} className={inputClass} autoComplete="new-password" minLength={8} />
        </label>
        <label className="text-xs text-muted">
          <span className="mb-1 block">API address (GitHub Enterprise, optional)</span>
          <input type="url" value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} className={inputClass} placeholder="https://host/api/v3" autoComplete="off" />
        </label>
        <button type="submit" disabled={saving || !host.trim() || token.length < 8} className={buttonClass('primary')}>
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
                label={`Remove the issues token for ${h.host}`}
                consequence="Tracked projects on this host are no longer kept in step until a token is saved again; their issues stay as they are."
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

/** What turning tracking on would do now, in words, or nothing when the tracker would not change. */
function pendingText(p: Pick<IssueTrackingProject, 'to_open' | 'to_close'>): string | null {
  const parts = [
    p.to_open > 0 ? `opens or reopens ${plural(p.to_open, 'issue')}` : null,
    p.to_close > 0 ? `closes ${plural(p.to_close, 'issue')}` : null,
  ].filter((x): x is string => x !== null);
  return parts.length > 0 ? `Turning it on ${parts.join(' and ')} for decisions already made.` : null;
}

function ProjectRow({ project: p, hasToken, onChanged }: { project: IssueTrackingProject; hasToken: boolean; onChanged: () => void }) {
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const trackable = p.repository !== null && hasToken;

  async function toggle(enabled: boolean) {
    setSaving(true);
    setResult(null);
    try {
      const r = await setIssueTracking(p.project_id, enabled);
      if (!enabled) setResult({ ok: true, message: 'Tracking stopped. Its issues stay in the tracker as they are.' });
      else if (r.error) setResult({ ok: false, message: `Tracking ${r.repository}, but the tracker could not be brought up to date: ${r.error}` });
      else setResult({ ok: true, message: `Tracking ${r.repository}${r.changed ? `: ${plural(r.changed, 'issue')} brought up to date` : ''}.` });
      onChanged();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  const pending = p.tracked ? null : pendingText(p);
  return (
    <li className="py-3" data-testid={`tracking-${p.slug}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 text-sm">
          <Link href={`/projects/${encodeURIComponent(p.slug)}/opportunities`} className="font-medium text-ink hover:underline">
            {p.project}
          </Link>
          <p className="break-words text-xs text-muted">
            {p.repository ? `${p.host}/${p.repository}` : 'Not a repository on a GitHub host: only GitHub and GitHub Enterprise issues are supported.'}
          </p>
          {p.tracked && (
            <p className="mt-1 text-xs text-muted">
              Since {formatDateTime(p.enabled_at)} by {p.enabled_by} · {plural(p.open_issues, 'open issue')}, {p.closed_issues} closed
            </p>
          )}
          {pending && <p className="mt-1 text-xs text-muted">{pending}</p>}
          {p.withheld > 0 && (
            <p className="mt-1 text-xs text-warning" data-testid="withheld">
              {p.public
                ? `Public repository: ${plural(p.withheld, 'security or privacy opportunity is', 'security or privacy opportunities are')} not opened as issues, where anyone could read them before the fix. Report them privately, as a security advisory.`
                : `${plural(p.withheld, 'security or privacy opportunity is', 'security or privacy opportunities are')} opened as issues only if the repository is private; its visibility is read when tracking is turned on.`}
            </p>
          )}
          {p.last_error && (
            <p role="alert" className="mt-1 break-words text-xs text-danger">
              The last call to the tracker failed ({formatDateTime(p.last_error.at)}): {p.last_error.message}
            </p>
          )}
        </div>
        <Switch
          checked={p.tracked}
          onChange={(next) => void toggle(next)}
          label={`Track ${p.project}'s opportunities as issues`}
          disabled={!p.tracked && !trackable}
          saving={saving}
        />
      </div>
      <Feedback result={result} />
    </li>
  );
}

/** What a host's projects wait for, once for all of them. */
function HostsWithoutToken({ data }: { data: IssueConnections }) {
  const saved = new Set(data.hosts.map((h) => h.host));
  const waiting = new Map<string, number>();
  for (const p of data.projects) if (p.repository && p.host && !p.tracked && !saved.has(p.host)) waiting.set(p.host, (waiting.get(p.host) ?? 0) + 1);
  return [...waiting].map(([host, projects]) => (
    <p key={host} className="mb-2 text-sm text-ink" data-testid="needs-token">
      Save a token for {host} above first: {projects === 1 ? 'its project' : `its ${plural(projects, 'project')}`} can be tracked then.
    </p>
  ));
}

function ProjectsSection({ data, onChanged }: { data: IssueConnections; onChanged: () => void }) {
  const hosts = new Set(data.hosts.map((h) => h.host));
  return (
    <Section
      id="projects"
      title="Projects"
      description="Turned on, a project's opportunities are kept in its repository's issues: opened when accepted, closed with the evidence when an analysis verifies the fix, reopened if it comes back, closed as not planned when set aside. Closing an issue by hand does not change the opportunity. Security and privacy opportunities are never opened on a public repository."
    >
      {data.projects.length === 0 ? (
        <EmptyState
          title="No projects yet"
          description="Analyze a repository first; its opportunities can then be tracked in its issues."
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

export default function IssueTrackingPage() {
  const connections = useLiveApi(() => getIssueConnections(), []);
  return (
    <Page
      title="Issue tracking"
      subtitle="Work each project's opportunities where the team already works: its repository's issues on GitHub or GitHub Enterprise. Recurrsive's record stays the truth and each issue mirrors it. Admins only: a token here can write to repositories."
    >
      <DataView state={connections} loadingLabel="Loading issue tracking…">
        {(data) => (
          <>
            <TokensSection data={data} onChanged={connections.reload} />
            <ProjectsSection data={data} onChanged={connections.reload} />
          </>
        )}
      </DataView>
    </Page>
  );
}
