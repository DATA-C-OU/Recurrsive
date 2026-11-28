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
