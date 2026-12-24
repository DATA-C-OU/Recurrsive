/**
 * Built-in analyzers: each groups the rules of one domain.
 */

import type { Analyzer } from '@recurrsive/core';
import { judgedPrecision } from '@recurrsive/core';
import { RuleAnalyzer, isOptIn } from './framework.js';
import { JUDGED } from './judged.js';
import type { Rule } from './framework.js';
import { aiRules } from './ai.js';
import { securityRules } from './security.js';
import { reliabilityRules, performanceRules, architectureRules } from './code-health.js';
import { boundaryRules } from './server-client.js';
import { dependencyRules, docsRules, devexRules, dataRules, uxRules, apiRules } from './project.js';

/**
 * A rule as shipped. Its definition states its author's estimate of its precision; where reviewers have
 * judged findings it reports (rules/judged.ts, from the evaluation corpus), the precision every finding
 * shows as its confidence is that estimate brought to what they judged, and the rule carries both.
 */
function asJudged(rule: Rule): Rule {
  const judged = JUDGED[rule.id];
  return judged ? { ...rule, stated: rule.precision, precision: judgedPrecision(rule.precision, judged), judged } : rule;
}

const DEFINED: Array<{ id: string; name: string; description: string; rules: Rule[] }> = [
  { id: 'ai', name: 'AI Systems', description: 'How the code calls language models: timeouts, output caps, validation, observability, retired models.', rules: aiRules },
  { id: 'security', name: 'Security', description: 'Committed credentials, injection sinks, TLS, CI supply chain and container hardening.', rules: securityRules },
  { id: 'reliability', name: 'Reliability', description: 'Timeouts on outbound calls, swallowed errors, and pages that fail when the server renders them.', rules: [...reliabilityRules, ...boundaryRules] },
  { id: 'performance', name: 'Performance', description: 'Sequential awaits and blocking I/O on the event loop.', rules: performanceRules },
  { id: 'architecture', name: 'Architecture', description: 'Hotspots and change coupling from git history, import cycles, complex functions, oversized modules and exported code nothing uses.', rules: architectureRules },
  { id: 'dependency', name: 'Dependencies', description: 'Undeclared, unused and drifting dependencies; lockfiles; installed versions with known vulnerabilities, when the analysis asks for the lookup.', rules: dependencyRules },
  { id: 'docs', name: 'Documentation', description: 'README, security policy and configuration documentation.', rules: docsRules },
  { id: 'devex', name: 'Delivery', description: 'Continuous integration and automated tests.', rules: devexRules },
  { id: 'data', name: 'Data', description: 'Destructive schema migrations.', rules: dataRules },
  { id: 'ux', name: 'Accessibility', description: 'WCAG issues detectable in JSX.', rules: uxRules },
  { id: 'api-contract', name: 'API Contracts', description: 'Input validation, duplicate routes and drift from the OpenAPI description.', rules: apiRules },
];

export const ANALYZER_DEFINITIONS: Array<{ id: string; name: string; description: string; rules: Rule[] }> =
  DEFINED.map((d) => ({ ...d, rules: d.rules.map(asJudged) }));

export function createRuleAnalyzers(): Analyzer[] {
  return ANALYZER_DEFINITIONS.map((d) => new RuleAnalyzer(d.id, d.name, d.description, d.rules));
}

/** Every rule, for documentation and the contract test. */
export function allRules(): Rule[] {
  return ANALYZER_DEFINITIONS.flatMap((d) => d.rules);
}

/** The rule that took the place of one that is gone, by the id that one had; undefined for a rule that is still here, that never was, or that nothing replaced. */
export function replacementOf(id: string): Rule | undefined {
  return allRules().find((rule) => rule.replaces?.includes(id));
}

/** Ids no rule has, as a sentence says them: each with the rule that took its place, when one did. */
export function unknownRules(ids: readonly string[], quote = ''): string {
  return ids.map((id) => {
    const now = replacementOf(id);
    return `${quote}${id}${quote}${now ? ` (${quote}${now.id}${quote} took its place)` : ''}`;
  }).join(', ');
}

/** The rules of every analysis: all of them, less those that read evidence gathered only when an analysis asks for it. */
export function standingRules(): Rule[] {
  return allRules().filter((rule) => !isOptIn(rule));
}

export { RuleAnalyzer, FactIndex, FactViews, hitToFinding, perFile, fileLoc, wholeFile, dependencyLoc, isOptIn, languagesRead, notAskedFor, partialEvidence, precisionBasis, needsOf, codeRead, unknownKinds, unreadByLanguage } from './framework.js';
export type { CodeReader, Rule, RuleHit, EvidenceNeedId, NotAssessed, RepositoryFacts, CodeRead } from './framework.js';
export { importCycles, cycleLocations } from './code-health.js';
