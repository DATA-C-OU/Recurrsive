import type { ReactNode } from 'react';
import { partAddress } from '@/lib/pages';

/**
 * A part of a page that runs the window's width: what it is called, what is
 * said under that, and what it shows. It has an address, so a link and the
 * site's search lead to it; `isQuiet` sets it apart from the one before.
 */
export function Band({ title, says, id = partAddress(title), isQuiet = false, children }: { title: string; says?: ReactNode; id?: string; isQuiet?: boolean; children: ReactNode }) {
  return (
    <section id={id} className={isQuiet ? 'band band-quiet' : 'band'}>
      <div className="container">
        <div className="band-head">
          <h2>{title}</h2>
          {says && <p>{says}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}
