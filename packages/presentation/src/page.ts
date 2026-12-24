/**
 * @module @recurrsive/presentation/page
 *
 * A page the product writes as one file: a report to share, the API's
 * description a server answers with. It is drawn in the product's own colors,
 * follows the device's theme, and loads nothing: the style and the mark in
 * the browser's tab are written into it. Whatever is put in it is escaped.
 *
 * @packageDocumentation
 */

import { inlinePieces } from '@recurrsive/core';
import { REPORT_MARK, REPORT_THEME } from './reports/theme.js';

/** A value as text of a page. */
export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** Escaped text in which what stands between backticks is code. */
export const inline = (text: string): string => inlinePieces(text).map((piece) => (piece.code ? `<code>${esc(piece.text)}</code>` : esc(piece.text))).join('');

/**
 * A table that scrolls where it is wider than the page, by the keyboard too,
 * and says what it holds. A group and not a region: a page can have a hundred
 * of them, and a region is a place a screen reader lists. The cells are
 * markup already.
 */
export function htmlTable(head: readonly string[], rows: readonly (readonly string[])[]): string {
  return `<div class="scroll" tabindex="0" role="group" aria-label="${esc(head.join(', '))}"><table><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

const CSS = `
${REPORT_THEME}
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; background: var(--rc-bg-canvas); color: var(--rc-text-primary); line-height: 1.55; padding: 2.5rem 2rem; }
main { max-width: 1000px; margin: 0 auto; }
h1 { font-size: 1.6rem; line-height: 1.25; letter-spacing: -0.015em; }
h2 { font-size: 1.2rem; margin: 2.5rem 0 0.9rem; }
h3 { font-size: 1.05rem; margin-bottom: 0.4rem; }
p, ul, ol { margin-bottom: 0.6rem; }
p, li, h1, h3 { overflow-wrap: anywhere; } /* paths and names from the repository are long words */
ul, ol { padding-left: 1.4rem; }
code { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.85em; background: var(--rc-fill); padding: 1px 5px; border-radius: 4px; overflow-wrap: anywhere; }
.muted { color: var(--rc-text-secondary); font-size: 0.9rem; }
.label { font-weight: 600; }
.card { background: var(--rc-bg-surface); border: 1px solid var(--rc-border-subtle); border-radius: 10px; padding: 1.25rem; margin-bottom: 1rem; }
.scroll { overflow-x: auto; margin-bottom: 1rem; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 0.5rem 0.8rem 0.5rem 0; text-align: left; border-bottom: 1px solid var(--rc-border-subtle); vertical-align: top; }
th { color: var(--rc-text-secondary); font-size: 0.85rem; font-weight: 500; }
a { color: var(--rc-brand); }
.code { background: var(--rc-code-bg); border: 1px solid var(--rc-border); border-radius: 8px; padding: 0.5rem 0; margin-bottom: 0.8rem; overflow-x: auto; font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.8rem; line-height: 1.55; }
@media (max-width: 640px) { body { padding: 1.25rem 1rem; } h1 { font-size: 1.35rem; } }
@media print { body { padding: 0; } .card, .code { break-inside: avoid; } }
`;

/** The style of a page with rules of its own, as it stands in the page: what a content policy names it by. */
export const pageStyle = (own: string): string => `${CSS}${own}`;

/** A whole page: its title, its body (markup already) and the rules it has beyond those every page has. */
export function standalonePage(title: string, body: string, own = ''): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(REPORT_MARK)}">
<style>${pageStyle(own)}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}
