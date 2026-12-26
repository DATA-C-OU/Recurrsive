/**
 * What the product shows, drawn as it draws it, from what it said
 * (lib/results.ts): a place with its code, an opportunity, a change and the
 * words of the command line.
 */

import { Fragment, type ReactNode } from 'react';
import { percent, type ChangedLine, type Piece, type Place, type ShownOpportunity } from '@/lib/results';

/** Each line of code ends as a line does, so what is copied, or read without the styles, keeps its lines. */
const END = '\n';

const Colored = ({ pieces }: { pieces: readonly Piece[] }) => pieces.map((p, i) => (p.kind ? <span key={i} className={`code-${p.kind}`}>{p.text}</span> : p.text));

/** Text as the rules write it: what stands between backticks is code. */
export function Inline({ text }: { text: string }) {
  return text.split(/(`[^`]+`)/).map((part, i) => (part.startsWith('`') && part.endsWith('`') && part.length > 2 ? <code key={i} className="inline-code">{part.slice(1, -1)}</code> : part));
}

/** The word says it; the color goes with it. */
export function Severity({ severity }: { severity: string }) {
  return <span className={`severity severity-${severity}`}>{severity[0]!.toUpperCase() + severity.slice(1)}</span>;
}

/** A place with the lines around it, those pointed at marked, leading to it where the code is. */
export function PlaceShown({ place }: { place: Place }) {
  const points = (n: number) => place.marks?.some((m) => n >= m.from && n <= m.to) ?? false;
  return (
    <figure className="place">
      <figcaption>
        {place.url ? <a href={place.url} target="_blank" rel="noopener noreferrer">{place.name}</a> : <span>{place.name}{place.about?.kind === 'missing' ? ' · missing' : ''}</span>}
        {place.severity && <Severity severity={place.severity} />}
      </figcaption>
      {place.lines && (
        <pre className="lines" role="region" aria-label={`Code at ${place.name}`} tabIndex={0}>
          <code>
            {place.lines.map((l) => (
              <Fragment key={l.n}>
                {place.gap && l.n === place.gap.to + 1 && <span className="lines-gap">lines {place.gap.from}–{place.gap.to} not shown{END}</span>}
                <span className={points(l.n) ? 'line line-marked' : 'line'}>
                  <span className="line-n" aria-hidden="true">{l.n}</span>
                  <span className="line-text"><Colored pieces={l.pieces} /></span>
                  {END}
                </span>
              </Fragment>
            ))}
          </code>
        </pre>
      )}
    </figure>
  );
}

/** Severity, kind of work, rank, effort and confidence, as they stand under an opportunity's title. */
export function Facts({ o, of }: { o: ShownOpportunity; of: number }) {
  return (
    <p className="facts">
      <Severity severity={o.severity} />
      <span>{o.category.replaceAll('_', ' ')}</span>
      <span>Rank {o.rank} of {of}</span>
      <span>{o.hours} h of effort</span>
      <span>{percent(o.confidence)} confidence</span>
    </p>
  );
}

/** The sign of a line of a change; none for one that stays. */
const SIGN: Readonly<Record<string, string>> = { removed: '-', added: '+' };

/** Lines taken out and put in, as a person reviews them, among those that stay when they are given. */
export function Change({ file, lines }: { file: string; lines: readonly ChangedLine[] }) {
  return (
    <figure className="place">
      <figcaption><span>{file}</span></figcaption>
      <pre className="lines" role="region" aria-label={`The change to ${file}`} tabIndex={0}>
        <code>
          {lines.map((l, i) => (
            <span key={i} className={`line line-${l.is}`}>
              {l.n !== undefined && <span className="line-n" aria-hidden="true">{l.n}</span>}
              <span className="line-sign">{SIGN[l.is] ?? ' '}</span>
              <span className="line-text"><Colored pieces={l.pieces} /></span>
              {END}
            </span>
          ))}
        </code>
      </pre>
    </figure>
  );
}

/** A command, and the words it printed. */
export function Printed({ command, children }: { command: string; children: string }) {
  return (
    <figure className="place">
      <figcaption><span><span aria-hidden="true">$ </span>{command}</span></figcaption>
      <pre className="printed" role="region" aria-label={`What ${command} prints`} tabIndex={0}>{children}</pre>
    </figure>
  );
}
