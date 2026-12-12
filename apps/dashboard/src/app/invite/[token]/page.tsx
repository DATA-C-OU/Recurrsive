/**
 * @module Invite acceptance
 *
 * Public page where an invited person chooses a username and password.
 * Acceptance goes through `/api/auth/invites/:token/accept`, which signs
 * the new user in with the HttpOnly session cookie.
 *
 * @packageDocumentation
 */

'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/hooks/useApi';
import { useRouteParam } from '@/hooks/useRouteParam';
import { validateInvite } from '@/lib/api';
import { DataView } from '@/components/data-state';
import { AuthCard, AuthField, authButtonClass } from '@/components/auth-card';
import { formatDateTime } from '@/lib/format';
import {
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_HTML_PATTERN,
  USERNAME_MAX,
  USERNAME_MIN,
  validatePassword,
  validateUsername,
} from '@/lib/validation';

async function readMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string; error?: string };
    return body.message || body.error || `Request failed (HTTP ${res.status})`;
  } catch {
    return `Request failed (HTTP ${res.status})`;
  }
}

export default function AcceptInvitePage() {
  const token = useRouteParam('token');
  const router = useRouter();
  const { user, refresh, logout } = useAuth();
  const invite = useApi(() => validateInvite(token), [token]);

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  /** This page just created the account that is now signed in. */
  const [accepted, setAccepted] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const invalid =
      validateUsername(username.trim()) ??
      validatePassword(password) ??
      (password !== confirmPassword ? 'Passwords do not match.' : null);
    if (invalid) {
      setSubmitError(invalid);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(`/api/auth/invites/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        signal: AbortSignal.timeout(45_000),
        body: JSON.stringify({
          username: username.trim(),
          password,
          ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
        }),
      });
      if (!res.ok) {
        setSubmitError(await readMessage(res));
        return;
      }
      // The session cookie is set: the new account is signed in
      setAccepted(true);
      await refresh();
      router.replace('/');
    } catch (err) {
      setSubmitError(err instanceof Error ? `Network error: ${err.message}` : 'Network error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthCard title="Accept your invitation" subtitle="You have been invited to join Recurrsive">
      <DataView state={invite} loadingLabel="Checking your invite…" errorTitle="This invite link cannot be used">
        {(info) =>
          user && !accepted ? (
            // Someone signed in opened the link: the invite makes a new account, it does not change theirs
            <div className="space-y-4" data-testid="invite-signed-in">
              <h2 className="text-lg font-semibold text-text-primary">You are signed in as {user.username}</h2>
              <p className="text-sm text-text-secondary">
                This invite creates a new account for <span className="font-medium text-text-primary">{info.email}</span> with the{' '}
                <span className="font-medium text-text-primary">{info.role}</span> role. To accept it, sign out first; your own account stays as it is.
              </p>
              <button type="button" onClick={() => void logout()} className={authButtonClass}>
                Sign out and accept the invite
              </button>
              <p className="text-center text-sm text-text-secondary">
                <Link href="/" className="text-accent-purple hover:underline">
                  Stay signed in and go to the dashboard
                </Link>
              </p>
            </div>
          ) : (
          <>
            <h2 className="mb-2 text-lg font-semibold text-text-primary">Create your account</h2>
            <p className="mb-6 text-sm text-text-secondary">
              For <span className="font-medium text-text-primary">{info.email}</span> with the{' '}
              <span className="font-medium text-text-primary">{info.role}</span> role. Expires {formatDateTime(info.expiresAt)}.
            </p>
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <AuthField
                id="invite-username"
                label="Username"
                hint={`${USERNAME_MIN}–${USERNAME_MAX} characters: letters, digits, . _ @ -`}
                inputProps={{
                  value: username,
                  onChange: (e) => setUsername(e.target.value),
                  required: true,
                  minLength: USERNAME_MIN,
                  maxLength: USERNAME_MAX,
                  pattern: USERNAME_HTML_PATTERN,
                  autoComplete: 'username',
                }}
              />
              <AuthField
                id="invite-display-name"
                label="Display name (optional)"
                inputProps={{ value: displayName, onChange: (e) => setDisplayName(e.target.value), autoComplete: 'name' }}
              />
              <AuthField
                id="invite-password"
                label="Password"
                hint={`At least ${PASSWORD_MIN} characters`}
                inputProps={{
                  type: 'password',
                  value: password,
                  onChange: (e) => setPassword(e.target.value),
                  required: true,
                  minLength: PASSWORD_MIN,
                  maxLength: PASSWORD_MAX,
                  autoComplete: 'new-password',
                }}
              />
              <AuthField
                id="invite-password-confirm"
                label="Confirm password"
                inputProps={{
                  type: 'password',
                  value: confirmPassword,
                  onChange: (e) => setConfirmPassword(e.target.value),
                  required: true,
                  autoComplete: 'new-password',
                }}
              />
              {submitError && (
                <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-200">
                  {submitError}
                </div>
              )}
              <button type="submit" disabled={submitting} className={authButtonClass}>
                {submitting ? 'Creating account…' : 'Accept invite and create account'}
              </button>
            </form>
          </>
          )
        }
      </DataView>
      {invite.error && (
        <p className="mt-4 text-center text-sm">
          <Link href="/login" className="text-accent-purple hover:underline">
            Go to sign in
          </Link>
        </p>
      )}
    </AuthCard>
  );
}
