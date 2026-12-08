/**
 * Factory for the default analyzer set.
 */

import type { Analyzer } from '@recurrsive/core';
import { createRuleAnalyzers } from './rules/index.js';

/**
 * Create every built-in analyzer. They evaluate rules over the typed facts
 * produced by `@recurrsive/engine` (`AnalysisContext.facts`); the engine's
 * `analyzeProject` runs them.
 */
export function createDefaultAnalyzers(): Analyzer[] {
  return createRuleAnalyzers();
}
