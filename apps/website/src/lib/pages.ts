/**
 * The site's pages, once. What a page is called and what it says it holds is
 * read from here by the page itself, the sitemap, the documentation's
 * navigation and index, the footer and `/llms.txt`, so a page added here is
 * found everywhere, by a person and by an assistant.
 */

import type { Metadata } from 'next';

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

/** The address of a page of the site. */
export type PagePath = (typeof LIST)[number]['path'];

/** A page of the site, by an address the site has. */
export type ListedPage = SitePage & { readonly path: PagePath };

/** Every page of the site. */
export const PAGES: readonly ListedPage[] = LIST;

/** The documentation's own pages, without its index, as they are read one after the other. */
export const DOCS: readonly ListedPage[] = PAGES.filter((p) => p.group !== undefined);

/** A page of the list. */
export function pageAt(path: PagePath): ListedPage {
  return PAGES.find((p) => p.path === path) ?? LIST[0];
}

/** Where a page is read as Markdown: its address with `.md` after it. */
export const markdownPath = (path: string): string => (path === '/' ? '/index.md' : `${path}.md`);

/**
 * What a page tells a browser, a search engine and an assistant of itself:
 * its name and its sentence from the list, its own address as the canonical
 * one, and where it is read as Markdown.
 */
export function pageMetadata(path: PagePath, more: Metadata = {}): Metadata {
  const page = pageAt(path);
  return {
    title: page.group ? `${page.title} · Docs` : page.title,
    description: page.says,
    alternates: { canonical: path, types: { 'text/markdown': markdownPath(path) } },
    ...more,
  };
}

/** What a title is called in an address: the id of the part of a page it names. */
export const partAddress = (title: string): string => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
