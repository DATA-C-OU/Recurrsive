/**
 * A page of the site as Markdown, made from the same elements the page is
 * drawn from: nothing is written twice, so a page and its text cannot say
 * different things. An assistant reads the text at the page's address with
 * `.md` after it, or by asking for `text/markdown` (next.config.ts).
 *
 * The rules are HTML's own, with no case for a page: what a screen reader is
 * not told (`aria-hidden`) is left out, what stands in `pre` keeps its lines,
 * and a table is a table. A component is what it returns.
 */

import { Fragment, isValidElement, type ReactNode } from 'react';
import Link from 'next/link';
import { markdownPath, PAGES } from './pages';
import { PRODUCT } from '@/lib/product';

/** What a part of a page becomes: words that run on in a line, or a block that stands apart. */
type Part = { readonly inline: string } | { readonly block: string };

type Props = Readonly<Record<string, unknown>> & { readonly children?: ReactNode };

const BLOCK = new Set(['address', 'article', 'aside', 'div', 'dl', 'dt', 'dd', 'figcaption', 'figure', 'footer', 'header', 'main', 'p', 'section', 'summary', 'details']);

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The characters Markdown would read as its own, said to be themselves. */
const escaped = (words: string): string => words.replace(/[\\`*[\]<]/g, '\\$&').replace(/(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])/g, '\\_');

/** A block of words never opens with what would make it a heading, a quote or a list. */
const opened = (words: string): string => words.replace(/^(#{1,6} |> |[-+] )/, '\\$1').replace(/^(\d+)([.)] )/, '$1\\$2');

/** Backticks to stand around words: one more than the longest run the words hold, and never fewer than `least`. */
const fenced = (words: string, runs: RegExp, least: number): string => '`'.repeat([...words.matchAll(runs)].reduce((most, m) => Math.max(most, m[0].length + 1), least));

/** Code within a line, between more backticks than it holds. */
function code(words: string): string {
  const fence = fenced(words, /`+/g, 1);
  const room = words.startsWith('`') || words.endsWith('`') ? ' ' : '';
  return `${fence}${room}${words}${room}${fence}`;
}

/** Where a link leads for whoever reads the text: another page of the site as text too, and every address whole. */
export function textAddress(href: string): string {
  if (!href.startsWith('/')) return href;
  const [path = '', hash] = href.split('#');
  const page = PAGES.some((p) => p.path === path);
  return `${PRODUCT.site}${page ? markdownPath(path) : path}${hash ? `#${hash}` : ''}`;
}

/** What an element draws once its components have answered; null for what shows nothing. */
function drawn(node: ReactNode): { tag: string; props: Props } | 'children' | null {
  if (!isValidElement<Props>(node)) return null;
  const { type, props } = node;
  if (type === Fragment) return 'children';
  if (type === Link) return { tag: 'a', props };
  if (typeof type !== 'string') return null;
  // What leads around the site, or does something on it, is not what the page says, and the picture for the other theme is the same picture
  // What is said about the page (the day it last changed) stands before the twin's words, not among them
  if (props['data-about-page'] !== undefined) return null;
  if (type === 'nav' || type === 'button' || props['aria-hidden'] === true || props['aria-hidden'] === 'true' || text(props['className']).split(' ').includes('only-dark')) return null;
  return { tag: type, props };
}

/** A component's answer in its place, as often as one answers with another; anything else as it is. */
function answered(node: ReactNode): ReactNode {
  let at = node;
  while (isValidElement<Props>(at) && typeof at.type === 'function' && at.type !== Link) at = (at.type as (props: Props) => ReactNode)(at.props);
  return at;
}

const childrenOf = (node: ReactNode): ReactNode[] => (Array.isArray(node) ? node.flatMap((n: ReactNode) => childrenOf(n)) : node === null || node === undefined || typeof node === 'boolean' ? [] : [node]);

/** Every character inside, lines kept: what stands in `pre`. */
function raw(node: ReactNode): string {
  return childrenOf(node).map((child) => {
    const at = answered(child);
    if (Array.isArray(at)) return raw(at);
    if (typeof at === 'string' || typeof at === 'number') return String(at);
    const element = drawn(at);
    if (element === null) return '';
    return raw(element === 'children' ? (isValidElement<Props>(at) ? at.props.children : null) : element.props.children);
  }).join('');
}

/** Words that run on, in one line. */
const line = (parts: readonly Part[]): string => parts.map((p) => ('inline' in p ? p.inline : p.block)).join('').replace(/[ \t]*\n[ \t]*/g, '\n').replace(/[ \t]+/g, ' ').trim();

/** Blocks, the words that run on between them made into paragraphs. */
function blocks(parts: readonly Part[]): string[] {
  const out: string[] = [];
  let run: Part[] = [];
  const close = (): void => {
    const words = line(run);
    if (words) out.push(opened(words));
    run = [];
  };
  for (const part of parts) {
    if ('inline' in part) run.push(part);
    else { close(); out.push(part.block); }
  }
  close();
  return out;
}

const indented = (words: string, by: number): string => words.replace(/\n(?=[^\n])/g, `\n${' '.repeat(by)}`);

function list(props: Props, ordered: boolean): string {
  const items = childrenOf(props.children).map(answered).flatMap((n) => (isValidElement<Props>(n) && n.type === 'li' ? [blocks(partsOf(n.props.children))] : []));
  // Items of one block each are read as a list; longer ones need the room
  const apart = items.some((i) => i.length > 1) ? '\n\n' : '\n';
  return items.map((item, i) => {
    const mark = ordered ? `${i + 1}. ` : '- ';
    return `${mark}${indented(item.join('\n\n'), mark.length)}`;
  }).join(apart);
}

function table(props: Props): string {
  const rows: string[][] = [];
  const read = (node: ReactNode): void => {
    for (const child of childrenOf(node).map(answered)) {
      if (Array.isArray(child)) { read(child); continue; }
      if (!isValidElement<Props>(child)) continue;
      if (child.type !== 'tr') { read(child.props.children); continue; }
      rows.push(childrenOf(child.props.children).map(answered).flatMap((cell) => (isValidElement<Props>(cell) ? [blocks(partsOf(cell.props.children)).join('<br>').replaceAll('|', '\\|').replaceAll('\n', ' ')] : [])));
    }
  };
  read(props.children);
  const [head = [], ...body] = rows;
  return [head, head.map(() => '---'), ...body].map((row) => `| ${row.join(' | ')} |`).join('\n');
}

/** An element of a page as Markdown. */
function element(tag: string, props: Props): Part[] {
  const inside = (): Part[] => partsOf(props.children);
  const within = (mark: string): Part[] => {
    const words = line(inside());
    return words ? [{ inline: `${mark}${words}${mark}` }] : [];
  };
  switch (tag) {
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
      return [{ block: `${'#'.repeat(Number(tag[1]))} ${line(inside())}` }];
    case 'pre': {
      const words = raw(props.children).replace(/\n$/, '');
      const fence = fenced(words, /^`+/gm, 3);
      return [{ block: `${fence}\n${words}\n${fence}` }];
    }
    case 'code': return [{ inline: code(raw(props.children).replace(/\s+/g, ' ')) }];
    case 'strong': case 'b': return within('**');
    case 'em': case 'i': return within('_');
    case 'br': return [{ inline: '\n' }];
    case 'hr': return [{ block: '---' }];
    case 'img': return text(props['alt']) ? [{ block: `![${escaped(text(props['alt']))}](${PRODUCT.site}${text(props['src'])})` }] : [];
    case 'ul': return [{ block: list(props, false) }];
    case 'ol': return [{ block: list(props, true) }];
    case 'table': return [{ block: table(props) }];
    case 'blockquote': return [{ block: blocks(inside()).join('\n\n').replace(/^/gm, '> ') }];
    case 'a': {
      const parts = inside();
      const to = textAddress(text(props['href']));
      const held = blocks(parts);
      // A whole card is one link on the page: its words stay blocks, and where it leads follows them
      if (parts.some((p) => 'block' in p)) return [...held.map((block) => ({ block })), { block: `<${to}>` }];
      const words = line(parts);
      return words ? [{ inline: `[${words}](${to})` }] : [];
    }
    default:
      return BLOCK.has(tag) ? blocks(inside()).map((block) => ({ block })) : inside();
  }
}

/** The parts a node of a page is made of. */
function partsOf(node: ReactNode): Part[] {
  const out: Part[] = [];
  let before: 'words' | 'element' | null = null;
  for (const child of childrenOf(node)) {
    const at = answered(child);
    if (typeof at === 'string' || typeof at === 'number') {
      out.push({ inline: escaped(String(at)) });
      before = 'words';
      continue;
    }
    const from = Array.isArray(at) ? 'children' : drawn(at);
    if (from === null) continue;
    const parts = from === 'children' ? partsOf(isValidElement<Props>(at) ? at.props.children : at) : element(from.tag, from.props);
    if (parts.length === 0) continue;
    // Two elements that touch, with no word or space between them, are set apart by the page's layout: a sentence never does that
    if (before === 'element' && 'inline' in parts[0]! && 'inline' in out.at(-1)! && from !== 'children' && from.tag !== 'br') out.push({ inline: ' · ' });
    for (const part of parts) out.push(part);
    before = 'element';
  }
  return out;
}

const HEADING = /^h[2-6]$/;

/** The heading of an element that has an address: the first one in it that is not of a part within it with an address of its own. */
function headingOf(node: ReactNode): { tag: string; props: Props } | undefined {
  if (!isValidElement<Props>(node) || !text(node.props['id'])) return undefined;
  const first = (inside: ReactNode): { tag: string; props: Props } | undefined => {
    for (const child of childrenOf(inside)) {
      const at = answered(child);
      const element = Array.isArray(at) ? undefined : drawn(at);
      if (element === null || (element && element !== 'children' && text(element.props['id']) && !HEADING.test(element.tag))) continue;
      if (element && element !== 'children' && HEADING.test(element.tag)) return element;
      const found = first(Array.isArray(at) ? at : isValidElement<Props>(at) ? at.props.children : null);
      if (found) return found;
    }
    return undefined;
  };
  return typeof node.type === 'string' ? first(node.props.children) : undefined;
}

/** A part of a page: the address it has in it, and what it is called. */
export interface PartOfPage { readonly id: string; readonly title: string; readonly level: number }

/** The sections of a page that have an address and a heading of their own, in order: what its contents list. */
export function contentsOf(page: ReactNode): PartOfPage[] {
  return childrenOf(page).flatMap((child) => {
    const at = answered(child);
    if (Array.isArray(at)) return contentsOf(at);
    if (!isValidElement<Props>(at)) return [];
    const heading = at.type === 'section' ? headingOf(at) : undefined;
    const own = heading ? [{ id: text(at.props['id']), title: raw(heading.props.children), level: Number(heading.tag[1]) }] : [];
    return [...own, ...contentsOf(at.props.children)];
  });
}

/** What stands in a node that a person reads, in order, one space between two pieces; the parts with an address of their own are left to themselves. */
function wordsOf(node: ReactNode): string {
  return childrenOf(node).map((child) => {
    const at = answered(child);
    if (Array.isArray(at)) return wordsOf(at);
    if (typeof at === 'string' || typeof at === 'number') return String(at);
    const element = drawn(at);
    if (element === null) return '';
    if (element === 'children') return isValidElement<Props>(at) ? wordsOf(at.props.children) : '';
    if (headingOf(at)) return '';
    // Within a word (`<b>in</b>separable`) nothing is put between; what stands apart on the page stands apart here
    const words = wordsOf(element.props.children);
    return BLOCK.has(element.tag) || /^(h[1-6]|li|td|th|pre|span)$/.test(element.tag) ? ` ${words} ` : words;
  }).join('').replace(/\s+/g, ' ');
}

/** A page, or a part of one that can be led to, with the words that are its own: those of the parts within it are theirs. */
export interface Passage { readonly id?: string; readonly title?: string; readonly words: string }

/** Whether a heading only leads to a page of the site: what stands under it is said there, and found there. */
function leadsElsewhere(heading: Props): boolean {
  const [only, ...more] = childrenOf(heading.children).map(answered);
  return more.length === 0 && isValidElement<Props>(only) && only.type === Link && PAGES.some((p) => p.path === text(only.props['href']));
}

/** The parts of a page that can be led to, in order. */
function partsWithin(page: ReactNode): Passage[] {
  return childrenOf(page).flatMap((child) => {
    const at = answered(child);
    if (Array.isArray(at)) return partsWithin(at);
    if (!isValidElement<Props>(at) || at.type === 'nav') return [];
    const heading = headingOf(at);
    if (!heading) return partsWithin(at.props.children);
    if (leadsElsewhere(heading.props)) return [];
    const title = wordsOf(heading.props.children).trim();
    const words = wordsOf(at.props.children).trim();
    return [{ id: text(at.props['id']), title, words: words.startsWith(title) ? words.slice(title.length).trim() : words }, ...partsWithin(at.props.children)];
  });
}

/** Everything a search can find on a page: what stands in no part of it with an address, then each such part. */
export function passagesOf(page: ReactNode): Passage[] {
  return [{ words: wordsOf(page).trim() }, ...partsWithin(page)];
}

/** What a page shows, as Markdown. What only leads elsewhere (`nav`) is not what it says. */
export function toMarkdown(page: ReactNode): string {
  return `${blocks(partsOf(page)).join('\n\n')}\n`;
}
