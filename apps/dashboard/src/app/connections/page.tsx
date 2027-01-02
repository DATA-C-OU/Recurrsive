'use client';

/**
 * Issues and pull requests (admin): what the product does where a team works,
 * in GitHub, GitLab, Bitbucket, Azure DevOps, Jira or Linear. An account in
 * each, whose token is proven as it is given and never shown again; for each
 * project, a switch for its opportunities worked as issues, with where they
 * go, and one for proven fixes opened for review. Turning issues on brings the tracker to the record
 * at once (the counts say what that does before it is done), and the last
 * call that failed is shown on its project until one works.
 */

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Check, KeyRound, Trash2 } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { Choices } from '@/components/choices';
import { ConfirmButton } from '@/components/confirm-button';
import { DataView, EmptyState } from '@/components/data-state';
import { Feedback, type Result } from '@/components/feedback';
import { More } from '@/components/opens';
import { Page, Section, inputClass } from '@/components/page';
import { Switch } from '@/components/switch';
import { useApi, useLiveApi } from '@/hooks/useApi';
import { connectAccount, disconnectAccount, getConnections, getPlaces, turnOnFor, type ConnectedProject, type Connections, type Place, type TeamAccount, type TeamSystem } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { formatDateTime, plural } from '@/lib/format';
import { PRODUCT } from '@/lib/product';
import { sent, type Held } from '@/lib/sent';

// ── Accounts ─────────────────────────────────────────────────────────────

/** The hosts projects are on that nobody connected yet, with how many wait for each. */
function waitingFor({ accounts, projects }: Connections): Array<{ system: string; host: string; projects: number }> {
  const waiting = new Map<string, { system: string; host: string; projects: number }>();
  for (const { repository: its } of projects) {
    if (!its || accounts.some((a) => a.host === its.host)) continue;
    const before = waiting.get(its.host);
    waiting.set(its.host, { system: its.system, host: its.host, projects: (before?.projects ?? 0) + 1 });
  }
  return [...waiting.values()];
}

/** What a token of a system may do, for what it is used for. */
const needsOf = ({ needs, calls }: TeamSystem): string[] => [
  ...(needs.issues ? [`For issues: ${needs.issues}.`] : []),
  ...(needs.pull_requests ? [`For ${calls}s: ${needs.pull_requests}.`] : []),
];

/** Where somebody means, of what they typed or pasted (https://github.com/org/app): as much of it as a host of the system is written with. */
const hostIn = ({ example, home }: TeamSystem, typed: string): string =>
  typed.trim().replace(/^[a-z]+:\/\//i, '').split('/').slice(0, (example ?? home ?? '').split('/').length).join('/');

/** Which system, and the token to work in it with. */
function ConnectForm({ data, onConnected }: { data: Connections; onConnected: (account: TeamAccount) => void }) {
  const [first] = waitingFor(data);
  const [id, setId] = useState(first?.system ?? data.systems[0]?.id ?? '');
  const system = data.systems.find((s) => s.id === id);
  const usual = (of: TeamSystem | undefined): string => (first?.system === of?.id && first ? first.host : of?.home ?? '');
  const [host, setHost] = useState(usual(system));
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [apiUrl, setApiUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(held: Held) {
    if (!system) return;
    const where = hostIn(system, held('host', setHost)) || usual(system);
    const [secret, as, api] = [held('token', setToken).trim(), held('email', setEmail).trim(), held('apiUrl', setApiUrl).trim()];
    setSaving(true);
    setError(null);
    try {
      const account = await connectAccount({ system: system.id, host: where, token: secret, ...(as ? { email: as } : {}), ...(api ? { api_url: api } : {}) });
      setToken('');
      setApiUrl('');
      onConnected(account);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (!system) return null;
  // Where a token is made may be on the host itself: nowhere until it is given
  const on = hostIn(system, host) || system.home;
  const tokenPage = on === null && system.token_page.includes('{host}') ? null : system.token_page.replace('{host}', on ?? '');
  return (
    <form onSubmit={(e) => sent(e, save)} className="space-y-4" aria-label="Connect a system">
      <Choices legend="Where" name="system" value={id} options={data.systems} onChange={(to) => { setId(to); setHost(usual(data.systems.find((s) => s.id === to))); setError(null); }} />
      <div className="grid max-w-3xl gap-3 @3xl/page:grid-cols-2">
        {!system.is_one_host && (
          <label className="block text-xs text-muted">
            <span className="mb-1 block">Host</span>
            <input name="host" required value={host} onChange={(e) => setHost(e.target.value)} className={inputClass} placeholder={system.example ?? system.home ?? undefined} autoComplete="off" spellCheck={false} />
          </label>
        )}
        {system.asks_email && (
          <label className="block text-xs text-muted">
            <span className="mb-1 block">E-mail address of the account</span>
            <input name="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} autoComplete="off" />
          </label>
        )}
        <label className="block text-xs text-muted">
          <span className="mb-1 block">Token</span>
          <input name="token" type="password" required minLength={8} value={token} onChange={(e) => setToken(e.target.value)} className={inputClass} autoComplete="new-password" />
        </label>
      </div>
      <div className="max-w-3xl space-y-1 text-xs text-muted">
        <p>{tokenPage ? <a href={tokenPage} target="_blank" rel="noopener noreferrer" className="text-link">Make a token on {system.name}</a> : `A token is made on ${system.name}`}. What is done with it appears as its owner&apos;s, so an account made for this is clearest.</p>
        {needsOf(system).map((need) => <p key={need}>{need}</p>)}
        {system.home !== null && !system.is_one_host && (
          <More summary="Its API is at another address" className="pt-1">
            <label className="block max-w-md text-xs text-muted">
              <span className="mb-1 block">Address of its API</span>
              <input name="apiUrl" type="url" value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} className={inputClass} placeholder={`https://${system.home}/api`} autoComplete="off" />
            </label>
          </More>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <button type="submit" disabled={saving} className={buttonClass('primary')}>
        <Check className="h-4 w-4" aria-hidden="true" />
        {saving ? `Asking ${system.name}…` : 'Check and save'}
      </button>
    </form>
  );
}

function AccountsSection({ data, onChanged }: { data: Connections; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const nameOf = (id: string): string => data.systems.find((s) => s.id === id)?.name ?? id;
  const waiting = waitingFor(data);
  // The form is there where something waits for it, until an account was just saved: then it is asked for
  const isAsking = adding || (!result?.ok && (data.accounts.length === 0 || waiting.length > 0));

  async function remove(account: TeamAccount) {
    setResult(null);
    try {
      await disconnectAccount(account);
      onChanged();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  const connected = (account: TeamAccount) => {
    setAdding(false);
    setResult({ ok: true, message: `${nameOf(account.system)} takes the token, as ${account.acts_as}. It is stored encrypted and cannot be shown again.` });
    onChanged();
  };

  return (
    <Section id="accounts" title="Accounts" description="One for each system your team works in, for every project there. It is not the read-only token Repository access clones with.">
      <div className="space-y-4">
        {data.accounts.length > 0 && (
          <ul className="divide-y divide-line">
            {data.accounts.map((a) => (
              <li key={`${a.system} ${a.host}`} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0 break-words text-ink">
                  <KeyRound className="mr-2 inline h-4 w-4 text-muted" aria-hidden="true" />
                  <strong className="font-medium">{nameOf(a.system)}</strong> at {a.host}, as {a.acts_as}{' '}
                  <span className="text-xs text-muted">saved {formatDateTime(a.created_at)} by {a.created_by}</span>
                </span>
                <ConfirmButton
                  label={`Remove the token for ${a.host}`}
                  consequence="Until one is saved again, no issue there is kept in step and nothing is opened for review. What is there stays as it is."
                  confirm="Remove token"
                  keep="Keep"
                  onConfirm={() => remove(a)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </ConfirmButton>
              </li>
            ))}
          </ul>
        )}
        {waiting.map((w) => (
          <p key={w.host} className="text-sm text-ink" data-testid="needs-account">
            {w.projects === 1 ? 'One project is' : `${plural(w.projects, 'project')} are`} on {w.host}, which is not connected yet.
          </p>
        ))}
        <Feedback result={result} />
        {isAsking
          ? <ConnectForm data={data} onConnected={connected} />
          : <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => { setResult(null); setAdding(true); }}>Connect another</button>}
      </div>
    </Section>
  );
}

// ── Projects ─────────────────────────────────────────────────────────────

/** What turning issues on would do now, in words, or nothing when the tracker would not change. */
function pendingText({ to_open: opens, to_close: closes }: Pick<ConnectedProject['issues'], 'to_open' | 'to_close'>): string | null {
  const parts = [
    opens > 0 ? `opens or reopens ${plural(opens, 'issue')}` : null,
    closes > 0 ? `closes ${plural(closes, 'issue')}` : null,
  ].filter((x): x is string => x !== null);
  return parts.length > 0 ? `Turning it on ${parts.join(' and ')} for decisions already made.` : null;
}

/** One thing that is turned on or off for a project, with what is to be said of it, and below both, in their whole width, what else is chosen. */
function Use({ name, label, on, disabled, saving, onChange, children, below }: { name: string; label: string; on: boolean; disabled: boolean; saving: boolean; onChange: (on: boolean) => void; children: ReactNode; below?: ReactNode }) {
  return (
    <div className="min-w-0 text-xs text-muted">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-ink">{name}</p>
          {children}
        </div>
        <Switch checked={on} onChange={onChange} label={label} disabled={disabled} saving={saving} />
      </div>
      {below}
    </div>
  );
}

const since = ({ since: at, by }: { since: string | null; by: string | null }): string => `Since ${formatDateTime(at)} by ${by}`;

function Issues({ of: its, instead }: { of: ConnectedProject['issues']; instead: string | null }) {
  const pending = its.on ? null : pendingText(its);
  return (
    <>
      <p>{instead ?? (its.on ? `${since(its)} · ${plural(its.open, 'open issue')}, ${its.closed} closed` : 'What is accepted is opened as an issue, and closed when an analysis verifies the fix.')}</p>
      {pending && <p className="mt-1">{pending}</p>}
      {its.withheld > 0 && (
        <p className="mt-1 text-warning" data-testid="withheld">
          {its.public
            ? `Anyone can read ${its.place?.name ?? 'it'}: ${plural(its.withheld, 'security or privacy opportunity is', 'security or privacy opportunities are')} not opened as issues there, where anyone could read them before the fix. Report them privately, as a security advisory.`
            : `${plural(its.withheld, 'security or privacy opportunity is', 'security or privacy opportunities are')} opened as issues only where strangers cannot read them; that is asked when issues are turned on.`}
        </p>
      )}
      {its.last_error && <p role="alert" className="mt-1 break-words text-danger">The last call to the tracker failed ({formatDateTime(its.last_error.at)}): {its.last_error.message}</p>}
    </>
  );
}

const keyOf = ({ system, host, at }: Place): string => `${system} ${host} ${at}`;

/** Where a project's issues go, where there is more than one place they could. */
function WhereTo({ project: { project, issues }, places, nameOf, disabled, onChoose }: { project: ConnectedProject; places: readonly Place[]; nameOf: (system: string) => string; disabled: boolean; onChoose: (place: Place) => void }) {
  const own = issues.own && !places.some((p) => keyOf(p) === keyOf(issues.own!)) ? [issues.own] : [];
  const all = [...own, ...places];
  const now = issues.place;
  // One it goes to, of an account that is gone or a place that was closed: still said
  const shown = now && !all.some((p) => keyOf(p) === keyOf(now)) ? [now, ...all] : all;
  if (places.length === 0) return null;
  return (
    <label className="mt-2 flex flex-wrap items-center gap-2">
      <span>In</span>
      <select aria-label={`Where ${project}'s issues go`} value={now ? keyOf(now) : ''} disabled={disabled} onChange={(e) => { const to = shown.find((p) => keyOf(p) === e.target.value); if (to) onChoose(to); }} className={`${inputClass} min-w-0 max-w-full flex-1 basis-48`}>
        {!now && <option value="">Choose where</option>}
        {shown.map((p) => <option key={keyOf(p)} value={keyOf(p)}>{nameOf(p.system)}: {p.name}</option>)}
      </select>
    </label>
  );
}

function ProjectRow({ project: p, data, places, onChanged }: { project: ConnectedProject; data: Connections; places: readonly Place[]; onChanged: () => void }) {
  const [saving, setSaving] = useState<'issues' | 'pull_requests' | null>(null);
  const [chosen, setChosen] = useState<Place | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const nameOf = (id: string): string => data.systems.find((s) => s.id === id)?.name ?? id;
  const isConnected = (place: Place | null): boolean => place !== null && data.accounts.some((a) => a.system === place.system && a.host === place.host);
  const where = chosen ?? p.issues.place;
  const calls = data.systems.find((s) => s.id === p.repository?.system)?.calls;
  // A system that only keeps code: its projects' issues go to one of the others
  const beside = new Intl.ListFormat('en', { type: 'disjunction' }).format(data.systems.filter((s) => s.has_places).map((s) => s.name));
  const instead = p.repository && !p.issues.place && places.length === 0 ? `${nameOf(p.repository.system)} keeps none: connect ${beside}, and choose where they go.` : null;

  async function turn(what: 'issues' | 'pull_requests', body: Parameters<typeof turnOnFor>[1]) {
    setSaving(what);
    setResult(null);
    try {
      const r = await turnOnFor(p.project_id, body);
      const place = r.issues.place ? `${nameOf(r.issues.place.system)}, ${r.issues.place.name}` : '';
      setResult(
        what === 'pull_requests' ? { ok: true, message: body.pull_requests ? `Analysts can open proven fixes as ${calls}s on ${p.repository?.name}.` : `No ${calls} is opened from now on. Those that were stay as they are.` }
          : body.issues === false ? { ok: true, message: 'Issues are no longer kept in step. They stay in the tracker as they are.' }
            : r.error ? { ok: false, message: `Issues go to ${place}, but they could not be brought up to date: ${r.error}` }
              : { ok: true, message: `Issues go to ${place}${r.changed ? `: ${plural(r.changed, 'issue')} brought up to date` : ''}.` },
      );
      setChosen(null);
      onChanged();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setSaving(null);
    }
  }

  const issuesTo = (place: Place | null) => turn('issues', place ? { issues_in: { system: place.system, host: place.host, at: place.at } } : { issues: true });

  return (
    <li className="py-4" data-testid={`connected-${p.slug}`}>
      <Link href={`/projects/${encodeURIComponent(p.slug)}/opportunities`} className="text-sm font-medium text-ink hover:underline">
        {p.project}
      </Link>
      <p className="break-words text-xs text-muted">{p.repository ? `${p.repository.host}/${p.repository.name}` : `${p.address}: on no system connected here${places.length > 0 ? '. Its issues can go to one that is.' : ', so nothing can be turned on for it.'}`}</p>
      {(p.repository !== null || places.length > 0) && (
        <div className="mt-3 grid gap-x-8 gap-y-3 @3xl/page:grid-cols-2">
          {/* While they are on, another place is where the next ones go; before, it is where turning them on sends them */}
          <Use
            name="Issues" label={`Work ${p.project}'s opportunities as issues`} on={p.issues.on} disabled={!p.issues.on && !isConnected(where)} saving={saving === 'issues'} onChange={(on) => void (on ? issuesTo(chosen) : turn('issues', { issues: false }))}
            below={<WhereTo project={chosen ? { ...p, issues: { ...p.issues, place: chosen } } : p} places={places} nameOf={nameOf} disabled={saving !== null} onChoose={(to) => (p.issues.on ? void issuesTo(to) : setChosen(to))} />}
          >
            <Issues of={p.issues} instead={instead} />
          </Use>
          {calls && p.repository && (
            <Use name={`${calls[0]!.toUpperCase()}${calls.slice(1)}s`} label={`Let ${p.project}'s proven fixes be opened as ${calls}s`} on={p.pull_requests.on} disabled={!p.pull_requests.on && !isConnected(p.repository)} saving={saving === 'pull_requests'} onChange={(on) => void turn('pull_requests', { pull_requests: on })}>
              <p>{p.pull_requests.on ? since(p.pull_requests) : 'A fix the rules proved gets a button that opens it. Nothing is opened by itself, and nothing is merged.'}</p>
            </Use>
          )}
        </div>
      )}
      <Feedback result={result} />
    </li>
  );
}

/** Every place an account reaches that is not a repository: a Jira's projects, a Linear's teams. */
async function placesOf({ systems, accounts }: Connections): Promise<Place[]> {
  const beside = accounts.filter((a) => systems.some((s) => s.id === a.system && s.has_places));
  return (await Promise.all(beside.map((a) => getPlaces(a)))).flat();
}

function ProjectsSection({ data, onChanged }: { data: Connections; onChanged: () => void }) {
  const places = useApi(() => placesOf(data), [data.accounts.map((a) => `${a.system} ${a.host} ${a.created_at}`).join()]);
  return (
    <Section
      id="projects"
      title="Projects"
      description="Issues follow the opportunities, not the other way around: closing one by hand decides nothing. A fix is opened for review by a person who presses for it, on a branch of its own. Nothing about security or privacy is opened where anyone reads it."
    >
      {places.error && <p role="alert" className="mb-3 text-sm text-danger">{places.error.message}</p>}
      {data.projects.length === 0 ? (
        <EmptyState
          title="No projects yet"
          description={`Analyze a repository first; what ${PRODUCT.name} does for it where your team works is turned on here.`}
          action={
            <Link href="/" className={buttonClass('primary', 'sm')}>
              Go to projects
            </Link>
          }
        />
      ) : (
        <ul className="divide-y divide-line">
          {data.projects.map((p) => <ProjectRow key={p.project_id} project={p} data={data} places={places.data ?? []} onChanged={onChanged} />)}
        </ul>
      )}
    </Section>
  );
}

export default function ConnectionsPage() {
  const connections = useLiveApi(() => getConnections(), []);
  return (
    <Page
      title="Issues and pull requests"
      subtitle="Work where your team already works: what is taken on becomes an issue in its tracker, and a proven fix is opened for review in the repository. Admins only: a token here can write."
    >
      <DataView state={connections} loadingLabel="Loading what is connected…">
        {(data) => (
          <>
            <AccountsSection data={data} onChanged={connections.reload} />
            <ProjectsSection data={data} onChanged={connections.reload} />
          </>
        )}
      </DataView>
    </Page>
  );
}
