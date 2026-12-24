'use client';

/**
 * API keys are personal, like access tokens: each person creates their own
 * under Your account (for CI, scripts and the MCP server), and a key acts for
 * them, never above their current role. An admin sees every key in the
 * workspace, with its owner, and can revoke any of them.
 */

import { useState, type FormEvent } from 'react';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { Section, inputClass } from '@/components/page';
import { DataView, isEmptyList } from '@/components/data-state';
import { useApi } from '@/hooks/useApi';
import { createApiKey, getApiKeys, revokeApiKey, type ApiKeyInfo } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { ShownOnce } from '@/components/callout';
import { formatDateTime } from '@/lib/format';

/** Lifetimes offered for a new key; a key that never expires is a choice, not the default. */
const LIFETIMES = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: '1 year' },
  { days: 0, label: 'No expiry' },
] as const;

function Feedback({ result }: { result: { ok: boolean; message: string } | null }) {
  if (!result) return null;
  return (
    <p role={result.ok ? 'status' : 'alert'} className={`text-sm ${result.ok ? 'text-success' : 'text-danger'}`}>
      {result.message}
    </p>
  );
}

function KeyList({ keys, showOwner, onRevoke }: { keys: ApiKeyInfo[]; showOwner: boolean; onRevoke: (k: ApiKeyInfo) => Promise<void> }) {
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <ul className="divide-y divide-line">
      {keys.map((k) => (
        <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
          <span className="min-w-0 text-ink">
            <KeyRound className="mr-2 inline h-4 w-4 text-muted" aria-hidden="true" />
            {k.name}{' '}
            <span className="text-xs text-muted">
              {showOwner ? `${k.owner ?? 'a removed user'} · ` : ''}
              created {formatDateTime(k.createdAt)} · last used {k.lastUsedAt ? formatDateTime(k.lastUsedAt) : 'never'} ·{' '}
              {k.expiresAt ? `expires ${formatDateTime(k.expiresAt)}` : 'never expires'}
            </span>
          </span>
          {confirming === k.id ? (
            <span className="flex items-center gap-2">
              <span className="text-xs text-muted">Whatever uses it stops working.</span>
              <button
                type="button"
                onClick={() => void onRevoke(k).finally(() => setConfirming(null))}
                className={buttonClass('danger', 'sm')}
              >
                Revoke {k.name}
              </button>
              <button type="button" onClick={() => setConfirming(null)} className={buttonClass('secondary', 'sm')}>
                Keep
              </button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirming(k.id)} className={buttonClass('secondary', 'sm')} aria-label={`Revoke API key ${k.name}`}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Your own keys: create (shown once), list, revoke. */
export function YourApiKeys() {
  const keys = useApi(() => getApiKeys(), []);
  const [name, setName] = useState('');
  const [days, setDays] = useState<number>(90);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    setResult(null);
    setCreating(true);
    try {
      const expiresAt = days > 0 ? new Date(Date.now() + days * 86_400_000).toISOString() : null;
      const r = await createApiKey(name.trim(), expiresAt);
      setCreated({ name: r.info.name, key: r.key });
      setName('');
      keys.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setCreating(false);
    }
  }

  async function revoke(k: ApiKeyInfo) {
    setResult(null);
    try {
      await revokeApiKey(k.id);
      setResult({ ok: true, message: `Revoked ${k.name}.` });
      keys.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  return (
    <Section
      title="API keys"
      description="For CI, scripts, the CLI and the MCP server (RECURRSIVE_API_KEY). A key acts as you: never above your current role, and not at all if your account is disabled."
    >
      <form onSubmit={create} className="mb-4 flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted">
          <span className="mb-1 block">Name</span>
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="CI, my editor…" className={`${inputClass} w-56`} />
        </label>
        <label className="text-xs text-muted">
          <span className="mb-1 block">Expires after</span>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} className={`${inputClass} w-36`}>
            {LIFETIMES.map((l) => (
              <option key={l.days} value={l.days}>{l.label}</option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={creating || !name.trim()} className={buttonClass('primary')}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {creating ? 'Creating…' : 'Create key'}
        </button>
      </form>
      {created && (
        <ShownOnce className="mb-4" title={`Key “${created.name}” created. Copy it now: it will not be shown again.`} text={created.key} name="API key" />
      )}
      <Feedback result={result} />
      <DataView state={keys} loadingLabel="Loading your API keys…" isEmpty={isEmptyList} empty={<p className="text-sm text-muted">You have no API keys.</p>}>
        {(list) => <KeyList keys={list} showOwner={false} onRevoke={revoke} />}
      </DataView>
    </Section>
  );
}

/** Every key in the workspace, with its owner (admins): who holds keys, and revoking any. */
export function WorkspaceApiKeys() {
  const keys = useApi(() => getApiKeys({ all: true }), []);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function revoke(k: ApiKeyInfo) {
    setResult(null);
    try {
      await revokeApiKey(k.id);
      setResult({ ok: true, message: `Revoked ${k.owner ?? 'a removed user'}’s key ${k.name}.` });
      keys.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  return (
    <Section
      title="API keys"
      description="Every key in this workspace and whose it is. Each person creates their own under Your account; revoke any here."
    >
      <Feedback result={result} />
      <DataView state={keys} loadingLabel="Loading API keys…" isEmpty={isEmptyList} empty={<p className="text-sm text-muted">No one has an API key.</p>}>
        {(list) => <KeyList keys={list} showOwner onRevoke={revoke} />}
      </DataView>
    </Section>
  );
}
