import { Fragment } from 'react';
import type { KnownName } from '@/lib/api';

/** What the rest of the world calls what a rule finds; an entry of a public catalog (CWE, WCAG) leads there. */
export function AlsoCalled({ names }: { names: readonly KnownName[] | undefined }) {
  if (!names || names.length === 0) return null;
  return (
    <span className="text-sm text-muted">
      Also called{' '}
      {names.map((k, i) => (
        <Fragment key={k.name}>
          {i > 0 && ', '}
          {k.address ? <a href={k.address} target="_blank" rel="noopener noreferrer" className="text-link">{k.name}</a> : k.name}
        </Fragment>
      ))}
    </span>
  );
}
