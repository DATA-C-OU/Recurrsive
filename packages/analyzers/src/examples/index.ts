/**
 * What each rule finds, shown: an example in each language it reads, as the
 * change from what it finds to what it advises. They are no part of a rule
 * and decide nothing; the rules decide whether they are right.
 */

import type { RuleExample } from '@recurrsive/core';
import { languageOfPath } from './languages.js';
import { EXAMPLES } from './written.js';

/** A rule's examples, one for each language it reads; none for a rule nobody knows. */
export const examplesOf = (ruleId: string): readonly RuleExample[] => EXAMPLES[ruleId] ?? [];

/** The example to show beside a finding: the one in the language of the file it is in, else the rule's first; null when the rule has none. */
export function exampleFor(ruleId: string, file?: string): RuleExample | null {
  const all = examplesOf(ruleId);
  const language = file === undefined ? undefined : languageOfPath(file);
  return all.find((e) => e.language === language) ?? all[0] ?? null;
}
