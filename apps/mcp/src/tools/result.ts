/**
 * @module @recurrsive/mcp/tools/result
 *
 * What the local tools answer before there is anything to read.
 *
 * @packageDocumentation
 */

import { errorResult, type TextResult } from '@recurrsive/tools';

/** What a local tool or resource says before the first analysis of this session. */
export const NO_ANALYSIS_YET = 'No analysis has been run yet. Use the "analyze_project" tool first.';

/**
 * What every local tool answers before the first analysis of this session:
 * an error (the call did not do what was asked) that says what to do, as the
 * server's tools answer for a project that has no analysis.
 */
export const noAnalysisResult = (): TextResult => errorResult(NO_ANALYSIS_YET);
