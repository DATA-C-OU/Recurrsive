/**
 * @module Dashboard Auth Guard
 *
 * Client-side counterpart of `proxy.ts`: once the session is resolved it
 * sends signed-out visitors to /login and signed-in visitors away from the
 * sign-in pages (to the `?redirect=` target when there is one). The link an
 * admin handed over is shown to whoever opens it: someone already signed in
 * is told whom it is for, never sent elsewhere without a word.
 *
 * @packageDocumentation
 */

'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { isPublicPage } from '@/lib/public-pages';
import { safeRedirectPath } from '@/lib/redirect';
import { useServerAway } from '@/lib/server-away';
import { AuthCard } from '@/components/auth-card';
import { LoadingState } from '@/components/data-state';

export function AuthGuard({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const away = useServerAway();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();

  const isPublic = isPublicPage(pathname);
  /** Sign-in pages have nothing for someone signed in; the page of a link does (see above). */
  const leavesWhenSignedIn = isPublic && pathname !== '/link';
  const redirectTarget = safeRedirectPath(searchParams.get('redirect'));

  useEffect(() => {
    if (loading) return;
    if (!user && !isPublic) {
      // With what the address asks: the page they come back to is the one they were on
      const asked = searchParams.toString();
      router.replace(`/login?redirect=${encodeURIComponent(`${pathname}${asked ? `?${asked}` : ''}`)}`);
    }
    if (user && leavesWhenSignedIn) {
      router.replace(redirectTarget);
    }
  }, [user, loading, isPublic, leavesWhenSignedIn, router, pathname, searchParams, redirectTarget]);

  if (loading && away) {
    return (
      <AuthCard title="Not answering" subtitle="What to fix first, with the evidence.">
        <h2 className="text-lg font-semibold text-ink">The server is not answering</h2>
        <p role="status" className="mt-2 text-sm text-muted">It may be restarting, or this device may have no network. It is asked again every few seconds, and this page opens by itself when it answers.</p>
      </AuthCard>
    );
  }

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
