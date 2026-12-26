"use client";

/**
 * @module Example
 *
 * What a rule finds and what it advises, shown: a small project as the change
 * from the one to the other, in the colors and signs of a diff. The rule
 * itself checked both, so what is shown is what an analysis would say.
 */

import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { buttonClass } from '@/components/button-class';
import { Colored, useColors } from '@/components/colored';
import { PlaceText } from '@/components/code-block';
import type { RuleExample } from '@/lib/api';

type Is = 'kept' | 'removed' | 'added';

const SIGNS: Readonly<Record<string, Is>> = { '-': 'removed', '+': 'added' };

/** How each line is drawn: its sign and tint, and what is said to whoever does not see them. */
const DRAWN: Readonly<Record<Is, { sign: string; tint: string; mark: string; said: string | null }>> = {
  kept: { sign: ' ', tint: 'border-transparent', mark: '', said: null },
  removed: { sign: '−', tint: 'border-danger bg-danger/8', mark: 'text-danger', said: 'As found: ' },
  added: { sign: '+', tint: 'border-success bg-success/8', mark: 'text-success', said: 'As advised: ' },
};

function ChangedFile({ file, change }: RuleExample['files'][number]) {
  const lines = useMemo(() => change.split('\n').map((line, n) => ({ n, is: SIGNS[line.slice(0, 1)] ?? 'kept', text: line.slice(1) })), [change]);
  // Each side is read as the file it is: a string opened in a line that goes does not color those that come
  const sides = useMemo(() => (['removed', 'added'] as const).map((other) => lines.filter((l) => l.is !== other)), [lines]);
  const colors = useColors(sides, file);
  return (
    <figure className="overflow-hidden rounded-lg border border-edge bg-code">
      <figcaption className="px-3 py-2 text-xs text-muted">
        <code className="wrap-anywhere"><PlaceText name={file} strong /></code>
      </figcaption>
      <div role="region" aria-label={`What changes in ${file}`} tabIndex={0} className="max-h-96 overflow-auto border-t border-edge py-1.5 text-xs leading-5">
        <code className="block">
          {lines.map((l) => {
            const { sign, tint, mark, said } = DRAWN[l.is];
            return (
              <span key={l.n} className={clsx('flex border-l-2', tint)} data-line={l.is}>
                <span className={clsx('w-7 shrink-0 select-none text-center', mark)} aria-hidden="true">{sign}</span>
                {/* Two lines that differ are read whole: they go on under themselves */}
                <span className="min-w-0 whitespace-pre-wrap pr-3 text-ink wrap-anywhere [tab-size:4]">
                  {said && <span className="sr-only">{said}</span>}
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

/** What the git history says, where the rule reads it. */
function History({ title, text }: { title: string; text: string }) {
  return (
    <div className="text-sm">
      <p className="text-muted">{title}</p>
      <pre className="mt-1 overflow-x-auto rounded-lg border border-edge bg-code px-3 py-2 text-xs leading-5 text-ink" tabIndex={0} role="region" aria-label={title}>{text}</pre>
    </div>
  );
}

/** One example: the lines with − are what the rule finds, those with + what it advises. */
export function Example({ example }: { example: RuleExample }) {
  return (
    <div className="space-y-2" data-testid="example">
      {example.files.map((f) => <ChangedFile key={f.file} {...f} />)}
      {example.history !== undefined && <History title="Its history, when it is found:" text={example.history} />}
      {example.later !== undefined && <History title="Its history, once it is settled:" text={example.later} />}
    </div>
  );
}

/** A rule's examples, one at a time: in the first language it reads, the others one press away. */
export function Examples({ examples }: { examples: readonly RuleExample[] }) {
  const [language, setLanguage] = useState<string | null>(null);
  const shown = examples.find((e) => e.language === language) ?? examples[0];
  if (!shown) return null;
  return (
    <div className="space-y-2">
      {examples.length > 1 && (
        <div role="group" aria-label="The example's language" className="flex flex-wrap gap-1">
          {examples.map((e) => (
            <button key={e.language} type="button" aria-pressed={e === shown} onClick={() => setLanguage(e.language)} className={buttonClass('secondary', 'sm')}>
              {e.language}
            </button>
          ))}
        </div>
      )}
      <Example key={shown.language} example={shown} />
    </div>
  );
}
