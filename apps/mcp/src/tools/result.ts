/**
 * @module @recurrsive/mcp/tools/result
 *
 * MCP tool result helpers.
 *
 * @packageDocumentation
 */

/** A tool result carrying text. */
export interface TextResult {
  [key: string]: unknown;
  content: Array<{ type: 'text'; text: string }>;
  isError?: true;
}

/** A tool result with `text`. */
export function textResult(text: string): TextResult {
  return { content: [{ type: 'text' as const, text }] };
}

/** A tool result with `value` as indented JSON. */
export function jsonResult(value: unknown): TextResult {
  return textResult(JSON.stringify(value, null, 2));
}

/** A tool error result with `text`. */
export function errorResult(text: string): TextResult {
  return { content: [{ type: 'text' as const, text }], isError: true };
}

/** What a local tool or resource says before the first analysis of this session. */
export const NO_ANALYSIS_YET = 'No analysis has been run yet. Use the "analyze_project" tool first.';

/**
 * What every local tool answers before the first analysis of this session:
 * an error (the call did not do what was asked) that says what to do, as the
 * server-backed tools answer a server that has no analysis.
 */
export function noAnalysisResult(): TextResult {
  return errorResult(NO_ANALYSIS_YET);
}
