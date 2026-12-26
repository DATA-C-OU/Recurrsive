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
import { AnalyzeButton, useProjectAnalysis } from '@/components/analysis-control';
import { Callout } from '@/components/callout';
import { useAuth } from '@/lib/auth-context';
import { hasRole } from '@/lib/navigation';
import type { Coverage } from '@/lib/api';
import { formatCount, formatDateTime, humanize, plural, timeAgo } from '@/lib/format';
import { useProjectHref, useProjects } from '@/lib/projects-context';

/** What a notice opens on: one name, wherever something was not checked. */
const LEFT_OUT = 'What this leaves out';

/** Whether a count is of one thing (its words are singular). */
const one = (n: number) => n === 1;

/** Rules that ran on part of what they read (a history shorter than its window). */
function PartialNotice({ coverage, partial }: { coverage: Coverage; partial: NonNullable<Coverage['evidence_partial']> }) {
  const single = one(partial.length);
  return (
    <Callout tone="warning" role="status" title={<>{single ? 'A rule' : plural(partial.length, 'rule')} ran on part of what {single ? 'it reads' : 'they read'}: {partial[0]!.reason}.</>} detail={{
      summary: LEFT_OUT,
      body: (
        <p>
          What {single ? 'it' : 'they'} found is there; what {single ? 'it' : 'they'} did not find was not checked, so {single ? 'its' : 'their'}{' '}
          opportunities stay as they were: <code>{partial.map((p) => p.rule_id).join(', ')}</code>. {coverage.asked.join(' ')}
        </p>
      ),
    }} />
  );
}

/** Analyzers that could not finish: what they would have found is unknown. */
function FailedNotice({ coverage }: { coverage: Coverage }) {
  const single = one(coverage.failed.length);
  return (
    <Callout tone="danger" role="alert" title={<>This analysis is incomplete: {single ? 'an analyzer' : plural(coverage.failed.length, 'analyzer')} failed.</>}>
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
    </Callout>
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
    <Callout tone="warning" role="status" title="Some rules could not run because required evidence was unavailable." detail={{
      summary: LEFT_OUT,
      body: (
        <>
          <ul className="list-disc pl-5">
            {[...byReason].map(([reason, rules]) => (
              <li key={reason}>
                <code>{(rules.length > RULES_NAMED + 1 ? rules.slice(0, RULES_NAMED) : rules).join(', ')}</code>
                {rules.length > RULES_NAMED + 1 ? ` and ${formatCount(rules.length - RULES_NAMED)} more` : ''}: {reason}
              </li>
            ))}
          </ul>
          <p>The absence of findings from these rules does not show that their issues were fixed. {coverage.summary}</p>
        </>
      ),
    }} />
  );
}

/** Files a rule ran over and could not judge: what it did not find there was not checked. */
function NotAssessedNotice({ unjudged }: { unjudged: NonNullable<Coverage['not_assessed']> }) {
  return (
    <Callout tone="warning" role="status">
      {unjudged.map((n) => (
        <p key={n.rule_id}>
          <code>{n.rule_id}</code> could not judge {plural(n.files.length, 'file')}: {n.reason}. What it did not find there was not checked
          {' '}({n.files.slice(0, 3).join(', ')}{n.files.length > 3 ? ` and ${plural(n.files.length - 3, 'more')}` : ''}).
        </p>
      ))}
    </Callout>
  );
}

/** What a project analyzed by another version of the engine says about itself, in a few words (a list). */
export const OTHER_ENGINE = 'by a different version of Recurrsive';

/**
 * Says that the project was analyzed by another version of the engine than
 * the server runs, on every page of the project: what is listed is what that
 * version reported, so a finding a rule no longer makes is still there, and
 * one it makes now is not. Nothing when the analysis was made by this one.
 * Whoever may analyze is offered it here, on whichever page they read this;
 * while that analysis runs or waits, the notice says so instead.
 */
export function EngineChangedNotice() {
  const { current } = useProjects();
  const { user } = useAuth();
  const analysis = useProjectAnalysis();
  if (!current?.engineChanged) return null;
  const busy = analysis?.busy ?? false;
  return (
    <Callout
      tone="info"
      role="status"
      data-testid="engine-changed"
      title="This project was analyzed by a different version of Recurrsive."
      action={analysis && !busy && hasRole(user?.role, 'analyst') ? <AnalyzeButton project={current.id} size="sm">{current.staysCurrent ? 'Analyze now' : 'Analyze again'}</AnalyzeButton> : undefined}
    >
      {busy
        ? 'What is shown is still what that version found: this one is analyzing it now.'
        : current.staysCurrent
          ? 'What is shown is what that version found. The server analyzes it again by itself, when it has nothing else to do.'
          : 'What is shown is what that version found: analyze it again to see what this one finds.'}
    </Callout>
  );
}

/** Says that the server could not look at the project's repository, on every page of the project: what is listed may be out of date, and nothing else would say so. */
export function UnreachableNotice() {
  const { current } = useProjects();
  if (current?.look?.found !== 'unreachable') return null;
  return (
    <Callout tone="warning" role="status" data-testid="unreachable" title="What is shown may be out of date.">
      <span className="wrap-anywhere">{current.look.says}</span> Looked at <span title={formatDateTime(current.look.at)}>{timeAgo(current.look.at)}</span>.
    </Callout>
  );
}

/** What an analysis checked, said in the one notice that fits it (the gravest first). */
export function CoverageNotice({ coverage }: { coverage: Coverage | undefined }) {
  if (!coverage) return null;
  const partial = coverage.evidence_partial ?? [];
  const unjudged = coverage.not_assessed ?? [];
  if (coverage.complete !== false) {
    // every rule ran and all the source was read, but not every file (a manifest, a configuration): named, with why
    if (coverage.unreadable) return <Callout tone="warning" role="status">{coverage.summary}</Callout>;
    if (partial.length > 0) return <PartialNotice coverage={coverage} partial={partial} />;
    if (unjudged.length > 0) return <NotAssessedNotice unjudged={unjudged} />;
    // every rule ran, or what ran was not recorded: nothing to add, except what the analysis asked outside the repository
    return coverage.asked.length > 0 ? <p role="status" className="text-xs text-muted">{coverage.asked.join(' ')}</p> : null;
  }
  if (coverage.failed.length > 0) return <FailedNotice coverage={coverage} />;
  if (coverage.evidence_skipped.length > 0) return <SkippedNotice coverage={coverage} />;
  // every rule ran, over part of the project's source: the numbers are of the part that was read
  const unread = coverage.code ? coverage.code.files - coverage.code.read : 0;
  return (
    <Callout
      tone="warning"
      role="status"
      title={unread > 0 && coverage.rules?.run === coverage.rules?.total
        ? `${formatCount(unread)} of ${plural(coverage.code!.files, 'source file')} ${one(unread) ? 'was' : 'were'} not read: the numbers here are of the others.`
        : 'Not every rule ran: the numbers here are from those that did.'}
      detail={{ summary: LEFT_OUT, body: <p>{coverage.summary}</p> }}
    />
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
  if (score === null) return <span className="text-muted">{text}</span>;
  if (score >= 100) return <span className="font-medium tabular-nums text-ink">{text}</span>;
  return (
    <Link
      href={href(`/findings?dimension=${encodeURIComponent(dimension)}`)}
      className="font-medium tabular-nums text-ink underline decoration-[var(--rc-border-strong)] underline-offset-2 hover:decoration-current"
      aria-label={`${humanize(dimension)} ${text}: its findings`}
    >
      {text}
    </Link>
  );
}
