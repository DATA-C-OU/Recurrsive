/**
 * What the site draws instead of describing it: steps that follow one
 * another, things counted one by one, a formula with its numbers. Each is
 * drawn from what the product said (lib/results.ts), by the names of the
 * colors, and says in words beside it everything it shows.
 */

import type { CSSProperties, ReactNode } from 'react';
import { counted, REVIEWED, RULES, type Holding, type Rule } from '@/lib/results';

export interface Step { title: string; says: ReactNode }

/**
 * Steps that follow one another, side by side where there is room and one
 * under another where there is not. Each stands at a card turned a little
 * further than the one before, as the mark is made, until the last, which is
 * its center. `back` is what leads from the last to the first again.
 */
export function Flow({ steps, back, title: Title = 'h3' }: { steps: readonly Step[]; back?: string; title?: 'h3' | 'strong' }) {
  return (
    <div className="flow" style={{ '--steps': steps.length } as CSSProperties}>
      <ol className="flow-steps">
        {steps.map(({ title, says }, i) => (
          <li key={title}>
            <span className="flow-card" aria-hidden="true" style={{ rotate: `${(i * 66) / (steps.length - 1)}deg` }} />
            <div><Title>{title}</Title><p>{says}</p></div>
          </li>
        ))}
      </ol>
      {back && <p className="flow-back">{back}</p>}
    </div>
  );
}

/** A square for each thing counted. */
const squares = (n: number, is: string): ReactNode[] => Array.from({ length: n }, (_, i) => <i key={`${is}-${i}`} className={`square square-${is}`} />);

/** Things counted, each a square of its share: full, half or empty, so that no color is needed to tell them apart. */
export function Shares({ of }: { of: ReadonlyArray<{ n: number; is: 'full' | 'half' | 'empty'; says: string }> }) {
  return (
    <figure className="shares">
      <div className="squares" aria-hidden="true">{of.flatMap(({ n, is }) => squares(n, is))}</div>
      <figcaption className="legend">
        {of.map(({ n, is, says }) => <span key={says}>{squares(1, is)}<b>{n}</b> {says}</span>)}
      </figcaption>
    </figure>
  );
}

/** What a reviewer said of the findings read against the code. */
export function Precision() {
  return (
    <Shares of={[
      { n: REVIEWED.held, is: 'full', says: 'true' },
      { n: REVIEWED.debatable, is: 'half', says: 'debatable' },
      { n: REVIEWED.wrong, is: 'empty', says: 'false' },
    ]} />
  );
}

const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];

/** What the squares' colors say: each severity there is among them, and how many have it. */
function Severities({ count }: { count: (severity: string) => number }) {
  return <p className="legend">{SEVERITIES.filter((s) => count(s) > 0).map((s) => <span key={s}>{squares(1, s)}<b>{counted(count(s))}</b> {s}</span>)}</p>;
}

/** How many rules, and a square for each in the color of its usual severity, the most severe first. */
export function RuleCount({ rules }: { rules: readonly Rule[] }) {
  return <span className="rule-count">{rules.length}<span className="squares" aria-hidden="true">{SEVERITIES.flatMap((s) => squares(rules.filter((r) => r.severity === s).length, s))}</span></span>;
}

/** The legend of the squares of every rule. */
export const RuleSeverities = () => <Severities count={(s) => RULES.filter((r) => r.severity === s).length} />;

/** A list as what it is made of: a box for each thing to do, in their order, with a square for each finding it holds. */
export function Held({ list }: { list: readonly Holding[] }) {
  const of = (severity: string) => list.reduce((sum, o) => sum + (o.severity === severity ? o.findings : 0), 0);
  return (
    <figure className="held">
      <div className="held-boxes" aria-hidden="true">
        {list.map((o, i) => (
          <span key={i} className="held-box" title={o.title} style={{ gridTemplateColumns: `repeat(${Math.ceil(Math.sqrt(o.findings))}, auto)` }}>{squares(o.findings, o.severity)}</span>
        ))}
      </div>
      <figcaption>
        <p>Each box is one thing to do, in the order it is given; each square in it is a finding.</p>
        <Severities count={of} />
      </figcaption>
    </figure>
  );
}

/** The formula of a rank, its numbers large and what each is under it. The sentence beside it says the same. */
export function Formula({ formula }: { formula: string }) {
  return (
    <p className="terms" aria-hidden="true">
      {formula.split(/ (?=[×÷=] )/).map((term) => {
        const [, sign = '', before = '', number = term, after = ''] = /^(?:([×÷=]) )?(.*?)([\d.,]+%?)(.*)$/.exec(term) ?? [];
        return <span key={term} className="term">{sign && <i>{sign}</i>}<span><b>{number}</b><small>{[before.trim(), after.trim()].filter(Boolean).join(' ') || 'puts it first'}</small></span></span>;
      })}
    </p>
  );
}
