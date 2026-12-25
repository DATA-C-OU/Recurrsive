"use client";

/**
 * @module Code
 *
 * A place in the project's code: its file, its lines as they were in the
 * analyzed commit with what the result points at marked, and the way to it
 * on the repository's host. The one way code is shown on every page.
 */

import { Fragment, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import clsx from 'clsx';
import { CopyButton } from '@/components/copy-button';
import { SeverityBadge } from '@/components/category-badge';
import type { CodeExcerpt, PlaceWithCode } from '@/lib/api';
import { codeLanguageOf } from '@/lib/code-language';
import type { CodeKind, CodePiece } from '@/lib/highlight';
import { plural } from '@/lib/format';

/** The lines a place points at; none when it names no line. */
const linesOf = ({ start_line: from, end_line: to, marks }: Pick<PlaceWithCode, 'start_line' | 'end_line' | 'marks'>) => marks ?? (from === undefined ? [] : [{ from, to: Math.max(from, to ?? from) }]);

/** Stretches of lines named one by one, at most, as the server names them. */
const STRETCHES_NAMED = 4;

/** A place as the product writes it everywhere: `src/a.ts`, `src/a.ts:12`, `src/a.ts:12–14`, `src/a.ts:12, 15–17`. */
export function placeName(place: Pick<PlaceWithCode, 'file' | 'start_line' | 'end_line' | 'about' | 'marks'>): string {
  if (place.about?.kind === 'project') return 'The whole project';
  const lines = linesOf(place);
  const [first, last] = [lines[0], lines.at(-1)];
  if (!first || !last || place.about) return place.file;
  const named = lines.length <= STRETCHES_NAMED ? lines : [{ from: first.from, to: last.to }];
  return `${place.file}:${named.map(({ from, to }) => (to > from ? `${from}–${to}` : `${from}`)).join(', ')}`;
}

/**
 * A place's name, or any path, as text that wraps where a path may and never
 * within a line number: after a slash first, and each stretch of lines it
 * ends with (":929–936", then "15–17") stays whole, so four stretches of a
 * long file still fit a phone. Seen in production: a long path wrapped as
 * "…/add_agent_form.tsx:92" and "9–936", which reads as line 92. Every page
 * writes a place through this; `strong` sets the file's own name and its
 * lines apart from the directories before it.
 */
export function PlaceText({ name, strong = false }: { name: string; strong?: boolean }) {
  const at = name.search(/:\d[\d–\-, ]*$/);
  const [path, lines] = at < 0 ? [name, ''] : [name.slice(0, at), name.slice(at)];
  const cut = path.lastIndexOf('/') + 1;
  const directories = path.slice(0, cut).split('/').slice(0, -1);
  const stretches = lines ? lines.split(', ') : [];
  return (
    <>
      {directories.map((part, i) => <Fragment key={`${i}-${part}`}>{part}/<wbr /></Fragment>)}
      <span className={strong ? 'font-semibold text-ink' : undefined}>
        {path.slice(cut)}
        {stretches.length > 0 && (
          <span data-testid="place-lines">
            {stretches.map((stretch, i) => (
              <Fragment key={`${i}-${stretch}`}>
                <span className="whitespace-nowrap">{stretch}{i < stretches.length - 1 && ','}</span>
                {i < stretches.length - 1 && ' '}
              </Fragment>
            ))}
          </span>
        )}
      </span>
    </>
  );
}

/** How many places of a result these show: neighbors shown as one are counted each. */
export const placeCount = (places: readonly PlaceWithCode[]): number => places.reduce((n, p) => n + (p.places ?? 1), 0);

/** The site an address opens, as a person names it. */
function hostName(url: string): string {
  const host = new URL(url).host;
  return { 'github.com': 'GitHub', 'gitlab.com': 'GitLab', 'bitbucket.org': 'Bitbucket', 'codeberg.org': 'Codeberg' }[host] ?? host;
}

const COLOR: Record<CodeKind, string> = {
  keyword: 'text-code-keyword',
  string: 'text-code-string',
  number: 'text-code-number',
  comment: 'text-code-comment',
  name: 'text-code-name',
};

/** The lines before and after what is left out: each is read on its own, so a string cut in one does not color the other. */
function stretchesOf({ lines, gap }: CodeExcerpt): Array<CodeExcerpt['lines']> {
  return gap ? [lines.filter((l) => l.n < gap.from), lines.filter((l) => l.n > gap.to)] : [lines];
}

/** Each line's colored pieces by its number, once the grammars are loaded; the plain text until then, and for a language without one. */
function useColors(code: CodeExcerpt, file: string): ReadonlyMap<number, CodePiece[]> {
  const [colors, setColors] = useState<ReadonlyMap<number, CodePiece[]>>(new Map());
  useEffect(() => {
    const language = codeLanguageOf(file);
    if (!language) return;
    let shown = true;
    void import('@/lib/highlight').then(({ highlightLines }) => {
      if (!shown) return;
      setColors(new Map(stretchesOf(code).flatMap((lines) => {
        const pieces = highlightLines(lines.map((l) => l.text), language);
        return lines.map((l, i): [number, CodePiece[]] => [l.n, pieces[i] ?? [{ text: l.text }]]);
      })));
    }, () => undefined); // the grammars could not be loaded: the code is there, in one color
    return () => {
      shown = false;
    };
  }, [code, file]);
  return colors;
}

/** What can be done with a place, at the end of its bar. */
const ON_THE_BAR = 'inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-1 rounded-md px-1.5 text-xs text-muted hover:bg-raised hover:text-ink';

function PlaceBar({ place }: { place: PlaceWithCode }) {
  const name = placeName(place);
  const note = place.about?.kind === 'file' ? plural(place.about.lines, 'line') : place.about?.kind === 'missing' ? 'missing' : null;
  // What an editor opens: the first line, without the range
  const opens = place.start_line === undefined || place.about ? place.file : `${place.file}:${place.start_line}`;
  return (
    <div className="flex items-center gap-1 py-1 pl-3 pr-1.5">
      <code className="min-w-0 flex-1 py-1 text-xs wrap-anywhere text-muted">
        <PlaceText name={name} strong />
        {note && <span className="font-sans"> · {note}</span>}
      </code>
      {/* Its own severity, when it is not what it is listed under says: of three commands, the one request data reaches */}
      {place.severity && <span className="shrink-0 px-1.5"><SeverityBadge severity={place.severity} /></span>}
      {place.about?.kind !== 'project' && <CopyButton text={opens} name={opens} className={ON_THE_BAR} />}
      {place.url && (
        <a
          href={place.url}
          target="_blank"
          rel="noopener noreferrer"
          className={ON_THE_BAR}
          aria-label={`Open ${name} on ${hostName(place.url)}`}
        >
          {hostName(place.url)}
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

/** Marked lines drawn on a tint, at most: past them a line at their side says the same without coloring the whole block. */
const MOST_TINTED = 6;

/** A place, with its code when it was kept; its name and address alone when it was not. */
export function CodeBlock({ place }: { place: PlaceWithCode }) {
  return (
    <div className="overflow-hidden rounded-lg border border-edge bg-code">
      <PlaceBar place={place} />
      {place.code && <CodeLines place={place} code={place.code} />}
    </div>
  );
}

function CodeLines({ place, code }: { place: PlaceWithCode; code: CodeExcerpt }) {
  const colors = useColors(code, place.file);
  const pointed = linesOf(place);
  const tint = pointed.reduce((n, { from, to }) => n + to - from + 1, 0) <= MOST_TINTED;
  const digits = String(code.lines.at(-1)?.n ?? 0).length;
  return (
    // A scrolling area is reached by the keyboard, and says what it holds
    <div
      role="region"
      aria-label={`Code at ${placeName(place)}`}
      tabIndex={0}
      className="overflow-x-auto border-t border-edge py-1.5 text-xs leading-5"
    >
      <code className="block w-max min-w-full">
        {code.lines.map((l) => {
          const marked = pointed.some(({ from, to }) => l.n >= from && l.n <= to);
          return (
            <span key={l.n} className="block">
              {code.gap && l.n === code.gap.to + 1 && (
                <span className="my-1 block border-y border-dashed border-edge bg-surface px-3 py-0.5 font-sans text-muted">
                  {plural(code.gap.to - code.gap.from + 1, 'line')} not shown ({code.gap.from}–{code.gap.to})
                </span>
              )}
              <span className={clsx('flex border-l-2', marked ? 'border-code-mark' : 'border-transparent', marked && tint && 'bg-code-mark/10')} data-marked={marked || undefined}>
                <span className="shrink-0 select-none pl-2.5 pr-3 text-right text-faint" style={{ minWidth: `calc(${digits}ch + 1.375rem)` }} aria-hidden="true">
                  {l.n}
                </span>
                <span className="whitespace-pre pr-4 text-ink">
                  {pointed.some(({ from }) => from === l.n) && <span className="sr-only">Line {l.n}: </span>}
                  {(colors.get(l.n) ?? [{ text: l.text }]).map((piece, i) => (piece.kind ? <span key={i} className={COLOR[piece.kind]}>{piece.text}</span> : piece.text))}
                  {l.text === '' && ' '}
                </span>
              </span>
            </span>
          );
        })}
      </code>
    </div>
  );
}
