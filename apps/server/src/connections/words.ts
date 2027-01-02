/**
 * What the product writes in another system, an issue, a comment or a pull
 * request, as what it says and not as one system's notation: paragraphs,
 * points, code, links. Each system is given it in its own: Markdown (GitHub,
 * GitLab, Bitbucket, Linear), HTML (Azure DevOps's work items) or Atlassian's
 * document format (Jira).
 */

import { inlinePieces, largest } from '#core';
import { esc } from '#presentation';

/** Some words, as they are or as code, in bold, or with an address they lead to. */
export interface Piece {
  text: string;
  as?: 'code' | 'strong';
  to?: string;
  /** Written by a model or a person: kept as words where a system would act on them. */
  isTheirs?: true;
}

/** One line of text; what stands between backticks in a string of it is code. */
export type Line = ReadonlyArray<string | Piece>;

/** A paragraph, a list of points, or what is said of the text itself, apart from it, at its end. */
export type Words = ReadonlyArray<Line | { points: readonly Line[] } | { aside: Line }>;

export const strong = (text: string): Piece => ({ text, as: 'strong' });
export const code = (text: string, to?: string): Piece => ({ text, as: 'code', ...(to ? { to } : {}) });
export const link = (text: string, to: string): Piece => ({ text, to });

/** What a model or a person wrote, in a text of ours. */
export const theirs = (text: string): Piece[] => inlinePieces(text).map((p): Piece => (p.code ? code(p.text) : { text: p.text, isTheirs: true }));

/**
 * Words where a system would act on them: a name after an at sign is called,
 * "fixes #12" closes an issue, an address is loaded, and a line that starts
 * with a slash is a command to GitLab. Each is kept as text by a space of no
 * width inside it.
 */
export const asText = (words: string): string => words.replaceAll(/[@<]|[#!](?=\d)|\bGH-(?=\d)|:(?=\/\/)/gi, '$&\u200b').replaceAll(/^(\s*)\//gm, '$1\u200b/');

const piecesOf = (line: Line): Piece[] => line.flatMap((part) => (typeof part === 'string' ? inlinePieces(part).map((p): Piece => (p.code ? code(p.text) : { text: p.text })) : [part]));

// ── Markdown ─────────────────────────────────────────────────────────────

/** Code between more backticks than it holds. */
function inTicks(text: string): string {
  const longest = largest([...text.matchAll(/`+/g)].map((run) => run[0].length), 0);
  const ticks = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${ticks}${pad}${text}${pad}${ticks}`;
}

const lineInMarkdown = (line: Line): string => piecesOf(line).map(({ text, as, to, isTheirs }) => {
  const shown = as === 'code' ? inTicks(text) : as === 'strong' ? `**${text}**` : isTheirs ? asText(text) : text;
  return to ? `[${shown}](${to})` : shown;
}).join('');

const inMarkdown = (words: Words): string => words.map((block) => (
  'points' in block ? block.points.map((point) => `- ${lineInMarkdown(point)}`).join('\n')
    : 'aside' in block ? `---\n_${lineInMarkdown(block.aside)}_`
      : lineInMarkdown(block)
)).join('\n\n');

/** In no more characters than a system takes: what comes last is left out first, whole points and paragraphs, and what is said of the text itself stays. */
export function asMarkdown(words: Words, most = Infinity): string {
  if (inMarkdown(words).length <= most) return inMarkdown(words);
  const asides = words.filter((block) => 'aside' in block);
  const kept = words.filter((block) => !('aside' in block));
  const shorter = (): string => inMarkdown([...kept, ['…'], ...asides]);
  while (kept.length > 0 && shorter().length > most) {
    const last = kept.pop()!;
    if ('points' in last && last.points.length > 1) kept.push({ points: last.points.slice(0, -1) });
  }
  return shorter().slice(0, most);
}

// ── HTML ─────────────────────────────────────────────────────────────────

const lineInHtml = (line: Line): string => piecesOf(line).map(({ text, as, to }) => {
  const shown = as ? `<${as}>${esc(text)}</${as}>` : esc(text);
  return to ? `<a href="${esc(to)}">${shown}</a>` : shown;
}).join('');

export const asHtml = (words: Words): string => words.map((block) => (
  'points' in block ? `<ul>${block.points.map((point) => `<li>${lineInHtml(point)}</li>`).join('')}</ul>`
    : 'aside' in block ? `<hr><p><em>${lineInHtml(block.aside)}</em></p>`
      : `<p>${lineInHtml(block)}</p>`
)).join('');

// ── Atlassian's document format ──────────────────────────────────────────

interface Mark { type: 'code' | 'strong' | 'em' | 'link'; attrs?: { href: string } }
export interface DocumentNode { type: string; text?: string; marks?: Mark[]; content?: DocumentNode[] }

const lineInDocument = (line: Line, also: Mark[] = []): DocumentNode => ({
  type: 'paragraph',
  content: piecesOf(line).filter(({ text }) => text !== '').map(({ text, as, to }) => {
    // Code takes no other mark than a link
    const marks: Mark[] = [...(as ? [{ type: as }] : []), ...(to ? [{ type: 'link' as const, attrs: { href: to } }] : []), ...(as === 'code' ? [] : also)];
    return { type: 'text', text, ...(marks.length > 0 ? { marks } : {}) };
  }),
});

export const asDocument = (words: Words): DocumentNode & { version: 1 } => ({
  version: 1,
  type: 'doc',
  content: words.flatMap((block): DocumentNode[] => (
    'points' in block ? [{ type: 'bulletList', content: block.points.map((point) => ({ type: 'listItem', content: [lineInDocument(point)] })) }]
      : 'aside' in block ? [{ type: 'rule' }, lineInDocument(block.aside, [{ type: 'em' }])]
        : [lineInDocument(block)]
  )),
});
