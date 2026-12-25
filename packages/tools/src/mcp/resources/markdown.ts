/**
 * @module @recurrsive/tools/mcp/resources/markdown
 *
 * Markdown helpers for resource contents.
 *
 * @packageDocumentation
 */

/** A table cell: no line breaks or pipes; `empty` for a missing value. */
export function cell(value: string | number | null | undefined, empty = '—'): string {
  if (value === null || value === undefined || value === '') return empty;
  return String(value).replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
}

/** A resource read result holding `lines` as one Markdown document. */
export function markdownContents(uri: URL, lines: readonly string[]) {
  return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: lines.join('\n') }] };
}
