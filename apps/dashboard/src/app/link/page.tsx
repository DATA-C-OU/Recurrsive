/**
 * @module A link that lets a person in
 *
 * What someone sees who opens the link an admin handed them: to join, or to
 * choose a new password. The link's token follows the `#` of the address,
 * which the browser keeps to itself; it goes to the server in the body of a
 * request (`/api/auth/link`), which signs the person in with the HttpOnly
 * session cookie.
 *
 * The link the command line's `open` opens on a person's own computer asks
 * nothing of them: they are in, at the page it names (`?to=`).
 */

'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/hooks/useApi';
import { acceptLink, openLink, type OpenedLink } from '@/lib/api';
import { ApiError, errorMessage } from '@/lib/api/client';
import { AuthCard, AuthField, authButtonClass } from '@/components/auth-card';
import { Callout } from '@/components/callout';
import { DataView, LoadingState } from '@/components/data-state';
import { FromTheTerminal } from '@/components/from-the-terminal';
import { formatDateTime } from '@/lib/format';
import { safeRedirectPath } from '@/lib/redirect';
import { sent, type Held } from '@/lib/sent';
import { aRole } from '@/lib/navigation';
import { PASSWORD_MAX, PASSWORD_MIN, USERNAME_HTML_PATTERN, USERNAME_MAX, USERNAME_MIN, validatePassword, validateUsername } from '@/lib/validation';
import { usePersonal } from '@/lib/personal';
import { PRODUCT } from '@/lib/product';

function onHash(changed: () => void): () => void {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
}

/** What follows the `#`; undefined until the page is in a browser. */
const useHash = (): string | undefined => useSyncExternalStore(onHash, () => window.location.hash.slice(1), () => undefined);

const toSignIn = <p className="mt-4 text-center text-sm"><Link href="/login" className="text-link">Go to sign in</Link></p>;

/** Someone else is signed in here: the link is not about their account. */
function SignedInAs({ username, children }: { username: string; children: ReactNode }) {
  const { logout } = useAuth();
  return (
    <div className="space-y-4" data-testid="link-signed-in">
      <h2 className="text-lg font-semibold text-ink">You are signed in as {username}</h2>
      <p className="text-sm text-muted">{children} To go on, sign out first; your own account stays as it is.</p>
      <button type="button" onClick={() => void logout()} className={authButtonClass}>Sign out and go on</button>
      <p className="text-center text-sm"><Link href="/" className="text-link">Stay signed in and go to the dashboard</Link></p>
    </div>
  );
}

function ChooseForm({ token, link, onIn }: { token: string; link: OpenedLink; /** The link was used: whoever used it is signed in. */ onIn: () => Promise<void> }) {
  const joins = link.kind === 'join';
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(held: Held) {
    // Someone joining chooses a name; a new password is for the account the link names
    const [called, shown] = joins ? [held('username', setUsername).trim(), held('displayName', setDisplayName).trim()] : ['', ''];
    const [secret, same] = [held('password', setPassword), held('again', setAgain)];
    const invalid = (joins ? validateUsername(called) : null) ?? validatePassword(secret) ?? (secret === same ? null : 'The two passwords are not the same.');
    setError(invalid);
    if (invalid) return;
    setBusy(true);
    try {
      await acceptLink({ token, password: secret, ...(joins ? { username: called, ...(shown ? { displayName: shown } : {}) } : {}) });
      await onIn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2 className="mb-2 text-lg font-semibold text-ink">{joins ? 'Create your account' : 'Choose a new password'}</h2>
      <p className="mb-6 text-sm text-muted">
        For <span className="font-medium text-ink">{joins ? link.email : link.username}</span>{joins ? `, as ${aRole(link.role)}` : ` (${link.email}); it signs you out everywhere else`}. The link works once, until{' '}
        {formatDateTime(link.expiresAt)}.
      </p>
      <form onSubmit={(e) => sent(e, submit)} className="space-y-4" noValidate>
        {joins ? (
          <>
            <AuthField id="link-username" label="Username" hint={`${USERNAME_MIN} to ${USERNAME_MAX} characters: letters, digits, . _ @ -`}
              inputProps={{ name: 'username', value: username, onChange: (e) => setUsername(e.target.value), required: true, minLength: USERNAME_MIN, maxLength: USERNAME_MAX, pattern: USERNAME_HTML_PATTERN, autoComplete: 'username' }} />
            <AuthField id="link-display-name" label="Your name (optional)" inputProps={{ name: 'displayName', value: displayName, onChange: (e) => setDisplayName(e.target.value), autoComplete: 'name' }} />
          </>
        ) : (
          // Not shown, and read by a password manager: whose password it is about to keep
          <input type="text" name="username" autoComplete="username" value={link.username ?? ''} readOnly hidden />
        )}
        <AuthField id="link-password" label={joins ? 'Password' : 'New password'} hint={`At least ${PASSWORD_MIN} characters`}
          inputProps={{ name: 'password', type: 'password', value: password, onChange: (e) => setPassword(e.target.value), required: true, minLength: PASSWORD_MIN, maxLength: PASSWORD_MAX, autoComplete: 'new-password' }} />
        <AuthField id="link-password-again" label="The same password again"
          inputProps={{ name: 'again', type: 'password', value: again, onChange: (e) => setAgain(e.target.value), required: true, autoComplete: 'new-password' }} />
        {error && <Callout tone="danger" role="alert">{error}</Callout>}
        <button type="submit" disabled={busy} className={authButtonClass}>{busy ? 'One moment…' : joins ? 'Create the account and sign in' : 'Save the password and sign in'}</button>
      </form>
    </>
  );
}

/** On a person's own computer: the link lets them in as it is opened. */
function LetIn({ token, onIn }: { token: string; onIn: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  /** It works once: a page that is drawn twice uses it once. */
  const used = useRef(false);
  useEffect(() => {
    if (used.current) return;
    used.current = true;
    acceptLink({ token }).then(onIn).catch((err: unknown) => setError(errorMessage(err)));
  }, [token, onIn]);
  return error ? <Callout tone="warning" role="alert" title="This address cannot be used">{error}</Callout> : <LoadingState label="Opening…" />;
}

export default function LinkPage() {
  const token = useHash();
  const router = useRouter();
  const to = safeRedirectPath(useSearchParams().get('to'));
  const { user, refresh } = useAuth();
  const personal = usePersonal();
  const link = useApi(() => openLink(token ?? ''), [token], { enabled: Boolean(token) });
  /** This page has just signed the person in. */
  const [isIn, setIsIn] = useState(false);
  const onIn = async () => { setIsIn(true); await refresh(); router.replace(to); };
  // What was used once lets nobody else in, and there is no admin to ask: the terminal is
  if (personal && (token === '' || link.error instanceof ApiError)) return <FromTheTerminal />;
  const title = { join: `Join ${PRODUCT.name}`, password: 'Choose a new password', 'sign-in': PRODUCT.name };

  return (
    <AuthCard title={link.data ? title[link.data.kind] : PRODUCT.name} subtitle="What to fix first, with the evidence.">
      {token === undefined ? <LoadingState label="Reading the link…" /> : token === '' ? (
        <Callout tone="warning" role="alert" title="This link is not whole">Open all of the link you were given, with what follows the # at its end.</Callout>
      ) : link.error instanceof ApiError && link.error.code ? (
        // The server's reason (used, replaced, run out, the account is disabled) is the whole of it
        <Callout tone="warning" role="alert" title="This link cannot be used">{link.error.message}</Callout>
      ) : (
        <DataView state={link} loadingLabel="Reading the link…" errorTitle="The link could not be read">
          {(opened) => opened.kind === 'sign-in' ? <LetIn token={token} onIn={onIn} /> : user && !isIn && user.username !== opened.username ? (
            <SignedInAs username={user.username}>
              {opened.kind === 'join' ? `This link makes a new account, for ${opened.email}.` : `This link is for ${opened.username ?? opened.email} to choose a new password.`}
            </SignedInAs>
          ) : (
            <ChooseForm token={token} link={opened} onIn={onIn} />
          )}
        </DataView>
      )}
      {(token === '' || link.error) && toSignIn}
    </AuthCard>
  );
}
