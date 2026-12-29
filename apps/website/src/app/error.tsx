'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { PRODUCT } from '@/lib/product';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(`[${PRODUCT.name}] Unhandled error:`, error);
  }, [error]);

  return (
    <section className="section">
      <div className="container site-message">
        <h1>This page could not be shown</h1>
        <p>
          Something went wrong, and nothing reports it by itself. Try again; if it keeps happening,{' '}
          <Link href="/contact">tell us what you were doing</Link>.
        </p>
        {error.message && <pre className="code-block" tabIndex={0} aria-label="The error"><code>{error.message}</code></pre>}
        <div className="site-message-actions">
          <button type="button" onClick={reset} className="btn btn-primary">Try again</button>
          <Link href="/" className="btn btn-secondary">Go to the home page</Link>
        </div>
      </div>
    </section>
  );
}
