/**
 * @module Dashboard Auth Guard
 *
 * Client-side counterpart of `proxy.ts`: once the session is resolved it
 * sends signed-out visitors to /login and signed-in visitors away from the
 * public pages (to the `?redirect=` target when there is one).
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
  const redirectTarget = safeRedirectPath(searchParams.get('redirect'));

  useEffect(() => {
    if (loading) return;
    if (!user && !isPublic) {
      router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
    }
    if (user && isPublic) {
      router.replace(redirectTarget);
    }
  }, [user, loading, isPublic, router, pathname, redirectTarget]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-base">
        <LoadingState label="Checking your session…" />
      </div>
    );
  }

  // Redirect in progress — render nothing.
  if (!user && !isPublic) return null;
  if (user && isPublic) return null;

  return <>{children}</>;
}
