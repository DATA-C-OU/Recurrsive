/**
 * @module Dashboard Auth Guard
 *
 * Client-side counterpart of `proxy.ts`: once the session is resolved it
 * sends signed-out visitors to /login and signed-in visitors away from the
 * sign-in pages (to the `?redirect=` target when there is one). An invite
 * link is shown to whoever opens it: someone already signed in is told the
 * invite is for a new account, never sent elsewhere without a word.
 *
 * @packageDocumentation
 */

'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { safeRedirectPath } from '@/lib/redirect';
import { LoadingState } from '@/components/data-state';

/** Path prefixes that don't require authentication. */
const PUBLIC_PREFIXES = ['/login', '/setup', '/invite'];

export function AuthGuard({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();

  const isPublic = PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'));
  /** Sign-in pages have nothing for someone signed in; the invite page does (see above). */
  const leavesWhenSignedIn = isPublic && !pathname.startsWith('/invite/');
  const redirectTarget = safeRedirectPath(searchParams.get('redirect'));

  useEffect(() => {
    if (loading) return;
    if (!user && !isPublic) {
      router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
    }
    if (user && leavesWhenSignedIn) {
      router.replace(redirectTarget);
    }
  }, [user, loading, isPublic, leavesWhenSignedIn, router, pathname, redirectTarget]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <LoadingState label="Checking your session…" />
      </div>
    );
  }

  // Redirect in progress — render nothing.
  if (!user && !isPublic) return null;
  if (user && leavesWhenSignedIn) return null;

  return <>{children}</>;
}
