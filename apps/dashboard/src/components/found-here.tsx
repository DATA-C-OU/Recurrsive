/**
 * @module FoundHere
 *
 * What a rule found in the projects of this workspace and what people
 * decided of it: how it does on their own code, beside how sure it is of
 * anybody's. It is what a rule is kept, or switched off, for.
 */

import Link from 'next/link';
import type { FoundInProject } from '@/lib/api';
import { plural } from '@/lib/format';

type State = FoundInProject['state'];

/** What became of it, as it is said of one project or of several; the first is what still asks something. */
const BECAME: ReadonlyArray<readonly [State, string]> = [
  ['open', 'open'], ['accepted', 'accepted'], ['fixed', 'fixed'], ['false_positive', 'rejected as a false positive'], ['set_aside', 'not worth doing'],
];

/** `open in 3 projects (41 places), rejected as a false positive in 1`; empty when it found nothing. */
export function foundInWords(found: readonly FoundInProject[]): string {
  const said = BECAME.flatMap(([state, words]) => {
    const those = found.filter((f) => f.state === state);
    if (those.length === 0) return [];
    const places = those.reduce((sum, f) => sum + f.places, 0);
    return [{ words, count: those.length, places: state === 'open' ? ` (${plural(places, 'place')})` : '' }];
  });
  return said.map(({ words, count, places }, i) => `${words} in ${i === 0 ? plural(count, 'project') : count}${places}`).join(', ');
}

/** Each project it found something in, with the link to what it found. */
export function FoundHere({ found }: { found: readonly FoundInProject[] }) {
  if (found.length === 0) return <p className="text-muted">It has found nothing in the projects here.</p>;
  return (
    <div>
      <p className="font-medium text-ink">In the projects here</p>
      <ul className="mt-1 space-y-1">
        {found.map((f) => (
          <li key={f.opportunity} className="flex flex-wrap gap-x-2 text-muted">
            <Link href={`/projects/${encodeURIComponent(f.project.slug)}/opportunities/${encodeURIComponent(f.opportunity)}`} className="text-link">{f.project.name}</Link>
            <span>{BECAME.find(([state]) => state === f.state)![1]}{f.places > 0 && `, in ${plural(f.places, 'place')}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
