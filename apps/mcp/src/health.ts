/**
 * @module @recurrsive/mcp/health
 *
 * The health index of the analysis in this process: the engine's formula,
 * the same one the server and dashboard use (see @recurrsive/engine health).
 *
 * @packageDocumentation
 */

import type { Finding } from '@recurrsive/core';
import { healthIndex, HEALTH_INDEX_EXPLANATION, type HealthIndex } from '@recurrsive/engine';

export { HEALTH_INDEX_EXPLANATION };

/** Overall health index (0-100) of a set of findings. */
export function computeHealthScore(findings: readonly Finding[]): number {
  return healthIndex(findings).overall;
}

/** The full index: overall and each dimension with its score, level and finding count. */
export function computeHealthIndex(findings: readonly Finding[]): HealthIndex {
  return healthIndex(findings);
}
