'use client';

/**
 * Settings: the signed-in account (password, sessions, API keys) and the
 * deployment's configuration. Deployment values are shown read-only; only
 * the analyzers and the reasoning default are editable (admin), and every
 * change is saved to the server or reported as failed with its message.
 */

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Copy, KeyRound, LogOut, Plus, Trash2 } from 'lucide-react';
import { Page, Section, buttonClass, inputClass } from '@/components/page';
import { DataView, isEmptyList } from '@/components/data-state';
import { useApi } from '@/hooks/useApi';
import {
  changePassword,
  createApiKey,
  deleteGitCredential,
  disablePushHook,
  getApiKeys,
  getConfig,
  getGitCredentials,
  getPushDeliveries,
  getPushHook,
  getSessions,
  revokeApiKey,
  revokeOtherSessions,
  revokeSession,
  rotatePushSecret,
  setGitCredential,
  updateConfig,
  type EffectiveConfig,
} from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import { formatDateTime, formatMinutes, plural, describeClient, humanize } from '@/lib/format';
import { PASSWORD_MAX, PASSWORD_MIN, validatePassword } from '@/lib/validation';

function Feedback({ result }: { result: { ok: boolean; message: string } | null }) {
  if (!result) return null;
  return (
    <p role={result.ok ? 'status' : 'alert'} className={`text-sm ${result.ok ? 'text-green-200' : 'text-red-200'}`}>
      {result.message}
    </p>
  );
}

// ─── Account ─────────────────────────────────────────────────────────────────

function ChangePasswordForm() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const invalid = validatePassword(next) ?? (next !== confirm ? 'The new passwords do not match.' : null);
    if (invalid) {
      setResult({ ok: false, message: invalid });
      return;
    }
    setSaving(true);
    setResult(null);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      setResult({ ok: true, message: 'Password changed.' });
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-3" noValidate aria-label="Change password">
      <label className="text-xs text-text-secondary">
        <span className="mb-1 block">Current password</span>
        <input required type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={inputClass} />
      </label>
      <label className="text-xs text-text-secondary">
        <span className="mb-1 block">New password ({PASSWORD_MIN}+ characters)</span>
        <input
          required
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN}
          maxLength={PASSWORD_MAX}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          className={inputClass}
        />
      </label>
      <label className="text-xs text-text-secondary">
        <span className="mb-1 block">Confirm new password</span>
        <input required type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} />
      </label>
      <div className="flex flex-wrap items-center gap-3 md:col-span-3">
        <button type="submit" disabled={saving || !current || !next} className={buttonClass('primary')}>
          {saving ? 'Saving…' : 'Change password'}
        </button>
        <Feedback result={result} />
      </div>
    </form>
  );
}

function SessionsPanel() {
  const sessions = useApi(() => getSessions(), []);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function act(fn: () => Promise<string>) {
    setResult(null);
    try {
      setResult({ ok: true, message: await fn() });
      sessions.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  return (
    <Section
      title="Active sessions"
      description="Where your account is signed in. Signing out of this browser uses Sign out in the account menu."
      actions={
        <button
          type="button"
          onClick={() =>
            act(async () => {
              const r = await revokeOtherSessions();
              return `Signed out ${r.revoked} other session${r.revoked === 1 ? '' : 's'}.`;
            })
          }
          className={buttonClass('secondary', 'sm')}
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          Sign out everywhere else
        </button>
      }
    >
      <Feedback result={result} />
      <DataView state={sessions} loadingLabel="Loading sessions…" isEmpty={isEmptyList} empty={<p className="text-sm text-text-secondary">No sessions.</p>}>
        {(list) => (
          <ul className="divide-y divide-white/5">
            {list.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="text-text-primary" title={s.user_agent ?? undefined}>
                    {describeClient(s.user_agent)}
                    {s.current && <span className="ml-2 rounded-full bg-blue-500/15 px-2 py-0.5 text-xs text-blue-100">this browser</span>}
                  </p>
                  <p className="text-xs text-text-secondary">
                    {s.ip_address ?? 'unknown address'} · signed in {formatDateTime(s.created_at)} via {s.method ?? 'password'} · last seen{' '}
                    {formatDateTime(s.last_seen_at)} · expires {formatDateTime(s.expires_at)}
                  </p>
                </div>
                {!s.current && (
                  <button
                    type="button"
                    onClick={() =>
                      act(async () => {
                        await revokeSession(s.id);
                        return 'Session signed out.';
                      })
                    }
                    className={buttonClass('secondary', 'sm')}
                    aria-label={`Sign out ${describeClient(s.user_agent)} from ${s.ip_address ?? 'an unknown address'}`}
                  >
                    Sign out
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </DataView>
    </Section>
  );
}

function ApiKeysPanel() {
  const keys = useApi(() => getApiKeys(), []);
  const [name, setName] = useState('');
  const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    setResult(null);
    try {
      const r = await createApiKey(name.trim());
      setCreated({ name: r.info.name, key: r.key });
      setName('');
      keys.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  async function revoke(id: string) {
    setResult(null);
    try {
      await revokeApiKey(id);
      keys.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  return (
    <Section title="API keys" description="For CI and scripts. A key carries the role of the admin who created it.">
      <form onSubmit={create} className="mb-4 flex flex-wrap items-end gap-2">
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Name</span>
          <input required value={name} onChange={(e) => setName(e.target.value)} className={`${inputClass} w-56`} />
        </label>
        <button type="submit" disabled={!name.trim()} className={buttonClass('primary')}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Create key
        </button>
      </form>
      {created && (
        <div role="status" className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
          <p className="font-medium">Key “{created.name}” created. Copy it now: it will not be shown again.</p>
          <div className="mt-2 flex items-center gap-2">
            <code className="break-all text-text-primary">{created.key}</code>
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(created.key)}
              className={buttonClass('secondary', 'sm')}
              aria-label="Copy API key"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
      <Feedback result={result} />
      <DataView state={keys} loadingLabel="Loading API keys…" isEmpty={isEmptyList} empty={<p className="text-sm text-text-secondary">No API keys.</p>}>
        {(list) => (
          <ul className="divide-y divide-white/5">
            {list.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <span className="text-text-primary">
                  <KeyRound className="mr-2 inline h-4 w-4 text-text-secondary" aria-hidden="true" />
                  {k.name}{' '}
                  <span className="text-xs text-text-secondary">
                    {k.role} · created {formatDateTime(k.createdAt)} · last used {k.lastUsedAt ? formatDateTime(k.lastUsedAt) : 'never'}
                    {k.expiresAt ? ` · expires ${formatDateTime(k.expiresAt)}` : ''}
                  </span>
                </span>
                <button type="button" onClick={() => revoke(k.id)} className={buttonClass('danger', 'sm')} aria-label={`Revoke API key ${k.name}`}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </DataView>
    </Section>
  );
}

function RepositoryAccessPanel() {
  const creds = useApi(() => getGitCredentials(), []);
  const [host, setHost] = useState('github.com');
  const [username, setUsername] = useState('');
  const [token, setToken] = useState('');
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    setResult(null);
    try {
      // Accept a pasted URL (https://github.com/org/repo): only its host is used
      const h = host.trim().replace(/^[a-z]+:\/\//i, '').split('/')[0] ?? '';
      const saved = await setGitCredential(h, token, username.trim() || undefined);
      setToken('');
      setUsername('');
      setResult({ ok: true, message: `Token saved for ${saved.host}. It is stored encrypted and cannot be shown again.` });
      creds.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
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
      description="Read-only tokens for cloning private repositories by URL, one per git host. Use a token limited to reading the repositories you analyse (for GitHub: a fine-grained token with Contents: read)."
    >
      <form onSubmit={save} className="mb-4 grid gap-2 md:grid-cols-4 md:items-end" aria-label="Add a repository token">
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Host</span>
          <input required value={host} onChange={(e) => setHost(e.target.value)} className={inputClass} placeholder="github.com" />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">User name (optional)</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} className={inputClass} placeholder="x-access-token" autoComplete="off" />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Token</span>
          <input required type="password" value={token} onChange={(e) => setToken(e.target.value)} className={inputClass} autoComplete="new-password" minLength={8} />
        </label>
        <button type="submit" disabled={!host.trim() || token.length < 8} className={buttonClass('primary')}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Save token
        </button>
      </form>
      <Feedback result={result} />
      <DataView state={creds} loadingLabel="Loading repository tokens…" isEmpty={isEmptyList} empty={<p className="text-sm text-text-secondary">No tokens: only public repositories can be analysed by URL.</p>}>
        {(list) => (
          <ul className="divide-y divide-white/5">
            {list.map((c) => (
              <li key={c.host} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <span className="text-text-primary">
                  <KeyRound className="mr-2 inline h-4 w-4 text-text-secondary" aria-hidden="true" />
                  {c.host}{' '}
                  <span className="text-xs text-text-secondary">
                    as {c.username} · saved {formatDateTime(c.updatedAt)} by {c.createdBy} · last used {c.lastUsedAt ? formatDateTime(c.lastUsedAt) : 'never'}
                  </span>
                </span>
                <button type="button" onClick={() => remove(c.host)} className={buttonClass('danger', 'sm')} aria-label={`Remove the token for ${c.host}`}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </DataView>
    </Section>
  );
}

function PushHookPanel() {
  const hook = useApi(() => getPushHook(), []);
  const deliveries = useApi(() => getPushDeliveries(), []);
  const [secret, setSecret] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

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
      setResult({ ok: true, message: 'Re-analysis on push is off and its delivery log cleared. Remove the webhook from GitHub too.' });
      hook.reload();
      deliveries.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  return (
    <Section
      title="Re-analyse on push"
      description="GitHub tells the server about pushes; a push to the default branch of a repository that is a project here re-analyses it, so fixes are verified as soon as they land."
    >
      <DataView state={hook} loadingLabel="Loading…">
        {(info) => (
          <div className="space-y-3 text-sm">
            <p className="text-text-secondary">
              {info.configured
                ? `On since ${formatDateTime(info.createdAt)} (secret generated by ${info.createdBy}).`
                : 'Off. Generate a secret to turn it on.'}
            </p>
            <ol className="list-decimal space-y-1 pl-5 text-text-secondary">
              <li>
                In the repository on GitHub: Settings → Webhooks → Add webhook. Payload URL{' '}
                {info.url ? <code className="break-all text-text-primary">{info.url}</code> : <>this server&apos;s public address followed by <code className="text-text-primary">{info.path}</code> (set PUBLIC_URL on the server to show it here)</>}
                , content type <code className="text-text-primary">application/json</code>, the secret below, events: just the push event.
              </li>
              <li>The repository must be a project here (Projects), with the same URL.</li>
            </ol>
            {secret && (
              <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-amber-100">
                <p className="font-medium">Secret generated. Copy it into GitHub now: it will not be shown again, and the previous one no longer works.</p>
                <div className="mt-2 flex items-center gap-2">
                  <code className="break-all text-text-primary">{secret}</code>
                  <button type="button" onClick={() => void navigator.clipboard?.writeText(secret)} className={buttonClass('secondary', 'sm')} aria-label="Copy the secret">
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={generate} className={buttonClass('primary', 'sm')}>
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                {info.configured ? 'Generate a new secret' : 'Generate secret and turn on'}
              </button>
              {info.configured && (
                <button type="button" onClick={turnOff} className={buttonClass('secondary', 'sm')}>
                  Turn off
                </button>
              )}
            </div>
            <Feedback result={result} />
          </div>
        )}
      </DataView>
      <h3 className="mt-5 text-xs font-semibold uppercase tracking-widest text-text-secondary">Recent deliveries</h3>
      <DataView state={deliveries} loadingLabel="Loading deliveries…" isEmpty={isEmptyList} empty={<p className="mt-2 text-sm text-text-secondary">None yet. GitHub sends a ping when the webhook is added.</p>}>
        {(list) => (
          <ul className="mt-2 divide-y divide-white/5">
            {list.slice(0, 20).map((d) => (
              <li key={d.id} className="py-2 text-sm">
                <span className="text-text-primary">{d.repository ?? d.event}</span>
                <span className="text-text-secondary"> · {humanize(d.result)} · {d.message} · {formatDateTime(d.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </DataView>
    </Section>
  );
}

// ─── Deployment configuration ────────────────────────────────────────────────

function AnalysisSettings({ config, canEdit, onSaved }: { config: EffectiveConfig; canEdit: boolean; onSaved: () => void }) {
  const [enabled, setEnabled] = useState<Set<string>>(() => new Set(config.analyzers.filter((a) => a.enabled).map((a) => a.id)));
  const [reasoning, setReasoning] = useState(config.reasoning.enabled_by_default);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const initialEnabled = config.analyzers.filter((a) => a.enabled).map((a) => a.id).sort().join(',');
  const analyzersChanged = [...enabled].sort().join(',') !== initialEnabled;
  const reasoningChanged = reasoning !== config.reasoning.enabled_by_default;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (enabled.size === 0) {
      setResult({ ok: false, message: 'Enable at least one analyzer.' });
      return;
    }
    setSaving(true);
    setResult(null);
    try {
      await updateConfig({
        ...(analyzersChanged ? { enabled_analyzers: [...enabled] } : {}),
        ...(reasoningChanged ? { enable_reasoning: reasoning } : {}),
      });
      setResult({ ok: true, message: 'Saved. The next analysis uses these settings.' });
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
          Applies to the next analysis{config.updated_at ? ` · last changed ${formatDateTime(config.updated_at)}` : ''}. Individual rules are
          switched on the{' '}
          <Link href="/rules" className="text-blue-300 hover:underline">
            Rules
          </Link>{' '}
          page.
        </>
      }
    >
      <form onSubmit={save} className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-text-primary">Analyzers</legend>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {config.analyzers.map((a) => (
              <label key={a.id} className="flex items-start gap-2 rounded-lg border border-white/10 bg-white/[0.03] p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  disabled={!canEdit}
                  checked={enabled.has(a.id)}
                  onChange={(e) =>
                    setEnabled((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(a.id);
                      else next.delete(a.id);
                      return next;
                    })
                  }
                />
                <span className="text-text-primary">
                  {a.name}
                  <span className="block text-xs text-text-secondary">
                    {plural(a.rules, 'rule')}{a.rules_disabled > 0 ? `, ${a.rules_disabled} disabled` : ''}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-text-primary">Language-model explanations</legend>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              disabled={!canEdit}
              checked={reasoning}
              onChange={(e) => setReasoning(e.target.checked)}
            />
            <span className="text-text-primary">
              Ask the model to explain the top opportunities after each analysis
              <span className="block text-xs text-text-secondary">
                {config.reasoning.configured
                  ? `Provider ${config.reasoning.provider} is configured on the server.`
                  : 'No model is configured on the server (RECURRSIVE_LLM_API_KEY is not set), so no explanations are written even when this is on.'}{' '}
                Explanations never change scores, impact or effort.
              </span>
            </span>
          </label>
        </fieldset>

        {canEdit ? (
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={saving || (!analyzersChanged && !reasoningChanged)} className={buttonClass('primary')}>
              {saving ? 'Saving…' : 'Save analysis settings'}
            </button>
            <Feedback result={result} />
          </div>
        ) : (
          <p className="text-xs text-text-secondary">Only an admin can change these settings.</p>
        )}
      </form>
    </Section>
  );
}

function DeploymentValues({ config: c }: { config: EffectiveConfig }) {
  const rows: Array<[string, string]> = [
    ['Server version', c.version],
    ['Current project', c.project ? c.project.info?.name ?? c.project.root : 'None analysed yet'],
    ['Project root', c.project?.root ?? '—'],
    ['Knowledge graph', c.graph.provider],
    ['Record store', c.store.backend],
    ['Session lifetime', formatMinutes(c.security.session_max_age_minutes)],
    ['API rate limit', c.security.rate_limit ? `${c.security.rate_limit.max} requests per ${c.security.rate_limit.window_seconds} s` : 'Off'],
    ['SAML providers', String(c.security.sso_providers)],
    ['Setup token required', c.security.setup_token_required ? 'Yes' : 'No'],
  ];
  return (
    <Section title="Deployment" description="Set through the server's environment; read-only here.">
      <dl className="grid gap-x-8 gap-y-2 text-sm md:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 border-b border-white/5 py-1.5">
            <dt className="text-text-secondary">{k}</dt>
            <dd className="break-all text-right text-text-primary">{v}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

export default function SettingsPage() {
  const { user } = useAuth();
  const isAdmin = hasRole(user?.role, 'admin');
  const config = useApi(() => getConfig(), []);

  return (
    <Page title="Settings" subtitle="Your account and this deployment's configuration">
      <Section title="Account" description={user ? `${user.displayName || user.username} · ${user.role}` : undefined}>
        <ChangePasswordForm />
      </Section>
      <SessionsPanel />
      {isAdmin && <ApiKeysPanel />}
      {isAdmin && <RepositoryAccessPanel />}
      {isAdmin && <PushHookPanel />}
      <DataView state={config} loadingLabel="Loading configuration…">
        {(c) => (
          <>
            <AnalysisSettings config={c} canEdit={isAdmin} onSaved={config.reload} />
            <DeploymentValues config={c} />
          </>
        )}
      </DataView>
    </Page>
  );
}
