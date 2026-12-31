/**
 * @module First-run setup
 *
 * Creates the first admin account. Posts to `/api/auth/setup`, which calls
 * `POST /api/v1/setup` and signs the new admin in with the HttpOnly session
 * cookie. When the server requires a setup token (GET /api/v1/setup/status
 * → tokenRequired), the form asks for it.
 *
 * @packageDocumentation
 */

'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/hooks/useApi';
import { getSetupStatus } from '@/lib/api';
import { DataView } from '@/components/data-state';
import { AuthCard, AuthField, authButtonClass } from '@/components/auth-card';
import { Callout } from '@/components/callout';
import { sent, type Held } from '@/lib/sent';
import {
  EMAIL_MAX,
  PASSWORD_MAX,
  PASSWORD_MIN,
  USERNAME_HTML_PATTERN,
  USERNAME_MAX,
  USERNAME_MIN,
  validateEmail,
  validatePassword,
  validateUsername,
} from '@/lib/validation';

async function readMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string; error?: string };
    return body.message || body.error || `Setup failed (HTTP ${res.status})`;
  } catch {
    return `Setup failed (HTTP ${res.status})`;
  }
}

type Field = 'username' | 'email' | 'password' | 'confirmPassword' | 'setupToken';

function SetupForm({ tokenRequired }: { tokenRequired: boolean }) {
  const { refresh } = useAuth();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function validate(written: Record<Field, string>): boolean {
    const errors: Partial<Record<Field, string>> = {};
    const u = validateUsername(written.username);
    if (u) errors.username = u;
    const e = validateEmail(written.email);
    if (e) errors.email = e;
    const p = validatePassword(written.password);
    if (p) errors.password = p;
    if (written.password !== written.confirmPassword) errors.confirmPassword = 'Passwords do not match.';
    if (tokenRequired && !written.setupToken) errors.setupToken = 'The setup token is required.';
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(held: Held) {
    const written = {
      username: held('username', setUsername).trim(),
      email: held('email', setEmail).trim(),
      password: held('password', setPassword),
      confirmPassword: held('confirmPassword', setConfirmPassword),
      setupToken: held('setupToken', setSetupToken).trim(),
    };
    const shown = held('displayName', setDisplayName).trim();
    setError(null);
    if (!validate(written)) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        signal: AbortSignal.timeout(45_000),
        body: JSON.stringify({
          username: written.username,
          email: written.email,
          password: written.password,
          ...(shown ? { displayName: shown } : {}),
          ...(tokenRequired ? { setupToken: written.setupToken } : {}),
        }),
      });
      if (!res.ok) {
        setError(await readMessage(res));
        return;
      }
      // The session cookie is set; AuthGuard moves the new admin to the dashboard.
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? `Network error: ${err.message}` : 'Network error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <h2 className="mb-1 text-lg font-semibold text-ink">Create the admin account</h2>
      <p className="mb-6 text-sm text-muted">This is the first account on this server. You can invite others afterwards.</p>
      <form onSubmit={(e) => sent(e, handleSubmit)} className="space-y-4" noValidate>
        {tokenRequired && (
          <AuthField
            id="setup-token"
            label="Setup token"
            hint="The SETUP_TOKEN value from the server's environment."
            error={fieldErrors.setupToken}
            inputProps={{ name: 'setupToken', type: 'password', value: setupToken, onChange: (e) => setSetupToken(e.target.value), autoComplete: 'off', required: true }}
          />
        )}
        <AuthField
          id="setup-username"
          label="Username"
          hint={`${USERNAME_MIN}–${USERNAME_MAX} characters: letters, digits, . _ @ -`}
          error={fieldErrors.username}
          inputProps={{
            name: 'username',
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
          id="setup-email"
          label="Email"
          error={fieldErrors.email}
          inputProps={{ name: 'email', type: 'email', value: email, onChange: (e) => setEmail(e.target.value), required: true, maxLength: EMAIL_MAX, autoComplete: 'email' }}
        />
        <AuthField
          id="setup-display-name"
          label="Display name (optional)"
          inputProps={{ name: 'displayName', value: displayName, onChange: (e) => setDisplayName(e.target.value), autoComplete: 'name' }}
        />
        <AuthField
          id="setup-password"
          label="Password"
          hint={`At least ${PASSWORD_MIN} characters`}
          error={fieldErrors.password}
          inputProps={{
            name: 'password',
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
          id="setup-password-confirm"
          label="Confirm password"
          error={fieldErrors.confirmPassword}
          inputProps={{ name: 'confirmPassword', type: 'password', value: confirmPassword, onChange: (e) => setConfirmPassword(e.target.value), required: true, autoComplete: 'new-password' }}
        />
        {error && (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        )}
        <button type="submit" disabled={submitting} className={authButtonClass}>
          {submitting ? 'Creating account…' : 'Create admin account'}
        </button>
      </form>
    </>
  );
}

export default function SetupPage() {
  const router = useRouter();
  const status = useApi(() => getSetupStatus(), []);
  const done = status.data !== undefined && !status.data.setupRequired;

  // Setup already completed: sign in instead.
  useEffect(() => {
    if (done) router.replace('/login');
  }, [done, router]);

  return (
    <AuthCard title="Set up" subtitle="First-run setup">
      <DataView state={status} loadingLabel="Checking setup status…" errorTitle="Could not check setup status">
        {(s) => (s.setupRequired ? <SetupForm tokenRequired={s.tokenRequired} /> : <p className="text-sm text-muted">Setup is complete. Redirecting to sign in…</p>)}
      </DataView>
    </AuthCard>
  );
}
