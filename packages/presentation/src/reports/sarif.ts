/**
 * SARIF report generator — delegates to the single SARIF 2.1.0
 * implementation in `@recurrsive/opportunities`.
 */

import type { Opportunity } from '@recurrsive/core';
import { exportToSarif } from '@recurrsive/opportunities';

export interface SarifReportOptions {
  /** Report title (SARIF has no title field; kept for API compatibility). */
  title?: string;
  /** Maximum number of opportunities to include. */
  maxItems?: number;
}

export function generateSarifReport(opportunities: readonly Opportunity[], options: SarifReportOptions = {}): string {
  return exportToSarif(opportunities.slice(0, options.maxItems ?? 500));
}
