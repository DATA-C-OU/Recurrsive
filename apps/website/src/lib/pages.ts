/**
 * The site's pages, once. What a page is called and what it says it holds is
 * read from here by the page itself, the sitemap, the documentation's
 * navigation and index, the footer and `/llms.txt`, so a page added here is
 * found everywhere, by a person and by an assistant. Each rule has a page of
 * its own, made from the catalog.
 */

import type { Metadata } from 'next';
import { RULES, type Rule } from './results';
import { PROMISE } from './site';

/** The parts of the documentation, in the order they are read. */
export const DOC_GROUPS = ['Start', 'Reference', 'Run it', 'Know it'] as const;

interface SitePage {
  path: string;
  title: string;
  /** What a person finds there, in a sentence. */
  says: string;
  /** For a search engine, against the site's other pages. */
  priority: number;
  /** Changes with the product, or seldom. */
  often?: boolean;
  /** The part of the documentation it belongs to. */
  group?: (typeof DOC_GROUPS)[number];
}

const LIST = [
  { path: '/', title: 'Recurrsive', says: 'What it does, on a real project: a short ranked list, the code, the fix, and the check that it landed.', priority: 1, often: true },
  { path: '/example', title: 'A real result', says: 'Everything one analysis found in a public project, with the code of each place, and a fix followed to its check.', priority: 0.9, often: true },
  { path: '/product', title: 'Product', says: 'What an opportunity holds, how a decision becomes a verified fix, and every way in.', priority: 0.9, often: true },
  { path: '/docs', title: 'Documentation', says: 'Every page of the documentation.', priority: 0.9, often: true },
  { path: '/docs/getting-started', title: 'Getting started', says: 'Your first analysis, decisions, CI gating with SARIF, the server and dashboard, and MCP.', priority: 0.8, often: true, group: 'Start' },
  { path: '/docs/rules', title: 'The rules', says: 'Every rule: what it finds, how sure it is and why, the languages it reads and its fix.', priority: 0.8, often: true, group: 'Reference' },
  { path: '/docs/cli-reference', title: 'CLI reference', says: 'Every command, option and subcommand, generated from the CLI itself.', priority: 0.7, often: true, group: 'Reference' },
  { path: '/docs/api-reference', title: 'API reference', says: 'Every operation, with the role it needs, what it takes and what it answers; signing in, errors, real-time events and signed webhooks.', priority: 0.8, often: true, group: 'Reference' },
  { path: '/docs/api-shapes', title: 'What API answers hold', says: 'Every shape the API’s answers are made of, field by field: an opportunity, a finding, a place with its code.', priority: 0.6, often: true, group: 'Reference' },
  { path: '/docs/mcp', title: 'MCP server', says: 'Give a coding agent the analysis: set it up, and every tool, resource and prompt it then has.', priority: 0.8, often: true, group: 'Reference' },
  { path: '/docs/deployment', title: 'Deployment', says: 'Docker Compose or EasyPanel, configuration and operations.', priority: 0.6, group: 'Run it' },
  { path: '/docs/your-data', title: 'Your data', says: 'Every request that can leave your machine, and everything the server keeps, for how long.', priority: 0.7, group: 'Run it' },
  { path: '/docs/architecture', title: 'How it works', says: 'The pipeline from files to verified outcomes, and how confidence and ranking are computed.', priority: 0.6, group: 'Know it' },
  { path: '/docs/limits', title: 'What it does not do yet', says: 'What was not measured, what is not read, and what an analysis says when it could not judge.', priority: 0.7, group: 'Know it' },
  { path: '/changelog', title: 'Changelog', says: 'What changed, newest first. Nothing has been released yet.', priority: 0.7, often: true },
  { path: '/contact', title: 'Contact', says: 'Report a bug, ask a question, report a vulnerability in private, or contribute.', priority: 0.6 },
] as const satisfies readonly SitePage[];

/** The address of a page that is written, one by one. */
export type PagePath = (typeof LIST)[number]['path'];

/** A page of the site, by an address the site has. */
export type ListedPage = SitePage & { readonly path: PagePath };

/** A rule's own page: one entry of the rules, drawn as every other. */
export interface RulePage extends SitePage { readonly of: '/docs/rules'; readonly rule: Rule }

/** The first sentence, without the marks that say what is code: what a list or a search engine shows of a page. */
const firstSentence = (words: string): string => (/^[^]+?[.!?](?=\s|$)/.exec(words)?.[0] ?? words).replaceAll('`', '');

const RULE_PAGES: readonly RulePage[] = RULES.map((rule) => ({ path: rule.page, title: rule.title, says: firstSentence(rule.why), priority: 0.5, often: true, of: '/docs/rules', rule }));

/** The pages that are written, without the rules' own. */
export const WRITTEN: readonly ListedPage[] = LIST;

/** Every page of the site. */
export const PAGES: ReadonlyArray<ListedPage | RulePage> = [...LIST, ...RULE_PAGES];

/** The documentation's own pages, without its index, as they are read one after the other. */
export const DOCS: readonly ListedPage[] = WRITTEN.filter((p) => p.group !== undefined);

/** A page that is written. */
export function pageAt(path: PagePath): ListedPage {
  return WRITTEN.find((p) => p.path === path) ?? LIST[0];
}

/** The page of a rule, by its address or by the rule's id. */
export const rulePageOf = (pathOrId: string): RulePage | undefined => RULE_PAGES.find((p) => p.path === pathOrId || p.rule.id === pathOrId);

/** Where a rule stands on the site; the list of them all for one the product no longer has. */
export const ruleAddress = (id: string): string => rulePageOf(id)?.path ?? '/docs/rules';

/** The pages a page of the documentation stands among, in the order they are read. */
export const amongst = (page: ListedPage | RulePage): ReadonlyArray<ListedPage | RulePage> => ('rule' in page ? RULE_PAGES : DOCS);

/** Where a page is read as Markdown: its address with `.md` after it. */
export const markdownPath = (path: string): string => (path === '/' ? '/index.md' : `${path}.md`);

/** What a link to a page is called where it is shown: the home page by what the product promises. */
export const shownTitle = (page: { path: string; title: string }): string => (page.path === '/' ? PROMISE : page.title);

/** The picture a link to a page is shown with: its size, as every service that shows one expects it, and its address. */
export const PREVIEW = { width: 1200, height: 630 } as const;
export const previewPath = (path: string): string => `/preview${path === '/' ? '/index' : path}.png`;

/**
 * What a page tells a browser, a search engine, an assistant and whoever is
 * sent a link to it: its name and its sentence from the list, its own address
 * as the canonical one, where it is read as Markdown, and its picture.
 */
export function pageMetadata(at: PagePath | RulePage, more: Metadata = {}): Metadata {
  const page = typeof at === 'string' ? pageAt(at) : at;
  const shown = { title: shownTitle(page), description: page.says, images: [{ url: previewPath(page.path), ...PREVIEW, alt: `${shownTitle(page)}. ${page.says}` }] };
  return {
    title: 'rule' in page ? `${page.title} · Rules` : page.group ? `${page.title} · Docs` : page.title,
    description: page.says,
    alternates: { canonical: page.path, types: { 'text/markdown': markdownPath(page.path) } },
    openGraph: { ...shown, type: 'website', locale: 'en_US', siteName: 'Recurrsive', url: page.path },
    twitter: { ...shown, card: 'summary_large_image' },
    ...more,
  };
}

/** What a title is called in an address: the id of the part of a page it names. */
export const partAddress = (title: string): string => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
