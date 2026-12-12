/**
 * @module Dashboard Login Page
 *
 * Signs in through `/api/auth/login`, which stores the server's session
 * token in an HttpOnly cookie, or through an identity provider when the
 * server has one configured (`/api/auth/sso/<provider>/start`, which comes
 * back signed in or with `?sso_error=`). On success AuthGuard navigates to
 * the `?redirect=` target.
 *
 * @packageDocumentation
 */

'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { getSetupStatus, getSsoSignInProviders, type SsoSignInProvider } from '@/lib/api';
import { AuthCard, AuthField, authButtonClass } from '@/components/auth-card';
import { safeRedirectPath } from '@/lib/redirect';

/** Why a sign-in through an identity provider did not complete (`?sso_error=`), as the person is told. */
function ssoErrorMessage(reason: string, provider: string): string {
  const through = provider ? ` through ${provider}` : '';
  switch (reason) {
    case 'rejected':
      return `The sign-in${through} could not be verified. Try again; if it keeps failing, an admin should check the provider's certificate and addresses under SSO.`;
    case 'no_email':
      return `${provider || 'The identity provider'} sent no email address for you. An admin sets it to send your email (as the NameID or an attribute).`;
    case 'no_account':
      return `You have no account here, and accounts are not created automatically for people who sign in${through}. Ask an admin.`;
    case 'disabled':
      return 'Your account here is disabled. Ask an admin.';
    case 'conflict':
      return `Your email already has an account here that signs in another way (with a password, or through another provider). Sign in that way, or ask an admin to delete that account so that signing in${through} creates a new one.`;
    case 'expired':
      return 'That sign-in took too long or was started in another browser. Start again.';
    case 'unknown_provider':
      return 'That sign-in provider is no longer configured here.';
    default:
      return 'Single sign-on is not available right now. Try again, or sign in with your password.';
  }
}

export default function LoginPage() {
  const { login, submitting, error } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const logoutError = params.get('logout_error');
  const ssoError = params.get('sso_error');
  const redirect = safeRedirectPath(params.get('redirect'));
  const [providers, setProviders] = useState<SsoSignInProvider[]>([]);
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

  // Identity providers the server has, if any. None, or a server that cannot say: the password form alone.
  useEffect(() => {
    let cancelled = false;
    getSsoSignInProviders().then(
      (list) => { if (!cancelled) setProviders(list); },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    await login(username, password);
  }

  return (
    <AuthCard title="Sign in" subtitle="Engineering intelligence for your codebase">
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
        {ssoError && !error && (
          <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-200">
            {/* Only a provider the server has is named: the address must not be able to put words on this page */}
            {ssoErrorMessage(ssoError, providers.find((p) => p.displayName === params.get('sso_provider'))?.displayName ?? '')}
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
      {providers.length > 0 && (
        <div className="mt-6 border-t border-white/10 pt-6" data-testid="sso-providers">
          <p className="mb-3 text-center text-xs text-text-secondary">or with your organisation&apos;s account</p>
          <ul className="space-y-2">
            {providers.map((p) => (
              <li key={p.id}>
                {/* A navigation, not a fetch: the browser goes to the identity provider and comes back signed in */}
                <a
                  href={`/api/auth/sso/${encodeURIComponent(p.id)}/start?redirect=${encodeURIComponent(redirect)}`}
                  className="flex w-full items-center justify-center rounded-lg border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-medium text-text-primary hover:bg-white/10"
                >
                  Sign in with {p.displayName}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </AuthCard>
  );
}
