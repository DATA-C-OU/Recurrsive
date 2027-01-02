'use client';

/**
 * What a page shows when it failed while being drawn. The error itself goes to
 * the browser's console for whoever investigates; the person is told what
 * they can do, and given the reference the server logged it under.
 */

import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useEffect } from 'react';
import Link from 'next/link';
import { buttonClass } from '@/components/button-class';
import { TabTitle } from '@/components/tab-title';
import { TellUs } from '@/components/tell-us';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[Dashboard Error Boundary]', error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6">
      <TabTitle title="This page could not be shown" />
      <div className="card w-full max-w-lg p-8 text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-danger/10">
          <AlertTriangle className="h-8 w-8 text-danger" aria-hidden="true" />
        </div>
        <h1 className="mb-2 text-xl font-semibold text-ink">This page could not be shown</h1>
        <p className="mb-6 text-sm leading-relaxed text-muted">
          Something failed while drawing it. Trying again usually works; if it keeps failing, <TellUs>tell us</TellUs>, or your administrator
          {error.digest ? (
            <>
              {' '}with this reference: <code className="text-ink">{error.digest}</code>
            </>
          ) : null}
          .
        </p>
        <div className="flex justify-center gap-3">
          <button type="button" onClick={reset} className={buttonClass('primary')}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Try again
          </button>
          <Link href="/" className={buttonClass('secondary')}>
            Back to projects
          </Link>
        </div>
      </div>
    </div>
  );
}
