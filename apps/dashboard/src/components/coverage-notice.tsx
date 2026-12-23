/**
 * @module Coverage notice
 *
 * Says what an analysis checked, wherever a number computed from its
 * findings is shown. Nothing when every rule ran, or when the analysis
 * predates the record (nothing is known to add), except what the analysis
 * asked outside the repository (the lookup of known vulnerabilities), which
 * is said whenever it asked. It distinguishes analyzer
 * failures, missing rule evidence (source in a language that is not read
 * among it), rules that ran on part of their evidence (a git history shorter
 * than its window), source files the rules that read code did not read,
 * files that could not be read (named, with why), and analyzers or rules
 * left out on purpose.
 */

import Link from 'next/link';
import type { Coverage } from '@/lib/api';
import { humanize, plural } from '@/lib/format';
import { useProjectHref, useProjects } from '@/lib/projects-context';

const NOTE = 'rounded-lg border px-3 py-2 text-sm';
const AMBER = `${NOTE} border-state-warning/30 bg-state-warning/10 text-state-warning`;

/** Whether a count is of one thing (its words are singular). */
const one = (n: number) => n === 1;

/** Rules that ran on part of what they read (a history shorter than its window). */
function PartialNotice({ coverage, partial }: { coverage: Coverage; partial: NonNullable<Coverage['evidence_partial']> }) {
  const single = one(partial.length);
  return (
    <div role="status" className={AMBER}>
      <p className="font-medium">
        {single ? 'A rule' : plural(partial.length, 'rule')} ran on part of what {single ? 'it reads' : 'they read'}: {partial[0]!.reason}.
      </p>
      <p className="mt-1">
        What {single ? 'it' : 'they'} found is there; what {single ? 'it' : 'they'} did not find was not checked, so {single ? 'its' : 'their'}{' '}
        opportunities stay as they were: <code>{partial.map((p) => p.rule_id).join(', ')}</code>. {coverage.asked.join(' ')}
      </p>
    </div>
  );
}

/** Analyzers that could not finish: what they would have found is unknown. */
function FailedNotice({ coverage }: { coverage: Coverage }) {
  const single = one(coverage.failed.length);
  return (
    <div role="alert" className={`${NOTE} border-state-danger/30 bg-state-danger/10 text-state-danger`}>
      <p className="font-medium">This analysis is incomplete: {single ? 'an analyzer' : plural(coverage.failed.length, 'analyzer')} failed.</p>
      <ul className="mt-1 list-disc pl-5">
        {coverage.failed.map((f) => (
          <li key={f.id}>
            <code>{f.id}</code>: {f.error}
          </li>
        ))}
      </ul>
      <p className="mt-1">
        What {single ? 'it' : 'they'} would have found is unknown, so the numbers here leave {single ? 'it' : 'them'} out. {coverage.summary}
      </p>
    </div>
  );
}

/** Rules named under one reason: all of them when few, the first of them and how many more when many share it. */
const RULES_NAMED = 4;

/** Rules that could not run for want of evidence, each reason once with the rules it stopped: their silence is not a fix. */
function SkippedNotice({ coverage }: { coverage: Coverage }) {
  const byReason = new Map<string, string[]>();
  for (const skip of coverage.evidence_skipped) {
    const rules = byReason.get(skip.reason);
    if (rules) rules.push(skip.rule_id);
    else byReason.set(skip.reason, [skip.rule_id]);
  }
  return (
    <div role="status" className={AMBER}>
      <p className="font-medium">Some rules could not run because required evidence was unavailable.</p>
      <ul className="mt-1 list-disc pl-5">
        {[...byReason].map(([reason, rules]) => (
          <li key={reason}>
            <code>{(rules.length > RULES_NAMED + 1 ? rules.slice(0, RULES_NAMED) : rules).join(', ')}</code>
            {rules.length > RULES_NAMED + 1 ? ` and ${rules.length - RULES_NAMED} more` : ''}: {reason}
          </li>
        ))}
      </ul>
      <p className="mt-1">The absence of findings from these rules does not show that their issues were fixed. {coverage.summary}</p>
    </div>
  );
}

/** Files a rule ran over and could not judge: what it did not find there was not checked. */
function NotAssessedNotice({ unjudged }: { unjudged: NonNullable<Coverage['not_assessed']> }) {
  return (
    <div role="status" className={AMBER}>
      {unjudged.map((n) => (
        <p key={n.rule_id}>
          <code>{n.rule_id}</code> could not judge {plural(n.files.length, 'file')}: {n.reason}. What it did not find there was not checked
          {' '}({n.files.slice(0, 3).join(', ')}{n.files.length > 3 ? ` and ${plural(n.files.length - 3, 'more')}` : ''}).
        </p>
      ))}
    </div>
  );
}

/** What a project analyzed by another version of the engine says about itself, in a few words (a list). */
export const OTHER_ENGINE = 'by a different version of Recurrsive';

/**
 * Says that the project was analyzed by another version of the engine than
 * the server runs, on every page of the project: what is listed is what that
 * version reported, so a finding a rule no longer makes is still there, and
 * one it makes now is not. Nothing when the analysis was made by this one.
 */
export function EngineChangedNotice() {
  const { current } = useProjects();
  if (!current?.engineChanged) return null;
  return (
    <p role="status" className={AMBER} data-testid="engine-changed">
      This project was analyzed by a different version of Recurrsive. What is shown is what that version found: analyze it again to see what this one finds.
    </p>
  );
}

/** What an analysis checked, said in the one notice that fits it (the gravest first). */
export function CoverageNotice({ coverage }: { coverage: Coverage | undefined }) {
  if (!coverage) return null;
  const partial = coverage.evidence_partial ?? [];
  const unjudged = coverage.not_assessed ?? [];
  if (coverage.complete !== false) {
    // every rule ran and all the source was read, but not every file (a manifest, a configuration): named, with why
    if (coverage.unreadable) return <p role="status" className={AMBER}>{coverage.summary}</p>;
    if (partial.length > 0) return <PartialNotice coverage={coverage} partial={partial} />;
    if (unjudged.length > 0) return <NotAssessedNotice unjudged={unjudged} />;
    // every rule ran, or what ran was not recorded: nothing to add, except what the analysis asked outside the repository
    return coverage.asked.length > 0 ? <p role="status" className="text-xs text-text-secondary">{coverage.asked.join(' ')}</p> : null;
  }
  if (coverage.failed.length > 0) return <FailedNotice coverage={coverage} />;
  if (coverage.evidence_skipped.length > 0) return <SkippedNotice coverage={coverage} />;
  // every rule ran, over part of the project's source: the numbers are of the part that was read
  const unread = coverage.code ? coverage.code.files - coverage.code.read : 0;
  return (
    <p role="status" className={AMBER}>
      The numbers here are from {unread > 0 && coverage.rules?.run === coverage.rules?.total ? 'the source files that were read' : 'the rules that ran'}. {coverage.summary}
    </p>
  );
}

/** A dimension's score as shown: the number, or that it was not measured. */
function dimensionScoreText(score: number | null): string {
  return score === null ? 'Not measured' : String(score);
}

/**
 * A dimension's score, leading to the findings it is computed from when it
 * counts any (a score below 100). Not measured, or nothing found: its text.
 */
export function DimensionScore({ dimension, score }: { dimension: string; score: number | null }) {
  const href = useProjectHref();
  const text = dimensionScoreText(score);
  if (score === null) return <span className="text-text-secondary">{text}</span>;
  if (score >= 100) return <span className="font-medium tabular-nums text-text-primary">{text}</span>;
  return (
    <Link
      href={href(`/findings?dimension=${encodeURIComponent(dimension)}`)}
      className="font-medium tabular-nums text-text-primary underline decoration-[var(--rc-border-strong)] underline-offset-2 hover:decoration-current"
      aria-label={`${humanize(dimension)} ${text}: its findings`}
    >
      {text}
    </Link>
  );
}
