"use client";

/**
 * @module Changed file
 *
 * A change to a file, drawn as a diff: the lines that go and those that come,
 * by their signs, their tints and, for whoever sees neither, in words. What a
 * rule's example and a fix are shown with.
 */

import { useMemo } from 'react';
import clsx from 'clsx';
import { Tag } from '@/components/callout';
import { PlaceText } from '@/components/code-block';
import { Colored, useColors } from '@/components/colored';

/** A line of a change; `skipped` stands for lines that are not shown, its text saying which come next. */
export interface ChangedLine {
  is: 'kept' | 'removed' | 'added' | 'skipped';
  text: string;
}

const SIGNS: Readonly<Record<string, ChangedLine['is']>> = { '-': 'removed', '+': 'added' };

/** The lines of a change written with a sign before each, as a rule's example is. */
export const linesOfChange = (change: string): ChangedLine[] => change.split('\n').map((line) => ({ is: SIGNS[line.slice(0, 1)] ?? 'kept', text: line.slice(1) }));

/** The files of a change as `git diff` writes it, each with its lines. */
export function filesOfDiff(diff: string): Array<{ file: string; lines: ChangedLine[]; isGone: boolean }> {
  const files: Array<{ file: string; lines: ChangedLine[]; isGone: boolean }> = [];
  /** How many lines of each side the stretch being read still has: past them, a line is git's own. */
  let left = { removed: 0, added: 0 };
  for (const line of diff.split('\n')) {
    const its = files.at(-1);
    if (its && (left.removed > 0 || left.added > 0)) {
      const is = SIGNS[line.slice(0, 1)] ?? 'kept';
      if (line.startsWith('\\')) continue; // "\ No newline at end of file"
      if (is !== 'added') left.removed--;
      if (is !== 'removed') left.added--;
      its.lines.push({ is, text: line.slice(1) });
      continue;
    }
    const stretch = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (stretch && its) {
      left = { removed: Number(stretch[1] ?? 1), added: Number(stretch[3] ?? 1) };
      if (its.lines.length > 0 || Number(stretch[2]) > 1) its.lines.push({ is: 'skipped', text: `From line ${stretch[2]}` });
      continue;
    }
    // Of the two names git gives, the one it has after the change; a file that goes has none
    const named = /^(---|\+\+\+) (?:[ab]\/(.*?)|\/dev\/null)\t?$/.exec(line);
    if (named?.[1] === '---') files.push({ file: named[2] ?? '', lines: [], isGone: false });
    else if (named && its) {
      its.file = named[2] ?? its.file;
      its.isGone = named[2] === undefined;
    }
  }
  return files;
}

/** How each line is drawn: its sign and its tint. */
const DRAWN: Readonly<Record<'kept' | 'removed' | 'added', { sign: string; tint: string; mark: string }>> = {
  kept: { sign: ' ', tint: 'border-transparent', mark: '' },
  removed: { sign: '−', tint: 'border-danger bg-danger/8', mark: 'text-danger' },
  added: { sign: '+', tint: 'border-success bg-success/8', mark: 'text-success' },
};

/** One file's change; `said` is what the two kinds of line are called where they are not seen, `isGone` whether the file goes with its lines. */
export function ChangedFile({ file, lines: given, isGone = false, said = { removed: 'Removed', added: 'Added' } }: { file: string; lines: readonly ChangedLine[]; isGone?: boolean; said?: { removed: string; added: string } }) {
  // The words make the lines what they are: the same ones keep their colors from one drawing to the next
  const key = JSON.stringify(given);
  const lines = useMemo(() => (JSON.parse(key) as ChangedLine[]).map((l, n) => ({ ...l, n })), [key]);
  // Each side is read as the file it is: a string opened in a line that goes does not color those that come
  const sides = useMemo(() => (['removed', 'added'] as const).map((other) => lines.filter((l) => l.is !== other && l.is !== 'skipped')), [lines]);
  const colors = useColors(sides, file);
  return (
    <figure className="overflow-hidden rounded-lg border border-edge bg-code">
      <figcaption className="px-3 py-2 text-xs text-muted">
        <code className="wrap-anywhere"><PlaceText name={file} strong /></code>
        {isGone && <Tag tone="danger" className="ml-2">Deleted</Tag>}
      </figcaption>
      <div role="region" aria-label={`What changes in ${file}`} tabIndex={0} className="max-h-96 overflow-auto border-t border-edge py-1.5 text-xs leading-5">
        <code className="block">
          {lines.map((l) => {
            if (l.is === 'skipped') return <span key={l.n} className="block px-3 py-0.5 font-sans text-muted" data-line="skipped">{l.text}</span>;
            const { sign, tint, mark } = DRAWN[l.is];
            return (
              <span key={l.n} className={clsx('flex border-l-2', tint)} data-line={l.is}>
                <span className={clsx('w-7 shrink-0 select-none text-center', mark)} aria-hidden="true">{sign}</span>
                {/* Two lines that differ are read whole: they go on under themselves */}
                <span className="min-w-0 whitespace-pre-wrap pr-3 text-ink wrap-anywhere [tab-size:4]">
                  {l.is !== 'kept' && <span className="sr-only">{said[l.is]}: </span>}
                  <Colored line={l} colors={colors} />
                </span>
              </span>
            );
          })}
        </code>
      </div>
    </figure>
  );
}
