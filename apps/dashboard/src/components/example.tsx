"use client";

/**
 * @module Example
 *
 * What a rule finds and what it advises, shown: a small project as the change
 * from the one to the other, in the colors and signs of a diff. The rule
 * itself checked both, so what is shown is what an analysis would say.
 */

import { useState } from 'react';
import { buttonClass } from '@/components/button-class';
import { ChangedFile, linesOfChange } from '@/components/changed-file';
import type { RuleExample } from '@/lib/api';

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
      {example.files.map((f) => <ChangedFile key={f.file} file={f.file} lines={linesOfChange(f.change)} said={{ removed: 'As found', added: 'As advised' }} />)}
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
