/**
 * Every page of the site as Markdown, and the two files an assistant looks
 * for first (https://llmstxt.org): the list of the pages, and all of them in
 * one. The table below is complete by its type: a written page added to the
 * list without its component does not compile.
 */

import { createElement, type ReactNode } from 'react';
import { passagesOf, toMarkdown } from './markdown';
import type { Entry } from './search';
import { changedOn } from './changed';
import { DOC_GROUPS, DOCS, listedOn, markdownPath, nameInFull, PAGES, WRITTEN, type Page, type PagePath } from './pages';
import { AlternativePage } from '@/components/AlternativePage';
import { RulePage } from '@/components/RulePage';
import Home from '@/app/page';
import Changelog from '@/app/changelog/page';
import Compare from '@/app/compare/page';
import Contact from '@/app/contact/page';
import Docs from '@/app/docs/page';
import ApiReference from '@/app/docs/api-reference/page';
import ApiShapes from '@/app/docs/api-shapes/page';
import Architecture from '@/app/docs/architecture/page';
import CliReference from '@/app/docs/cli-reference/page';
import Deployment from '@/app/docs/deployment/page';
import GettingStarted from '@/app/docs/getting-started/page';
import PullRequests from '@/app/docs/pull-requests/page';
import Limits from '@/app/docs/limits/page';
import Mcp from '@/app/docs/mcp/page';
import Rules from '@/app/docs/rules/page';
import YourData from '@/app/docs/your-data/page';
import Example from '@/app/example/page';
import Product from '@/app/product/page';
import { PRODUCT } from '@/lib/product';

/** What draws each page that is written. */
const PAGE: Readonly<Record<PagePath, () => ReactNode>> = {
  '/': Home,
  '/example': Example,
  '/product': Product,
  '/compare': Compare,
  '/docs': Docs,
  '/docs/getting-started': GettingStarted,
  '/docs/pull-requests': PullRequests,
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

/** A page of the site, as it is drawn. */
export function drawnPage(page: Page): ReactNode {
  if ('rule' in page) return createElement(RulePage, { page });
  return 'tool' in page ? createElement(AlternativePage, { page }) : createElement(PAGE[page.path]);
}

/**
 * A page as Markdown: what is said of it first, with the day it last changed
 * when one is given, then what it says. The day is a line of its own before
 * the words, so the record's hash is of the twin without that line
 * (`scripts/changed.mjs`): the day never changes what it is the day of.
 */
function written(page: Page, changed?: string): string {
  const { path, says } = page;
  const quoted = (words: string): string => JSON.stringify(words);
  const about = [`title: ${quoted(nameInFull(page))}`, `description: ${quoted(says)}`, `url: ${PRODUCT.site}${path === '/' ? '' : path}`, ...(changed ? [`changed: ${changed}`] : [])];
  return `---\n${about.join('\n')}\n---\n\n${toMarkdown(drawnPage(page))}`;
}

/** What a page says, as Markdown; none where the site has no such page. */
export function twin(address: string): string | undefined {
  const page = PAGES.find((p) => p.path === address);
  return page === undefined ? undefined : written(page, changedOn(page.path));
}

const listed = (pages: readonly Page[]): string => pages.map((p) => `- [${nameInFull(p)}](${PRODUCT.site}${markdownPath(p.path)}): ${p.says}`).join('\n');

/** The list of the site's pages, as https://llmstxt.org writes it. */
export function llmsTxt(): string {
  return `# ${PRODUCT.name}

> What to fix first in your code, and a check that the fix landed. ${PRODUCT.name} reads a TypeScript, JavaScript, Python or Go repository and answers with a short ranked list: each entry shows the code, says why it comes first and how to fix it, and the next analysis says whether the rule still finds it.

It is free and open source under Apache-2.0. It runs on your machine as a command line and an MCP server, in CI, or on a server of your own with a dashboard and an API. No language model is needed.

Every page below is Markdown. The page a person reads is at the same address without \`.md\`, and a request that accepts \`text/markdown\` is answered with the Markdown at either.

## The product

${listed(WRITTEN.filter((p) => p.path !== '/docs' && p.group === undefined))}

## Beside each tool it is weighed against

${listed(PAGES.filter((p) => 'tool' in p))}

${DOC_GROUPS.map((group) => `## Documentation: ${group.toLowerCase()}\n\n${listed(DOCS.filter((p) => p.group === group))}`).join('\n\n')}

## Optional

- [All of it in one file](${PRODUCT.site}/llms-full.txt)
- [Source](${PRODUCT.source})

### Each rule, with an example of what it finds and what it advises

${listed(PAGES.filter((p) => 'rule' in p))}
`;
}

/** Every page of the site, one after the other. */
export function llmsFullTxt(): string {
  return PAGES.map((p) => twin(p.path)).join('\n\n');
}

/** What each of several pages alike says that not all of them do: a sentence they share says nothing of any one. */
function itsOwn(alike: readonly string[]): string[] {
  const sentences = alike.map((words) => words.split(/(?<=[.?!:])\s+/));
  const pages = new Map<string, number>();
  for (const its of sentences) for (const sentence of new Set(its)) pages.set(sentence, (pages.get(sentence) ?? 0) + 1);
  return sentences.map((its) => its.filter((sentence) => alike.length === 1 || pages.get(sentence)! < alike.length).join(' '));
}

/** Everything a search of the site can lead to: each page, and each part of one that has an address. A page made from data is one thing, among those it is listed with, and found by what is its own. */
export function searchIndex(): Entry[] {
  const saidBy = (p: Page): string => passagesOf(drawnPage(p)).map(({ words }) => words).join(' ');
  const made = [...new Set(PAGES.map(listedOn))].flatMap((list): Entry[] => {
    if (!list) return [];
    const alike = PAGES.filter((p) => listedOn(p) === list);
    const own = itsOwn(alike.map(saidBy));
    return alike.map((p, i) => ({ at: p.path, page: list.title, title: p.title, words: own[i]! }));
  });
  return [
    ...WRITTEN.flatMap((p): Entry[] => passagesOf(drawnPage(p)).map(({ id, title, words }) => (
      id === undefined ? { at: p.path, page: p.title, title: p.title, words: `${p.shows ?? ''} ${p.says} ${words}`.trim() } : { at: `${p.path}#${id}`, page: p.title, title: title ?? p.title, words }
    ))),
    ...made,
  ];
}
