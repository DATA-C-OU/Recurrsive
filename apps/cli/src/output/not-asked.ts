/**
 * @module cli/output/not-asked
 *
 * The rules that were no part of an analysis, as the CLI says them: the
 * engine's sentence (which rules, and why), and, for what an analysis can be
 * asked to look up, how to ask from the command line. Said wherever the CLI
 * prints a count of rules, so "51 rules ran" is never read as "every rule
 * the product has".
 */

import { describeNotAsked, type AnalysisCoverage } from '#engine';
import { PRODUCT } from '#core';

/** How each thing an analysis may be asked for is asked from the command line. */
const HOW_TO_ASK: Readonly<Record<string, string>> = {
  'vulnerabilities.lookup': `\`${PRODUCT.command} analyze --vulnerabilities\` asks an advisory database (osv.dev) about the package versions your lockfiles pin; \`vulnerabilities.lookup\` in ${PRODUCT.folder}/config.json asks every time`,
};

/** The engine's sentences on the rules left out, each under a label that says which kind it is, with how to ask for it where it can be asked for. Empty when the analysis had every rule. */
export function notAskedLines(coverage: Pick<AnalysisCoverage, 'notAsked'>): Array<{ label: string; said: string; how: string[] }> {
  const notAsked = coverage.notAsked ?? [];
  return [...new Set(notAsked.map((rule) => rule.needId))].flatMap((need) => {
    const how = HOW_TO_ASK[need];
    return describeNotAsked({ notAsked: notAsked.filter((rule) => rule.needId === need) })
      .map((said) => ({ label: how ? 'Not asked:' : 'Other rules:', said, how: how ? [how] : [] }));
  });
}
