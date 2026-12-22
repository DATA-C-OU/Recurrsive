/**
 * @module @recurrsive/cli/output/not-asked
 *
 * What an analysis was not asked to look up, as the CLI says it: the
 * engine's sentence (which rules, and why they were no part of the
 * analysis), and how to ask from the command line. Said wherever the CLI
 * prints a count of rules, so "51 rules ran" is never read as "every rule
 * the product has".
 */

import { describeNotAsked, type AnalysisCoverage } from '@recurrsive/engine';

/** How each thing an analysis may be asked for is asked from the command line. */
const HOW_TO_ASK: Readonly<Record<string, string>> = {
  'vulnerabilities.lookup': '`recurrsive analyze --vulnerabilities` asks an advisory database (osv.dev) about the package versions your lockfiles pin; `vulnerabilities.lookup` in .recurrsive/config.json asks every time',
};

/** The engine's sentences on what was not asked for, each with how to ask for it here. Empty when the analysis had every rule. */
export function notAskedLines(coverage: Pick<AnalysisCoverage, 'notAsked'>): Array<{ said: string; how: string[] }> {
  const sentences = describeNotAsked(coverage);
  if (sentences.length === 0) return [];
  const how = [...new Set((coverage.notAsked ?? []).map((rule) => rule.needId))].flatMap((need) => (HOW_TO_ASK[need] ? [HOW_TO_ASK[need]] : []));
  return sentences.map((said, i) => ({ said, how: i === 0 ? how : [] }));
}
