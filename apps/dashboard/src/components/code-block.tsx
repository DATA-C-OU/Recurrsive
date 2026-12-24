"use client";

/**
 * @module Code
 *
 * A place in the project's code: its file, its lines as they were in the
 * analyzed commit with what the result points at marked, and the way to it
 * on the repository's host. The one way code is shown on every page.
 */

import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import clsx from 'clsx';
import type { CodeExcerpt, PlaceWithCode } from '@/lib/api';
import { codeLanguageOf } from '@/lib/code-language';
import type { CodeKind, CodePiece } from '@/lib/highlight';
import { plural } from '@/lib/format';

/** A place as the product writes it everywhere: `src/a.ts`, `src/a.ts:12`, `src/a.ts:12–14`. */
export function placeName({ file, start_line: from, end_line: to, about }: Pick<PlaceWithCode, 'file' | 'start_line' | 'end_line' | 'about'>): string {
  if (about?.kind === 'project') return 'The whole project';
  if (from === undefined || about) return file;
  return to !== undefined && to > from ? `${file}:${from}–${to}` : `${file}:${from}`;
}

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

function CopyPlace({ name }: { name: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const Icon = copied ? Check : Copy;
  return (
    <button
      type="button"
      onClick={() => void navigator.clipboard.writeText(name).then(() => setCopied(true), () => undefined)}
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-secondary hover:bg-card-hover hover:text-text-primary"
      aria-label={`Copy ${name}`}
      title="Copy the path and line"
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="sr-only" role="status">{copied ? 'Copied' : ''}</span>
    </button>
  );
}

function PlaceBar({ place }: { place: PlaceWithCode }) {
  const name = placeName(place);
  const note = place.about?.kind === 'file' ? plural(place.about.lines, 'line') : place.about?.kind === 'missing' ? 'missing' : null;
  const cut = name.lastIndexOf('/') + 1;
  return (
    <div className="flex items-center gap-1 py-1 pl-3 pr-1.5">
      <code className="min-w-0 flex-1 py-1 text-xs wrap-anywhere text-text-secondary">
        {name.slice(0, cut)}
        <span className="font-semibold text-text-primary">{name.slice(cut)}</span>
        {note && <span className="font-sans"> · {note}</span>}
      </code>
      {/* What an editor opens: the first line, without the range */}
      {place.about?.kind !== 'project' && <CopyPlace name={place.start_line === undefined || place.about ? place.file : `${place.file}:${place.start_line}`} />}
      {place.url && (
        <a
          href={place.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs text-text-secondary hover:bg-card-hover hover:text-text-primary"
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
    <div className="overflow-hidden rounded-lg border border-border-light bg-code">
      <PlaceBar place={place} />
      {place.code && <CodeLines place={place} code={place.code} />}
    </div>
  );
}

function CodeLines({ place, code }: { place: PlaceWithCode; code: CodeExcerpt }) {
  const colors = useColors(code, place.file);
  const from = place.start_line ?? 0;
  const to = Math.max(from, place.end_line ?? from);
  const tint = to - from < MOST_TINTED;
  const digits = String(code.lines.at(-1)?.n ?? 0).length;
  return (
    // A scrolling area is reached by the keyboard, and says what it holds
    <div
      role="region"
      aria-label={`Code at ${placeName(place)}`}
      tabIndex={0}
      className="overflow-x-auto border-t border-border-light py-1.5 text-xs leading-5"
    >
      <code className="block w-max min-w-full">
        {code.lines.map((l) => {
          const marked = l.n >= from && l.n <= to;
          return (
            <span key={l.n} className="block">
              {code.gap && l.n === code.gap.to + 1 && (
                <span className="my-1 block border-y border-dashed border-border-light bg-card px-3 py-0.5 font-sans text-text-secondary">
                  {plural(code.gap.to - code.gap.from + 1, 'line')} not shown ({code.gap.from}–{code.gap.to})
                </span>
              )}
              <span className={clsx('flex border-l-2', marked ? 'border-code-mark' : 'border-transparent', marked && tint && 'bg-code-mark/10')} data-marked={marked || undefined}>
                <span className="shrink-0 select-none pl-2.5 pr-3 text-right text-text-tertiary" style={{ minWidth: `calc(${digits}ch + 1.375rem)` }} aria-hidden="true">
                  {l.n}
                </span>
                <span className="whitespace-pre pr-4 text-text-primary">
                  {l.n === from && <span className="sr-only">Line {l.n}: </span>}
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
