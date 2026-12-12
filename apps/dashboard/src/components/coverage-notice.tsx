/**
 * @module Coverage notice
 *
 * Says what an analysis checked, wherever a number computed from its
 * findings is shown. Nothing when every rule ran, or when the analysis
 * predates the record (nothing is known to add), except what the analysis
 * asked outside the repository (the lookup of known vulnerabilities), which
 * is said whenever it asked. It distinguishes analyzer
 * failures, missing rule evidence, rules that ran on part of their evidence
 * (a git history shorter than its window), and analyzers or rules left out on
 * purpose.
 */

import type { Coverage } from '@/lib/api';
import { plural } from '@/lib/format';

export function CoverageNotice({ coverage }: { coverage: Coverage | undefined }) {
  if (!coverage) return null;
  const partial = coverage.evidence_partial ?? [];
  if (coverage.complete !== false && partial.length > 0) {
    return (
      <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
        <p className="font-medium">
          {partial.length === 1 ? 'A rule' : plural(partial.length, 'rule')} ran on part of what {partial.length === 1 ? 'it reads' : 'they read'}: {partial[0]!.reason}.
        </p>
        <p className="mt-1">
          What {partial.length === 1 ? 'it' : 'they'} found is there; what {partial.length === 1 ? 'it' : 'they'} did not find was not checked, so{' '}
          {partial.length === 1 ? 'its' : 'their'} opportunities stay as they were: <code>{partial.map((p) => p.rule_id).join(', ')}</code>. {coverage.asked.join(' ')}
        </p>
      </div>
    );
  }
  if (coverage.complete !== false) {
    // every rule ran, or what ran was not recorded: nothing to add, except what the analysis asked outside the repository
    return coverage.asked.length > 0 ? <p role="status" className="text-xs text-text-secondary">{coverage.asked.join(' ')}</p> : null;
  }
  if (coverage.failed.length > 0) {
    return (
      <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
        <p className="font-medium">This analysis is incomplete: {coverage.failed.length === 1 ? 'an analyzer' : `${coverage.failed.length} analyzers`} failed.</p>
        <ul className="mt-1 list-disc pl-5">
          {coverage.failed.map((f) => (
            <li key={f.id}>
              <code>{f.id}</code>: {f.error}
            </li>
          ))}
        </ul>
        <p className="mt-1">
          What {coverage.failed.length === 1 ? 'it' : 'they'} would have found is unknown, so the numbers here leave {coverage.failed.length === 1 ? 'it' : 'them'} out. {coverage.summary}
        </p>
      </div>
    );
  }
  if (coverage.evidence_skipped.length > 0) {
    return (
      <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
        <p className="font-medium">Some rules could not run because required evidence was unavailable.</p>
        <ul className="mt-1 list-disc pl-5">
          {coverage.evidence_skipped.map((skip) => (
            <li key={`${skip.rule_id}:${skip.need_id}`}>
              <code>{skip.rule_id}</code>: {skip.reason}
            </li>
          ))}
        </ul>
        <p className="mt-1">The absence of findings from these rules does not show that their issues were fixed. {coverage.summary}</p>
      </div>
    );
  }
  return (
    <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
      The numbers here are from the rules that ran. {coverage.summary}
    </p>
  );
}

/** A dimension's score as shown: the number, or that it was not measured. */
export function dimensionScoreText(score: number | null): string {
  return score === null ? 'Not measured' : String(score);
}
