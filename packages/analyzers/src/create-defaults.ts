/**
 * Factory for the default analyzer set.
 */

import type { Analyzer } from '@recurrsive/core';
import { createRuleAnalyzers } from './rules/index.js';

/**
 * Create every built-in analyzer. They evaluate rules over the typed facts
 * produced by `@recurrsive/engine` (`AnalysisContext.facts`).
 *
 * @example
 * ```ts
 * import { createDefaultAnalyzers, AnalyzerRegistry } from '@recurrsive/analyzers';
 * const registry = new AnalyzerRegistry();
 * for (const a of createDefaultAnalyzers()) registry.register(a);
 * ```
 */
export function createDefaultAnalyzers(): Analyzer[] {
  return createRuleAnalyzers();
}
