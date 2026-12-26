"use client";

/**
 * @module Steps
 *
 * What to change first in an opportunity of many findings: the changes that
 * settle several of them, and the commands that make one, the one that takes
 * the most away first. A plan of a few lines where the findings are a list
 * of dozens.
 */

import { useFew } from '@/components/few';
import { Inline } from '@/components/inline';
import { SeverityBadge } from '@/components/category-badge';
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

/** One change: what it is, what it is for, and the command that makes it. */
export function Step({ step, of: count }: { step: OpportunityStep; of: number }) {
  return (
    <div className="space-y-2 text-sm text-ink">
      <p className="max-w-[var(--rc-reading-max)]">
        <Inline text={step.says} />{' '}
        {step.run?.dir && <>Run it in <code className="wrap-anywhere">{step.run.dir}</code>. </>}
        {count > 1 && <><For step={step} of={count} /> <SeverityBadge severity={step.severity} /></>}
      </p>
      {step.run && <ToCopy text={step.run.command} label="The command" name="the command" />}
    </div>
  );
}

export function Steps({ steps, count }: { steps: readonly OpportunityStep[]; count: number }) {
  const { shown, more } = useFew(steps, STEPS_SHOWN);
  return (
    <div className="space-y-3" data-testid="steps">
      <ol className="list-decimal space-y-4 pl-5 text-sm text-ink marker:text-muted">
        {shown.map((step) => (
          <li key={`${step.says}-${step.run?.command ?? step.about.join()}`}><Step step={step} of={count} /></li>
        ))}
      </ol>
      {more}
    </div>
  );
}
