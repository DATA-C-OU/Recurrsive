import type { ReactNode } from 'react';
import { Art, type ArtName } from '@/components/Picture';
import { partAddress } from '@/lib/pages';

/**
 * A part of a page that runs the window's width: what it is called, what is
 * said under that, and what it shows. It has an address, so a link and the
 * site's search lead to it; `isQuiet` sets it apart from the one before, and
 * `art` stands beside what it says.
 */
export function Band({ title, says, id = partAddress(title), isQuiet = false, art, children }: { title: string; says?: ReactNode; id?: string; isQuiet?: boolean; art?: ArtName; children: ReactNode }) {
  return (
    <section id={id} className={isQuiet ? 'band band-quiet' : 'band'}>
      <div className="container">
        <div className={art ? 'band-top' : undefined}>
          <div className="band-head">
            <h2>{title}</h2>
            {says && <p>{says}</p>}
          </div>
          {art && <Art name={art} />}
        </div>
        {children}
      </div>
    </section>
  );
}
