'use client';

/**
 * Settings: how this workspace analyzes, reaches repositories and
 * is deployed. Your own password, sessions and keys are under Your account,
 * everyone's under People. Deployment values are shown read-only;
 * the reasoning default and the vulnerability lookup are editable (admin; which analyzers and rules run is on Rules), and every
 * change is saved to the server or reported as failed with its message.
 */

import { Fragment, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { DatabaseBackup, KeyRound, Plus, Trash2 } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { OnThisPage, Page, Section, Stat, inputClass } from '@/components/page';
import { Choices } from '@/components/choices';
import { ConfirmButton } from '@/components/confirm-button';
import { CopyButton } from '@/components/copy-button';
import { DataView, isEmptyList } from '@/components/data-state';
import { readAssistant } from '@/hooks/useAssistant';
import { useApi } from '@/hooks/useApi';
import {
  deleteGitCredential,
  disablePushHook,
  getBackups,
  getConfig,
  getGitCredentials,
  getPushDeliveries,
  getPushHook,
  getServerHealth,
  rotatePushSecret,
  setGitCredential,
  takeBackup,
  updateConfig,
  type ConfigChanges,
  type EffectiveConfig,
  type PushHookInfo,
} from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { ShownOnce } from '@/components/callout';
import { Feedback, type Result } from '@/components/feedback';
import { More } from '@/components/opens';
import { ModelSettings } from '@/components/model';
import { PushDeliveries } from '@/components/push-deliveries';
import { DASH, formatBytes, formatDateTime, formatMinutes, formatDuration, plural } from '@/lib/format';
import { providerName } from '@/lib/model-provider';
import { usePersonal } from '@/lib/personal';
import { PRODUCT } from '@/lib/product';
import { sent, type Held } from '@/lib/sent';

function RepositoryAccessPanel() {
  const creds = useApi(() => getGitCredentials(), []);
  const [host, setHost] = useState('github.com');
  const [username, setUsername] = useState('');
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function save(held: Held) {
    const [where, who, secret] = [held('host', setHost), held('username', setUsername), held('token', setToken)];
    setSaving(true);
    setResult(null);
    try {
      // Accept a pasted URL (https://github.com/org/repo): only its host is used
      const h = where.trim().replace(/^[a-z]+:\/\//i, '').split('/')[0] ?? '';
      const saved = await setGitCredential(h, secret, who.trim() || undefined);
      setToken('');
      setUsername('');
      setResult({ ok: true, message: `Token saved for ${saved.host}. It is stored encrypted and cannot be shown again.` });
      creds.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  async function remove(h: string) {
    setResult(null);
    try {
      await deleteGitCredential(h);
      creds.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  return (
    <Section
      title="Repository access"
      description="Read-only tokens for cloning private repositories by URL, one per git host. Use a token limited to reading the repositories you analyze (for GitHub: a fine-grained token with Contents: read)."
    >
      <form onSubmit={(e) => sent(e, save)} className="mb-4 grid gap-2 @3xl/page:grid-cols-4 @3xl/page:items-end" aria-label="Add a repository token">
        <label className="text-xs text-muted">
          <span className="mb-1 block">Host</span>
          <input name="host" required value={host} onChange={(e) => setHost(e.target.value)} className={inputClass} placeholder="github.com" />
        </label>
        <label className="text-xs text-muted">
          <span className="mb-1 block">User name (optional)</span>
          <input name="username" value={username} onChange={(e) => setUsername(e.target.value)} className={inputClass} placeholder="x-access-token" autoComplete="off" />
        </label>
        <label className="text-xs text-muted">
          <span className="mb-1 block">Token</span>
          <input name="token" required type="password" value={token} onChange={(e) => setToken(e.target.value)} className={inputClass} autoComplete="new-password" minLength={8} />
        </label>
        <button type="submit" disabled={saving} className={buttonClass('primary')}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {saving ? 'Saving…' : 'Save token'}
        </button>
      </form>
      <Feedback result={result} />
      <DataView state={creds} loadingLabel="Loading repository tokens…" isEmpty={isEmptyList} empty={<p className="text-sm text-muted">No tokens: only public repositories can be analyzed by URL.</p>}>
        {(list) => (
          <ul className="divide-y divide-line">
            {list.map((c) => (
              <li key={c.host} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <span className="text-ink">
                  <KeyRound className="mr-2 inline h-4 w-4 text-muted" aria-hidden="true" />
                  {c.host}{' '}
                  <span className="text-xs text-muted">
                    as {c.username} · saved {formatDateTime(c.updatedAt)} by {c.createdBy} · last used {c.lastUsedAt ? formatDateTime(c.lastUsedAt) : 'never'}
                  </span>
                </span>
                <ConfirmButton
                  label={`Remove the token for ${c.host}`}
                  consequence="Private repositories on this host can no longer be fetched."
                  confirm="Remove token"
                  keep="Keep"
                  onConfirm={() => remove(c.host)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </ConfirmButton>
              </li>
            ))}
          </ul>
        )}
      </DataView>
    </Section>
  );
}

/** What to enter where a repository is, for its host to tell this server of a push. */
function AddTheWebhook({ info, hasSecret }: { info: PushHookInfo; hasSecret: boolean }) {
  // The one most projects are on
  const [id, setId] = useState(info.hosts.toSorted((a, b) => b.projects - a.projects)[0]?.id ?? '');
  const host = info.hosts.find((h) => h.id === id);
  if (!host) return null;
  const entered = (value: string): ReactNode => {
    if (value === '{secret}') return hasSecret ? 'The secret below' : info.configured ? 'The secret that was shown when it was generated' : 'The secret you generate here';
    if (value !== '{url}') return value;
    return info.url ? <><code className="wrap-anywhere">{info.url}</code> <CopyButton text={info.url} name="the address" className="ml-1 inline-flex h-7 items-center rounded px-1.5 align-middle text-muted hover:bg-fill hover:text-ink" /></> : <>This server&apos;s public address, followed by <code className="wrap-anywhere">{info.path}</code>. Set PUBLIC_URL on the server to have it shown here</>;
  };
  return (
    <div className="space-y-3">
      <Choices legend="Where the repository is" name="push-host" value={id} options={info.hosts} onChange={setId} />
      <p className="text-muted">{host.where}</p>
      <dl className="grid gap-x-6 gap-y-1 @xl/page:grid-cols-[max-content_minmax(0,1fr)]" data-testid="webhook-fields">
        {host.enters.map(({ field, value }) => (
          <Fragment key={field}>
            <dt className="text-muted">{field}</dt>
            <dd className="mb-2 text-ink @xl/page:mb-0">{entered(value)}</dd>
          </Fragment>
        ))}
      </dl>
      <p className="text-muted">The repository has to be a project here, at the same address.</p>
    </div>
  );
}

function PushHookPanel() {
  const hook = useApi(() => getPushHook(), []);
  const deliveries = useApi(() => getPushDeliveries(), []);
  const [secret, setSecret] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function generate() {
    setResult(null);
    try {
      const r = await rotatePushSecret();
      setSecret(r.secret);
      hook.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  async function turnOff() {
    setResult(null);
    try {
      await disablePushHook();
      setSecret(null);
      setResult({ ok: true, message: 'Re-analysis on push is off and its delivery log cleared. Remove the webhook where the repository is, too.' });
      hook.reload();
      deliveries.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  return (
    <Section
      title="Re-analyze on push"
      description="Where the repository is, a webhook tells this server of a push, and the project is analyzed again at once: fixes are verified as soon as they land. Without it, a project that stays current is looked at every quarter of an hour."
    >
      <DataView state={hook} loadingLabel="Loading…">
        {(info) => (
          <div className="space-y-3 text-sm">
            <p className="text-muted">
              {info.configured
                ? `On since ${formatDateTime(info.createdAt)} (secret generated by ${info.createdBy}).`
                : 'Off. Generate a secret to turn it on.'}
            </p>
            {/* Once it is on, how to add it is for whoever adds the next repository */}
            {info.configured && !secret ? <More summary="How to add it to a repository"><AddTheWebhook info={info} hasSecret={false} /></More> : <AddTheWebhook info={info} hasSecret={secret !== null} />}
            {secret && (
              <ShownOnce title="Secret generated. Copy it into the webhook now: it will not be shown again, and the previous one no longer works." text={secret} name="the secret" />
            )}
            <div className="flex flex-wrap gap-2">
              {info.configured ? (
                <>
                  <ConfirmButton
                    variant="secondary"
                    consequence="The current secret stops working: pushes are refused until every webhook has the new one."
                    confirm="Generate a new secret"
                    keep="Keep the current one"
                    onConfirm={generate}
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    Generate a new secret
                  </ConfirmButton>
                  <ConfirmButton
                    variant="secondary"
                    consequence="Pushes stop re-analyzing projects, and the delivery log is cleared."
                    confirm="Turn off"
                    keep="Keep it on"
                    onConfirm={turnOff}
                  >
                    Turn off
                  </ConfirmButton>
                </>
              ) : (
                <button type="button" onClick={generate} className={buttonClass('primary', 'sm')}>
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  Generate secret and turn on
                </button>
              )}
            </div>
            <Feedback result={result} />
          </div>
        )}
      </DataView>
      <h3 className="mb-1 mt-5 text-sm font-medium text-ink">Recent pushes</h3>
      <DataView state={deliveries} loadingLabel="Loading deliveries…" isEmpty={isEmptyList} empty={<p className="mt-2 text-sm text-muted">None yet. Most hosts can send a test from the webhook’s own page.</p>}>
        {(list) => (
          <PushDeliveries list={list} />
        )}
      </DataView>
    </Section>
  );
}

// ─── Deployment configuration ────────────────────────────────────────────────

/** What an admin chooses for every analysis on this server, as `PATCH /api/v1/config` takes it. */
const choicesOf = (c: EffectiveConfig) => ({
  enable_reasoning: c.reasoning.enabled_by_default,
  lookup_vulnerabilities: c.vulnerabilities.lookup_by_default,
  keep_code: c.code.kept,
  assistant: c.assistant.enabled,
  keep_current: c.current.kept,
});

/** One of those choices: a box, what it does, and what it means for the project's data. */
function Choice({ title, does, checked, onChange, disabled, children }: { title: string; does: string; checked: boolean; onChange: (checked: boolean) => void; disabled: boolean; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium text-ink">{title}</legend>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" disabled={disabled} checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="text-ink">
          {does}
          <span className="block text-xs text-muted">{children}</span>
        </span>
      </label>
    </fieldset>
  );
}

function AnalysisSettings({ config, canEdit, onSaved }: { config: EffectiveConfig; canEdit: boolean; onSaved: () => void }) {
  const saved = choicesOf(config);
  const [chosen, setChosen] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const changes: ConfigChanges = Object.fromEntries(Object.entries(chosen).filter(([key, value]) => value !== saved[key as keyof typeof saved]));
  const changed = Object.keys(changes).length > 0;
  const choose = (choice: Partial<typeof chosen>) => setChosen((before) => ({ ...before, ...choice }));

  async function save() {
    setSaving(true);
    setResult(null);
    try {
      await updateConfig(changes);
      setResult({ ok: true, message: changes.keep_code === false ? 'Saved, and the code kept until now is deleted.' : 'Saved. The next analysis uses these settings.' });
      if (changes.assistant !== undefined) void readAssistant();
      onSaved();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section
      title="Analysis"
      description={
        <>
          Applies to the next analysis{config.updated_at ? ` · last changed ${formatDateTime(config.updated_at)}` : ''}. Which analyzers and
          rules run is set on the{' '}
          <Link href="/rules" className="text-link">
            Rules
          </Link>{' '}
          page.
        </>
      }
    >
      <form onSubmit={(e) => sent(e, save)} className="space-y-4" aria-label="Analysis settings">
        <Choice
          title="Staying current"
          does={`Look at each project's repository every ${plural(config.current.looks_every_minutes, 'minute')}, and analyze again what is out of date`}
          checked={chosen.keep_current}
          onChange={(keep_current) => choose({ keep_current })}
          disabled={!canEdit}
        >
          A project is out of date once its code has moved, once a different version of {PRODUCT.name} runs here, and once what it asked about known
          vulnerabilities is a day old. Nothing is set up at the repository&apos;s host: it is asked for the id of one commit. The server starts such an
          analysis only when nobody&apos;s runs or waits, and a project then rests, the longer the more it took. A project can choose for itself, in its
          settings.
        </Choice>

        <Choice
          title="Code in results"
          does="Keep the lines of code each result points at, so that whoever reads it sees the code"
          checked={chosen.keep_code}
          onChange={(keep_code) => choose({ keep_code })}
          disabled={!canEdit}
        >
          A few lines around each place, as they were in the analyzed commit, with credentials in recognized forms redacted. They are kept on this
          server with the project&apos;s latest analysis and seen by whoever may read its findings. Turning this off deletes those kept until now. A
          repository can say no for itself with <code>output.code: false</code> in its configuration: either no is enough.
        </Choice>

        <Choice
          title="Language-model explanations"
          does="After each analysis, ask the model to explain every open opportunity, debate the verdicts worth more evidence, and write a brief of the analysis"
          checked={chosen.enable_reasoning}
          onChange={(enable_reasoning) => choose({ enable_reasoning })}
          disabled={!canEdit}
        >
          {config.reasoning.provider !== null
            ? `The server asks a model of ${providerName(config.reasoning.provider)}.`
            : 'No language model is chosen, so no explanations are written even when this is on.'}{' '}
          Each opportunity&apos;s evidence and the code at its first locations are sent to the provider, and for a debated
          verdict the lines its lookups find in the repository; what was written for code that has not changed is reused without
          asking again. The model never changes scores, impact or effort.
        </Choice>

        <Choice
          title="Assistant"
          does="Let people ask about the projects in their own words"
          checked={chosen.assistant}
          onChange={(assistant) => choose({ assistant })}
          disabled={!canEdit}
        >
          {config.reasoning.provider !== null
            ? `Questions are answered by a model of ${providerName(config.reasoning.provider)}, and go there with what is looked up for them:`
            : 'No language model is chosen, so nothing answers even when this is on. With one, a question goes there with what is looked up for it:'}{' '}
          findings and the code kept with them, how files are connected, history and decisions, never more than the person who asks may read,
          with credentials redacted. It changes nothing by itself. Questions, and the fixes people ask for, use half of the day&apos;s model budget at most. A project is
          kept from every model in its own settings.
        </Choice>

        <Choice
          title="Known vulnerabilities"
          does={`In each analysis, ask ${config.vulnerabilities.source} which package versions the project installs have known vulnerabilities`}
          checked={chosen.lookup_vulnerabilities}
          onChange={(lookup_vulnerabilities) => choose({ lookup_vulnerabilities })}
          disabled={!canEdit}
        >
          The names and versions in each project&apos;s lockfiles are sent to {config.vulnerabilities.source}, and nothing else: no code, no
          paths, no project name. Names under a scope a project&apos;s <code>.npmrc</code> keeps on a registry of its own, and Go modules its builds take as private (<code>GOPRIVATE</code>), are never sent. This is the
          workspace&apos;s default: a repository&apos;s own <code>vulnerabilities.lookup</code> (true or false) wins over it, and a project&apos;s
          choice under its settings wins over both. A lookup that does not complete is said in the analysis, and its gate does not pass.
        </Choice>

        {canEdit ? (
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={saving || !changed} className={buttonClass('primary')}>
              {saving ? 'Saving…' : 'Save analysis settings'}
            </button>
            <Feedback result={result} />
          </div>
        ) : (
          <p className="text-xs text-muted">Only an admin can change these settings.</p>
        )}
      </form>
    </Section>
  );
}

function DeploymentValues({ config: c }: { config: EffectiveConfig }) {
  const rows: Array<[string, string]> = [
    ['Server version', c.version],
    ['Knowledge graph', c.graph.provider],
    ['Record store', c.store.backend],
    ['Session lifetime', formatMinutes(c.security.session_max_age_minutes)],
    ['API rate limit', c.security.rate_limit
      ? `${plural(c.security.rate_limit.account_max, 'request')} per ${c.security.rate_limit.window_seconds} s for each signed-in account; ${c.security.rate_limit.max} for an address that is not signed in`
      : 'Off'],
    ['SAML providers', String(c.security.sso_providers)],
    ['Setup token required', c.security.setup_token_required ? 'Yes' : 'No'],
  ];
  return (
    <Section title="Deployment" description="Set through the server's environment; read-only here.">
      <dl className="grid gap-x-8 gap-y-2 text-sm @3xl/page:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 border-b border-line py-1.5">
            <dt className="text-muted">{k}</dt>
            <dd className="wrap-anywhere text-right text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

/** The API server process: about the deployment, not about any project. */
/**
 * The server's backups: when the last one was taken, what is kept and where,
 * and one taken now. They stay on the server's disk; restoring is done on
 * the server, as the deployment guide says.
 */
function BackupsPanel() {
  const backups = useApi(() => getBackups(), []);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function backUp() {
    setBusy(true);
    setResult(null);
    try {
      const taken = await takeBackup();
      setResult({ ok: true, message: `Backup ${taken.name} taken: ${plural(taken.files.length, 'file')}, ${formatBytes(taken.bytes)}.${taken.note ? ` ${taken.note}` : ''}${taken.removed.length > 0 ? ` Removed to keep the newest: ${taken.removed.join(', ')}.` : ''}` });
      backups.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title="Backups"
      description="Copies of the server's state (accounts, projects, analyses, decisions) and of each project's system map, taken while it runs and kept on its disk."
    >
      <DataView state={backups} loadingLabel="Loading the backups…">
        {(b) => (
          <div className="space-y-3 text-sm">
            <p className="text-muted" data-testid="backup-settings">
              {b.every_hours > 0 ? `The server takes one every ${plural(b.every_hours, 'hour')}` : 'The server takes none by itself'} and keeps the newest {b.keep}, in{' '}
              <code className="wrap-anywhere text-ink">{b.directory}</code>.{' '}
              {b.data[0] ? `Last one: ${formatDateTime(b.data[0].taken_at)}.` : 'None has been taken yet.'}
            </p>
            {b.data.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Backups kept, newest first</caption>
                  <thead className="text-xs text-muted">
                    <tr>
                      <th scope="col" className="py-1.5 pr-4 font-medium">Taken</th>
                      <th scope="col" className="py-1.5 pr-4 font-medium">Name</th>
                      <th scope="col" className="py-1.5 pr-4 font-medium">Holds</th>
                      <th scope="col" className="py-1.5 font-medium">Size</th>
                    </tr>
                  </thead>
                  <tbody>
                    {b.data.map((backup) => {
                      const graphs = backup.files.filter((f) => f.file.startsWith('graphs/')).length;
                      return (
                        <tr key={backup.name} className="border-t border-line">
                          <td className="py-1.5 pr-4 text-ink">{formatDateTime(backup.taken_at)}</td>
                          <td className="py-1.5 pr-4"><code className="text-muted">{backup.name}</code></td>
                          <td className="py-1.5 pr-4 text-muted">
                            {backup.store === 'sqlite' ? 'The store' : 'No store (PostgreSQL: use pg_dump)'} and {plural(graphs, 'system map')}
                          </td>
                          <td className="py-1.5 text-muted">{formatBytes(backup.bytes)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void backUp()} disabled={busy} className={buttonClass('secondary', 'sm')}>
                <DatabaseBackup className="h-3.5 w-3.5" aria-hidden="true" />
                {busy ? 'Taking a backup…' : 'Back up now'}
              </button>
            </div>
            <Feedback result={result} />
            <p className="text-xs text-muted">
              A backup beside the data survives a bad write or a mistake, not the loss of the disk: copy the directory off the machine, or set{' '}
              <code>BACKUP_DIR</code> to storage kept elsewhere. Restoring is done on the server (stop it, put the files back, start it): the deployment guide, &quot;Backup and restore&quot;.
            </p>
          </div>
        )}
      </DataView>
    </Section>
  );
}

function ServerStatus() {
  const server = useApi(() => getServerHealth(), []);
  return (
    <Section title="API server" description="The server process, as GET /api/v1/health/detailed reports it.">
      <DataView state={server} loadingLabel="Checking the API server…">
        {(s) => (
          <div className="grid grid-cols-2 gap-4 @3xl/page:grid-cols-4">
            <Stat label="Status" value={s.status} />
            <Stat label="Version" value={s.version} hint={s.commit ? `Commit ${s.commit.slice(0, 7)}` : undefined} />
            <Stat label="Uptime" value={formatDuration(s.uptime * 1000)} />
            <Stat
              label="Process memory (RSS)"
              value={s.process?.rss !== undefined ? formatBytes(s.process.rss) : DASH}
              hint={s.system?.node_version ? `Node ${s.system.node_version}` : undefined}
            />
          </div>
        )}
      </DataView>
    </Section>
  );
}

export default function SettingsPage() {
  const { user } = useAuth();
  const isAdmin = hasRole(user?.role, 'admin');
  const config = useApi(() => getConfig(), []);
  // A person's own computer is no deployment, and nothing on the internet can tell it of a push
  const hosted = !usePersonal();

  return (
    <Page title="Settings" subtitle={hosted ? 'How this workspace analyzes, which language model it asks, how it reaches repositories and is deployed. Your own password, sessions and API keys: Your account, in the menu at the top right.' : 'How your projects are analyzed, which language model is asked, and how private repositories are reached.'}>
      <OnThisPage
        items={[
          ...(isAdmin ? [{ id: 'model', label: 'Language model' }] : []),
          { id: 'analysis', label: 'Analysis' },
          ...(isAdmin
            ? [
                { id: 'repository-access', label: 'Repository access' },
                ...(hosted ? [{ id: 'push', label: 'Re-analyze on push' }, { id: 'backups', label: 'Backups' }] : []),
              ]
            : []),
          ...(hosted ? [{ id: 'deployment', label: 'Deployment' }, { id: 'server', label: 'API server' }] : []),
        ]}
      />
      {isAdmin && (
        <div id="model" className="scroll-mt-6">
          <ModelSettings onChanged={config.reload} />
        </div>
      )}
      <div id="analysis" className="scroll-mt-6">
        <DataView state={config} loadingLabel="Loading configuration…">
          {(c) => <AnalysisSettings config={c} canEdit={isAdmin} onSaved={config.reload} />}
        </DataView>
      </div>
      {isAdmin && (
        <>
          <div id="repository-access" className="scroll-mt-6">
            <RepositoryAccessPanel />
          </div>
          {hosted && (
            <>
              <div id="push" className="scroll-mt-6">
                <PushHookPanel />
              </div>
              <div id="backups" className="scroll-mt-6">
                <BackupsPanel />
              </div>
            </>
          )}
        </>
      )}
      {hosted && (
        <>
          <div id="deployment" className="scroll-mt-6">
            {config.data && <DeploymentValues config={config.data} />}
          </div>
          <div id="server" className="scroll-mt-6">
            <ServerStatus />
          </div>
        </>
      )}
    </Page>
  );
}
