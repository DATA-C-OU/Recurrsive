/**
 * @module @recurrsive/mcp/tools/result
 *
 * What the local tools and resources answer from: this session's analysis,
 * made on the first question where there is none yet.
 *
 * @packageDocumentation
 */

import { durationSaid } from '@recurrsive/core';
import { errorResult, type TextResult } from '@recurrsive/tools';
import { state, type AnalysisCache } from '../state.js';

/** Why there is no analysis to answer from, and what to do about it. */
export const notAnalyzed = (error: unknown): string =>
  `Not analyzed. ${error instanceof Error ? error.message : String(error)}`;

/**
 * The handler of a tool that reads the analysis. The first question of a
 * session makes it, and its answer says of what: nobody named the directory.
 */
export function fromAnalysis<Args>(answer: (args: Args, analysis: AnalysisCache) => TextResult | Promise<TextResult>): (args: Args) => Promise<TextResult> {
  return async (args) => {
    const first = !state.isInitialized();
    let analysis: AnalysisCache;
    try {
      analysis = await state.analyzed();
    } catch (error) {
      return errorResult(notAnalyzed(error));
    }
    const result = await answer(args, analysis);
    if (!first) return result;
    const made = `From an analysis of ${state.getProjectPath()}, made now in ${durationSaid(analysis.durationMs)}. After the code changes, analyze_here makes it again.`;
    return { ...result, content: [...result.content, { type: 'text', text: made }] };
  };
}
