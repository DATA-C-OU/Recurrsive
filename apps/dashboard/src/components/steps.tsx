"use client";

/**
 * @module Steps
 *
 * What to change first in an opportunity of many findings: the changes that
 * settle several of them, and the commands that make one, the one for the
 * most findings first. A plan of a few lines where the findings are a list
 * of dozens.
 */

import { useFew } from '@/components/few';
import { Inline } from '@/components/inline';
import { ToCopy } from '@/components/to-copy';
import type { OpportunityStep } from '@/lib/api';
import { formatCount, plural } from '@/lib/format';

/** Steps shown before the others are one press away: past the first few each is for two or three findings. */
const STEPS_SHOWN = 4;
/** Names a step that is done by hand spells out; a command names them itself. */
const NAMES_SHOWN = 5;

/** What a step is for: "3 of the 70 findings", and what it changes when no command names it. */
function For({ step, of }: { step: OpportunityStep; of: number }) {
  const more = step.about.length - NAMES_SHOWN;
  return (
    <span className="text-muted">
      For {step.finding_count === of ? `${of === 2 ? 'both' : `all ${formatCount(of)}`} findings` : `${formatCount(step.finding_count)} of the ${plural(of, 'finding')}`}
      {step.run ? '.' : <>: {step.about.slice(0, NAMES_SHOWN).map((name, i) => <span key={name}>{i > 0 && ', '}<code className="wrap-anywhere">{name}</code></span>)}{more > 0 && ` and ${plural(more, 'more', 'more')}`}.</>}
    </span>
  );
}

export function Steps({ steps, count }: { steps: readonly OpportunityStep[]; count: number }) {
  const { shown, more } = useFew(steps, STEPS_SHOWN);
  if (steps.length === 0) return null;
  return (
    <div className="mb-4 space-y-3" data-testid="steps">
      <p className="text-sm font-medium text-ink">Start here</p>
      <ol className="list-decimal space-y-4 pl-5 text-sm text-ink marker:text-muted">
        {shown.map((step) => (
          <li key={`${step.says}-${step.run?.command ?? step.about.join()}`} className="space-y-2">
            <p className="max-w-[var(--rc-reading-max)]">
              <Inline text={step.says} />{' '}
              {count > 1 && <For step={step} of={count} />}
              {step.run?.dir && <> Run it in <code className="wrap-anywhere">{step.run.dir}</code>.</>}
            </p>
            {step.run && <ToCopy text={step.run.command} label="The command" name="the command" />}
          </li>
        ))}
      </ol>
      {more}
    </div>
  );
}
