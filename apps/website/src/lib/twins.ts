/**
 * Every page of the site as Markdown, and the two files an assistant looks
 * for first (https://llmstxt.org): the list of the pages, and all of them in
 * one. The table below is complete by its type: a page added to the list
 * without its component does not compile.
 */

import { createElement, type ReactNode } from 'react';
import { passagesOf, toMarkdown } from './markdown';
import type { Entry } from './search';
import { DOC_GROUPS, DOCS, markdownPath, pageAt, PAGES, type ListedPage, type PagePath } from './pages';
import { SITE_URL } from './site';
import Home from '@/app/page';
import Changelog from '@/app/changelog/page';
import Contact from '@/app/contact/page';
import Docs from '@/app/docs/page';
import ApiReference from '@/app/docs/api-reference/page';
import ApiShapes from '@/app/docs/api-shapes/page';
import Architecture from '@/app/docs/architecture/page';
import CliReference from '@/app/docs/cli-reference/page';
import Deployment from '@/app/docs/deployment/page';
import GettingStarted from '@/app/docs/getting-started/page';
import Limits from '@/app/docs/limits/page';
import Mcp from '@/app/docs/mcp/page';
import Rules from '@/app/docs/rules/page';
import YourData from '@/app/docs/your-data/page';
import Example from '@/app/example/page';
import Product from '@/app/product/page';

/** What draws each page. */
export const PAGE: Readonly<Record<PagePath, () => ReactNode>> = {
  '/': Home,
  '/example': Example,
  '/product': Product,
  '/docs': Docs,
  '/docs/getting-started': GettingStarted,
  '/docs/rules': Rules,
  '/docs/cli-reference': CliReference,
  '/docs/api-reference': ApiReference,
  '/docs/api-shapes': ApiShapes,
  '/docs/mcp': Mcp,
  '/docs/deployment': Deployment,
  '/docs/your-data': YourData,
  '/docs/architecture': Architecture,
  '/docs/limits': Limits,
  '/changelog': Changelog,
  '/contact': Contact,
};

/** The page at an address of the site, or none. */
const pathOf = (address: string): PagePath | undefined => PAGES.find((p) => p.path === address)?.path;

/** What a page says, as Markdown; none where the site has no such page. */
export function twin(address: string): string | undefined {
  const path = pathOf(address);
  if (path === undefined) return undefined;
  const { title, says } = pageAt(path);
  const quoted = (words: string): string => JSON.stringify(words);
  return `---\ntitle: ${quoted(title)}\ndescription: ${quoted(says)}\nurl: ${SITE_URL}${path === '/' ? '' : path}\n---\n\n${toMarkdown(createElement(PAGE[path]))}`;
}

const listed = (pages: readonly ListedPage[]): string => pages.map((p) => `- [${p.title}](${SITE_URL}${markdownPath(p.path)}): ${p.says}`).join('\n');

/** The list of the site's pages, as https://llmstxt.org writes it. */
export function llmsTxt(): string {
  return `# Recurrsive

> What to fix first in your code, and a check that the fix landed. Recurrsive reads a TypeScript, JavaScript, Python or Go repository and answers with a short ranked list: each entry shows the code, says why it comes first and how to fix it, and the next analysis says whether the rule still finds it.

It is free and open source under Apache-2.0. It runs on your machine as a command line and an MCP server, in CI, or on a server of your own with a dashboard and an API. No language model is needed.

Every page below is Markdown. The page a person reads is at the same address without \`.md\`, and a request that accepts \`text/markdown\` is answered with the Markdown at either.

## The product

${listed(PAGES.filter((p) => p.path !== '/docs' && p.group === undefined))}

${DOC_GROUPS.map((group) => `## Documentation: ${group.toLowerCase()}\n\n${listed(DOCS.filter((p) => p.group === group))}`).join('\n\n')}

## Optional

- [All of it in one file](${SITE_URL}/llms-full.txt)
- [Source](https://github.com/DATA-C-OU/Recurrsive)
`;
}

/** Every page of the site, one after the other. */
export function llmsFullTxt(): string {
  return PAGES.map((p) => twin(p.path)).join('\n\n');
}

/** Everything a search of the site can lead to: each page, and each part of one that has an address. */
export function searchIndex(): Entry[] {
  return PAGES.flatMap((p) => passagesOf(createElement(PAGE[p.path])).map(({ id, title, words }): Entry => (
    id === undefined ? { at: p.path, page: p.title, title: p.title, words: `${p.says} ${words}` } : { at: `${p.path}#${id}`, page: p.title, title: title ?? p.title, words }
  )));
}
