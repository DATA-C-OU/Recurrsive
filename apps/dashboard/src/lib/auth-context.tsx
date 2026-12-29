/**
 * @module Dashboard Auth Context
 *
 * Holds the signed-in user. The session token itself is never visible to
 * browser code: it lives in an HttpOnly cookie managed by the dashboard's
 * route handlers (`/api/auth/*`), which talk to the API server.
 *
 * - On mount the provider asks `GET /api/auth/session` who is signed in
 *   (the route validates the cookie with `GET /api/v1/auth/me`).
 * - `login` posts to `/api/auth/login`, which sets the cookie.
 * - `logout` posts to `/api/auth/logout`, which revokes the server-side
 *   session (`POST /api/v1/auth/logout`) and clears the cookie.
 *
 * @packageDocumentation
 */

'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { gotNoAnswer, noAnswer, NOT_ANSWERING, onServerBack } from '@/lib/server-away';

/** Role levels matching the server RBAC system. */
export type Role = 'admin' | 'analyst' | 'viewer';

/** Authenticated user information. */
export interface AuthUser {
  readonly userId: string;
  readonly username: string;
  readonly role: Role;
  readonly displayName?: string;
}

/** Outcome of signing out. */
export interface LogoutResult {
  /** True when the server confirmed the session is revoked. */
  readonly revoked: boolean;
  /** Why the server-side revocation could not be confirmed. */
  readonly message: string | null;
}

/** Auth context value exposed to consumers. */
export interface AuthContextValue {
  /** Current user, or null if not authenticated. */
  readonly user: AuthUser | null;
  /** True while the initial session check is in flight. */
  readonly loading: boolean;
  /** True while a login request is in flight. */
  readonly submitting: boolean;
  /** Last auth error message, or null. */
  readonly error: string | null;
  /** Authenticate with username/password. */
  login(username: string, password: string): Promise<boolean>;
  /** End the session on the server and clear the cookie. */
  logout(): Promise<LogoutResult>;
  /** Re-read the session (after setup or a link set the cookie). */
  refresh(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Hook to access the current auth context. Throws if used outside AuthProvider. */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within <AuthProvider>');
  return ctx;
}

interface ServerUser {
  id?: unknown;
  username?: unknown;
  role?: unknown;
  displayName?: unknown;
}

/** Map the server's user object to `AuthUser`; null when it lacks an id or role. */
export function toAuthUser(raw: unknown): AuthUser | null {
  if (!raw || typeof raw !== 'object') return null;
  const u = raw as ServerUser;
  if (typeof u.id !== 'string' || (u.role !== 'admin' && u.role !== 'analyst' && u.role !== 'viewer')) return null;
  return {
    userId: u.id,
    username: typeof u.username === 'string' ? u.username : u.id,
    role: u.role,
    displayName: typeof u.displayName === 'string' ? u.displayName : undefined,
  };
}

async function readMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { message?: unknown; error?: unknown };
    if (typeof body.message === 'string' && body.message) return body.message;
    if (typeof body.error === 'string' && body.error) return body.error;
  } catch {
    // fall through
  }
  return `${fallback} (HTTP ${res.status})`;
}

/** Nobody could say who is signed in: that is not "nobody is". */
class NoAnswer extends Error {}

async function fetchSession(): Promise<AuthUser | null> {
  const res = await fetch('/api/auth/session', { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(45_000) }).catch(() => {
    throw new NoAnswer(NOT_ANSWERING);
  });
  if (gotNoAnswer(res)) throw new NoAnswer(NOT_ANSWERING);
  if (!res.ok) throw new Error(await readMessage(res, 'Could not check the session'));
  const body = (await res.json()) as { data?: { user?: unknown } };
  return toAuthUser(body.data?.user);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [resolving, setResolving] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Asked until somebody answers: a server that restarts signs nobody out, and the page that was opened comes when it is back
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (!resolving) return;
    let canceled = false;
    let stop: (() => void) | undefined;
    fetchSession().then(
      (u) => {
        if (canceled) return;
        setUser(u);
        setResolving(false);
      },
      (err: unknown) => {
        if (canceled) return;
        if (err instanceof NoAnswer) {
          stop = onServerBack(() => setAsked((n) => n + 1));
          noAnswer();
          return;
        }
        setUser(null);
        setError(err instanceof Error ? err.message : String(err));
        setResolving(false);
      },
    );
    return () => {
      canceled = true;
      stop?.();
    };
  }, [resolving, asked]);

  const refresh = useCallback(async () => {
    try {
      setUser(await fetchSession());
      setError(null);
    } catch (err) {
      // Asked again until somebody can say, as when the page was opened
      if (err instanceof NoAnswer) return setResolving(true);
      setUser(null);
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const login = useCallback(async (username: string, password: string): Promise<boolean> => {
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password }),
        credentials: 'same-origin',
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) {
        if (gotNoAnswer(res)) noAnswer();
        setError(gotNoAnswer(res) ? NOT_ANSWERING : await readMessage(res, 'Sign-in failed'));
        return false;
      }
      const body = (await res.json()) as { data?: { user?: unknown } };
      const signedIn = toAuthUser(body.data?.user) ?? (await fetchSession());
      if (!signedIn) {
        setError('Signed in, but the server did not return the user.');
        return false;
      }
      setUser(signedIn);
      return true;
    } catch {
      noAnswer();
      setError(NOT_ANSWERING);
      return false;
    } finally {
      setSubmitting(false);
    }
  }, []);

  const logout = useCallback(async (): Promise<LogoutResult> => {
    let result: LogoutResult = { revoked: false, message: 'The dashboard could not be reached to sign out.' };
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', signal: AbortSignal.timeout(45_000) });
      if (res.ok) {
        const body = (await res.json()) as { data?: { revoked?: boolean; message?: string | null } };
        result = { revoked: body.data?.revoked === true, message: body.data?.message ?? null };
      } else {
        result = { revoked: false, message: await readMessage(res, 'Sign-out failed') };
      }
    } catch {
      // keep the default result
    }
    setUser(null);
    setError(null);
    return result;
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading: resolving, submitting, error, login, logout, refresh }),
    [user, resolving, submitting, error, login, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
