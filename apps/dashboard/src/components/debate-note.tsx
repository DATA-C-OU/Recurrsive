/**
 * @module Debate
 *
 * How a verdict of the model was checked against more of the repository.
 */

import { PlaceText } from '@/components/code-block';
import { More } from '@/components/opens';
import { Inline } from '@/components/inline';
import { VERDICT } from '@/components/verdict';
import type { Citation, FindingDebate } from '@/lib/api';
import { plural } from '@/lib/format';

/** What a debater relied on: each cited line and the words quoted from it. */
function Cites({ cites }: { cites: Citation[] }) {
  if (cites.length === 0) return null;
  return (
    <ul className="mt-0.5 space-y-0.5">
      {cites.map((c) => (
        <li key={`${c.at}|${c.quote}`} className="break-words">
          <code className="text-ink"><PlaceText name={c.at} /></code> “{c.quote}”
        </li>
      ))}
    </ul>
  );
}

/**
 * How a verdict was debated against more of the repository: how it ended,
 * and each round's lookups, evidence, challenge and answer. A changed or
 * disputed verdict says that the summary and plan around it were written
 * from the first reading.
 */
export function DebateNote({ debate: d }: { debate: FindingDebate }) {
  const rounds = `${plural(d.rounds.length, 'round')} that added code the first reading had not seen`;
  const ending = {
    upheld: `Debated: upheld after ${rounds}.`,
    changed: `Debated: changed from ${VERDICT[d.first.verdict].label.toLowerCase()} after ${rounds}. The summary and plan above were written from the first reading.`,
    disputed: `Debated: disputed after ${rounds}; the first reading found it ${VERDICT[d.first.verdict].label.toLowerCase()}. The summary and plan above were written from it.`,
    unresolved: `The debate could not finish${d.error ? ` (${d.error})` : ''}; the first reading stands.`,
  }[d.outcome];
  return (
    <div className="mt-1 text-xs text-muted" data-testid="debate">
      <p className={d.outcome === 'changed' || d.outcome === 'disputed' ? 'text-warning' : undefined}>{ending}</p>
      {d.outcome !== 'upheld' ? <p>First reading ({VERDICT[d.first.verdict].label.toLowerCase()}): <Inline text={d.first.reason} /></p> : null}
      <More summary="How it was debated" className="mt-1">
        <ol className="list-decimal space-y-2 pl-5">
          {d.rounds.map((r, i) => (
            <li key={`round-${i + 1}`}>
              <p>
                Looked up {r.lookups.map((l) => (l.kind === 'definition' ? `the definition of ${l.term}` : `where “${l.term}” appears`)).join(', ')}.
              </p>
              <ul className="list-disc pl-4">
                {r.evidence.map((e) => (
                  <li key={e} className="break-words">{e}</li>
                ))}
              </ul>
              {r.challenge ? (
                <div className="mt-1">
                  <p>
                    <span className="font-medium text-ink">Challenge: </span>
                    {r.challenge.stands
                      ? `the verdict stands${r.challenge.ungrounded ? ' (another verdict was proposed without citing a line shown, so it did not count)' : ''}. `
                      : `${VERDICT[r.challenge.verdict].label.toLowerCase()}. `}
                    <Inline text={r.challenge.reason} />
                  </p>
                  <Cites cites={r.challenge.cites} />
                </div>
              ) : (
                <p className="mt-1">The exchange failed.</p>
              )}
              {r.defense ? (
                <div className="mt-1">
                  <p>
                    <span className="font-medium text-ink">Answer: </span>
                    {r.defense.concedes ? (r.defense.ungrounded ? 'held without citing a line shown, which counts as conceding. ' : 'conceded. ') : 'held. '}
                    <Inline text={r.defense.reason} />
                  </p>
                  <Cites cites={r.defense.cites} />
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      </More>
    </div>
  );
}
