'use client';

/**
 * Your own account: password and the sessions signed in as you (your API
 * keys: components/api-keys.tsx). Reached from the avatar menu; the
 * workspace's settings are separate.
 */

import { useState, type FormEvent } from 'react';
import { LogOut } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { Section, inputClass } from '@/components/page';
import { ConfirmButton } from '@/components/confirm-button';
import { DataView, isEmptyList } from '@/components/data-state';
import { useApi } from '@/hooks/useApi';
import { changePassword, getSessions, revokeOtherSessions, revokeSession } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { formatDateTime, describeClient } from '@/lib/format';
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

export function ChangePasswordForm() {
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

export function SessionsPanel() {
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
        <ConfirmButton
          variant="secondary"
          consequence="Every other browser and device signed in to your account is signed out."
          confirm="Sign out everywhere else"
          keep="Cancel"
          onConfirm={() =>
            act(async () => {
              const r = await revokeOtherSessions();
              return `Signed out ${r.revoked} other session${r.revoked === 1 ? '' : 's'}.`;
            })
          }
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          Sign out everywhere else
        </ConfirmButton>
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

