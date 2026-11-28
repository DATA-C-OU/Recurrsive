/**
 * @module Dashboard Login Page
 *
 * Signs in through `/api/auth/login`, which stores the server's session
 * token in an HttpOnly cookie. On success AuthGuard navigates to the
 * `?redirect=` target.
 *
 * @packageDocumentation
 */

'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { getSetupStatus } from '@/lib/api';
import { AuthCard, AuthField, authButtonClass } from '@/components/auth-card';

export default function LoginPage() {
  const { login, submitting, error } = useAuth();
  const router = useRouter();
  const logoutError = useSearchParams().get('logout_error');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [setupCheckError, setSetupCheckError] = useState<string | null>(null);

  // Fresh install: send the visitor to first-run setup instead of a login that cannot succeed.
  useEffect(() => {
    let cancelled = false;
    getSetupStatus().then(
      (status) => {
        if (!cancelled && status.setupRequired) router.replace('/setup');
      },
      (err: unknown) => {
        if (!cancelled) setSetupCheckError(err instanceof Error ? err.message : String(err));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await login(username, password);
  }

  return (
    <AuthCard subtitle="Engineering intelligence for your codebase">
      <h2 className="mb-6 text-lg font-semibold text-text-primary">Sign in</h2>
      <form onSubmit={handleSubmit} className="space-y-4">
        <AuthField
          id="login-username"
          label="Username"
          inputProps={{ value: username, onChange: (e) => setUsername(e.target.value), required: true, autoComplete: 'username' }}
        />
        <AuthField
          id="login-password"
          label="Password"
          inputProps={{
            type: 'password',
            value: password,
            onChange: (e) => setPassword(e.target.value),
            required: true,
            autoComplete: 'current-password',
          }}
        />
        {error && (
          <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-200">
            {error}
          </div>
        )}
        {logoutError && !error && (
          <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-100">
            You are signed out in this browser, but the server could not confirm the session was revoked: {logoutError}
          </div>
        )}
        {setupCheckError && !error && (
          <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-100">
            Could not reach the API server to check setup status: {setupCheckError}
          </div>
        )}
        <button type="submit" disabled={submitting} className={authButtonClass}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </AuthCard>
  );
}
