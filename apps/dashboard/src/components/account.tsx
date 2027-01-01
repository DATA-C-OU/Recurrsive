'use client';

/**
 * Your own account: password and the sessions signed in as you (your API
 * keys: components/api-keys.tsx). Reached from the avatar menu; the
 * workspace's settings are separate.
 */

import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { Section, inputClass } from '@/components/page';
import { ConfirmButton } from '@/components/confirm-button';
import { DataView, isEmptyList } from '@/components/data-state';
import { useApi } from '@/hooks/useApi';
import { changePassword, getSessions, revokeOtherSessions, revokeSession, type Session } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { describeClient, formatDateTime, plural } from '@/lib/format';
import { Tag } from '@/components/callout';
import { Feedback, type Result } from '@/components/feedback';
import { PASSWORD_MAX, PASSWORD_MIN, validatePassword } from '@/lib/validation';
import { sent, type Held } from '@/lib/sent';

// ─── Account ─────────────────────────────────────────────────────────────────

export function ChangePasswordForm() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function submit(held: Held) {
    const [now, wanted, again] = [held('current', setCurrent), held('next', setNext), held('confirm', setConfirm)];
    const invalid = (now === '' ? 'Enter your current password.' : null)
      ?? validatePassword(wanted)
      ?? (wanted !== again ? 'The new passwords do not match.' : null);
    if (invalid) {
      setResult({ ok: false, message: invalid });
      return;
    }
    setSaving(true);
    setResult(null);
    try {
      await changePassword(now, wanted);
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
    <form onSubmit={(e) => sent(e, submit)} className="grid gap-3 @3xl/page:grid-cols-3" noValidate aria-label="Change password">
      <label className="text-xs text-muted">
        <span className="mb-1 block">Current password</span>
        <input name="current" required type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={inputClass} />
      </label>
      <label className="text-xs text-muted">
        <span className="mb-1 block">New password ({PASSWORD_MIN}+ characters)</span>
        <input
          name="next"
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
      <label className="text-xs text-muted">
        <span className="mb-1 block">Confirm new password</span>
        <input name="confirm" required type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} />
      </label>
      <div className="flex flex-wrap items-center gap-3 @3xl/page:col-span-3">
        <button type="submit" disabled={saving} className={buttonClass('primary')}>
          {saving ? 'Saving…' : 'Change password'}
        </button>
        <Feedback result={result} />
      </div>
    </form>
  );
}

/** How a session was opened, in words. */
function openedBy(s: Session): string {
  switch (s.method) {
    case 'sso': return s.provider ? `through ${s.provider}` : 'through single sign-on';
    case 'invite': return 'by an invitation';
    case 'link': return 'by a link to a new password';
    case 'setup': return 'at first-run setup';
    case 'terminal': return 'from a terminal on this computer';
    default: return 'with a password';
  }
}

/** Browsers and devices signed in to an account, each with the button that signs it out. */
export function SessionList({ sessions, onSignOut }: { sessions: readonly Session[]; onSignOut: (s: Session) => void }) {
  return (
    <ul className="divide-y divide-line">
      {sessions.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
          <div className="min-w-0">
            <p className="text-ink" title={s.user_agent ?? undefined}>
              {describeClient(s.user_agent)}
              {s.current && <Tag tone="info" className="ml-2">this browser</Tag>}
            </p>
            <p className="text-xs text-muted">
              {s.ip_address ?? 'unknown address'} · signed in {formatDateTime(s.created_at)} {openedBy(s)} · last seen {formatDateTime(s.last_seen_at)} · expires{' '}
              {formatDateTime(s.expires_at)}
            </p>
          </div>
          {!s.current && (
            <button type="button" onClick={() => onSignOut(s)} className={buttonClass('secondary', 'sm')} aria-label={`Sign out ${describeClient(s.user_agent)} from ${s.ip_address ?? 'an unknown address'}`}>
              Sign out
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function SessionsPanel() {
  const sessions = useApi(() => getSessions(), []);
  const [result, setResult] = useState<Result | null>(null);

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
          onConfirm={() => act(async () => `Signed out ${plural((await revokeOtherSessions()).revoked, 'other session')}.`)}
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          Sign out everywhere else
        </ConfirmButton>
      }
    >
      <Feedback result={result} />
      <DataView state={sessions} loadingLabel="Loading sessions…" isEmpty={isEmptyList} empty={<p className="text-sm text-muted">No sessions.</p>}>
        {(list) => <SessionList sessions={list} onSignOut={(s) => void act(async () => { await revokeSession(s.id); return 'Session signed out.'; })} />}
      </DataView>
    </Section>
  );
}
