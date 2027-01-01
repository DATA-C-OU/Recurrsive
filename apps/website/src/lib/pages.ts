/**
 * The site's pages, once. What a page is called and what it says it holds is
 * read from here by the page itself, the sitemap, the documentation's
 * navigation and index, the footer and `/llms.txt`, so a page added here is
 * found everywhere, by a person and by an assistant. Each rule and each
 * alternative has a page of its own, made from what is known of it.
 */

import type { Metadata } from 'next';
import { ALTERNATIVES, type Alternative } from './alternatives';
import { RULES, type Rule } from './results';
import { PROMISE } from './site';
import { PRODUCT } from '@/lib/product';

/** The parts of the documentation, in the order they are read. */
export const DOC_GROUPS = ['Start', 'Reference', 'Your own server'] as const;

interface SitePage {
  path: string;
  /**
   * Its name: in the bar, the footer, the documentation's menu, a trail of
   * pages, and at the top of a page of the documentation. One page has one,
   * so whoever presses it lands where it said.
   */
  title: string;
  /** What a browser's tab, a search result and a shared link call it, where its name says too little on its own. */
  shows?: string;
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
  { path: '/', title: PRODUCT.name, says: 'What it does, on a real project: a short ranked list, the code, the fix, and the check that it landed.', priority: 1, often: true },
  { path: '/product', title: 'Product', shows: 'The product: from a finding to a verified fix', says: 'What an opportunity holds, how a decision becomes a verified fix, and every way in.', priority: 0.9, often: true },
  { path: '/example', title: 'Example', says: 'Everything one analysis found in a public project, with the code of each place, and a fix followed to its check.', priority: 0.9, often: true },
  { path: '/compare', title: 'Compare', shows: `${PRODUCT.name} compared with its alternatives`, says: `What ${PRODUCT.name}, SonarQube, Semgrep, Snyk Code, GitHub Code Security, CodeRabbit and CodeScene each find, cost and check, from their makers’ own pages, and when to choose which.`, priority: 0.8 },
  { path: '/docs', title: 'Docs', shows: 'Documentation', says: 'Every page of the documentation.', priority: 0.9, often: true },
  { path: '/docs/getting-started', title: 'Getting started', says: 'Install it, your first analysis, decisions, the server and dashboard, and MCP.', priority: 0.8, often: true, group: 'Start' },
  { path: '/docs/pull-requests', title: 'Pull requests', shows: 'Pull request checks in GitHub Actions, GitLab CI/CD, Azure Pipelines and Bitbucket', says: 'Each finding a change introduces beside its line, in your pipeline and with no upload, and a gate an existing codebase can pass.', priority: 0.8, often: true, group: 'Start' },
  { path: '/docs/architecture', title: 'How it works', says: 'The pipeline from files to verified outcomes, and how confidence and ranking are computed.', priority: 0.6, group: 'Start' },
  { path: '/docs/limits', title: 'Limits', says: 'What was not measured, what is not read, and what an analysis says when it could not judge.', priority: 0.7, group: 'Start' },
  { path: '/docs/rules', title: 'Rules', says: 'Every rule: what it finds, how sure it is and why, the languages it reads and its fix.', priority: 0.8, often: true, group: 'Reference' },
  { path: '/docs/cli-reference', title: 'CLI reference', says: 'Every command, option and subcommand, generated from the CLI itself.', priority: 0.7, often: true, group: 'Reference' },
  { path: '/docs/mcp', title: 'MCP server', says: 'Give a coding agent the analysis: set it up, and every tool, resource and prompt it then has.', priority: 0.8, often: true, group: 'Reference' },
  { path: '/docs/api-reference', title: 'API reference', says: 'Every operation, with the role it needs, what it takes and what it answers; signing in, errors, real-time events and signed webhooks.', priority: 0.8, often: true, group: 'Reference' },
  { path: '/docs/api-shapes', title: 'API schemas', says: 'Every shape the API’s answers are made of, field by field: an opportunity, a finding, a place with its code.', priority: 0.6, often: true, group: 'Reference' },
  { path: '/docs/deployment', title: 'Self-hosting', says: 'Docker Compose or EasyPanel, configuration and operations.', priority: 0.6, group: 'Your own server' },
  { path: '/docs/your-data', title: 'Your data', says: 'Every request that can leave your machine, and everything the server keeps, for how long.', priority: 0.7, group: 'Your own server' },
  { path: '/changelog', title: 'Changelog', shows: 'Changelog: what changed, newest first', says: 'What changed, newest first. Nothing has been released yet.', priority: 0.7, often: true },
  { path: '/contact', title: 'Contact', shows: 'Contact: bugs, questions, vulnerabilities, contributions', says: 'Report a bug, ask a question, report a vulnerability in private, or contribute.', priority: 0.6 },
] as const satisfies readonly SitePage[];

/** The address of a page that is written, one by one. */
export type PagePath = (typeof LIST)[number]['path'];

/** A page of the site, by an address the site has. */
export type ListedPage = SitePage & { readonly path: PagePath };

/** A page made from data, one of several alike, which a page that is written lists. */
interface MadePage extends SitePage { readonly of: PagePath }
/** A rule's own page. */
export interface RulePage extends MadePage { readonly of: '/docs/rules'; readonly rule: Rule }
/** The product beside one other tool. */
export interface AlternativePage extends MadePage { readonly of: '/compare'; readonly tool: Alternative }
/** Any page of the site. */
export type Page = ListedPage | RulePage | AlternativePage;

/** The first sentence, without the marks that say what is code: what a list or a search engine shows of a page. */
const firstSentence = (words: string): string => (/^[^]+?[.!?](?=\s|$)/.exec(words)?.[0] ?? words).replaceAll('`', '');

/** Letters and digits alone, to tell whether a name already stands in a title however it is spaced. */
const plain = (words: string): string => words.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** How many rules each name is given to: one that several share ("data loss") tells none of them from the others. */
const GIVEN_TO = RULES.flatMap((rule) => rule.knownAs.map((k) => plain(k.name))).reduce((count, name) => count.set(name, (count.get(name) ?? 0) + 1), new Map<string, number>());

/**
 * What a search result calls a rule's page: the name the rest of the world
 * gives what it finds, then the rule's own. A person looks for "SQL
 * injection", not for the words this product chose, and an assistant asked
 * about it matches the same name. The name is the most common one that is
 * this rule's alone and is a name, not an entry of a catalog ("CWE-89",
 * which the page gives beside it). Nothing where the title says it already.
 */
function calledByItsName(rule: Rule): string | undefined {
  const known = rule.knownAs.find((k) => k.address === undefined && GIVEN_TO.get(plain(k.name)) === 1);
  if (!known || plain(rule.title).includes(plain(known.name))) return undefined;
  // A name that is a word is written as a title's first word; one that is code (`max_tokens`, `.env.example`) as it is
  const name = /^[a-z][a-z-]*( |$)/.test(known.name) ? known.name[0]!.toUpperCase() + known.name.slice(1) : known.name;
  return `${name}: ${rule.title}`;
}

const RULE_PAGES: readonly RulePage[] = RULES.map((rule) => {
  const shows = calledByItsName(rule);
  return { path: rule.page, title: rule.title, ...(shows ? { shows } : {}), says: firstSentence(rule.why), priority: 0.5, often: true, of: '/docs/rules', rule };
});

const ALTERNATIVE_PAGES: readonly AlternativePage[] = ALTERNATIVES.map((tool) => ({
  path: `/compare/${tool.id}`, title: `${PRODUCT.name} vs ${tool.name}`, says: `What ${PRODUCT.name} and ${tool.name} each find, cost and check before and after a fix, with the source of every answer, and when ${tool.name} is the better choice.`,
  priority: 0.7, of: '/compare', tool,
}));

/** The pages that are written, without those made from data. */
export const WRITTEN: readonly ListedPage[] = LIST;

/** Every page of the site. */
export const PAGES: readonly Page[] = [...LIST, ...ALTERNATIVE_PAGES, ...RULE_PAGES];

/** The documentation's own pages, without its index, as they are read one after the other. */
export const DOCS: readonly ListedPage[] = WRITTEN.filter((p) => p.group !== undefined);

/** A page that is written. */
export function pageAt(path: PagePath): ListedPage {
  return WRITTEN.find((p) => p.path === path) ?? LIST[0];
}

/** The places the bar at the top of every page leads to, one press each: nothing is behind a menu that opens on hover. By what the bar says of them, and no more. */
export const PLACES = (['/product', '/example', '/compare', '/docs', '/changelog'] as const).map((path) => ({ path, title: pageAt(path).title }));

/** The page of a rule, by its address or by the rule's id. */
export const rulePageOf = (pathOrId: string): RulePage | undefined => RULE_PAGES.find((p) => p.path === pathOrId || p.rule.id === pathOrId);

/** The page of an alternative, by its id. */
export const alternativePageOf = (id: string): AlternativePage | undefined => ALTERNATIVE_PAGES.find((p) => p.tool.id === id);

/** Where a rule stands on the site; the list of them all for one the product no longer has. */
export const ruleAddress = (id: string): string => rulePageOf(id)?.path ?? '/docs/rules';

/** The pages a page of the documentation stands among, in the order they are read. */
export const amongst = (page: Page): readonly Page[] => ('rule' in page ? RULE_PAGES : 'tool' in page ? ALTERNATIVE_PAGES : DOCS);

/** The page that lists a page made from data. */
export const listedOn = (page: Page): ListedPage | undefined => ('of' in page ? pageAt(page.of) : undefined);

/** Whether a page is one of the documentation's, or one that such a page lists. */
export const isDocumentation = (page: Page): boolean => (listedOn(page) ?? page).group !== undefined;

/** Where a page is read as Markdown: its address with `.md` after it. */
export const markdownPath = (path: string): string => (path === '/' ? '/index.md' : `${path}.md`);

/** A page's name where nothing around it says which site it is of: its longer one, when it has one. */
export const nameInFull = (page: { title: string; shows?: string }): string => page.shows ?? page.title;

/** What a page is called away from the site's own menus: the home page by what the product promises. */
export const shownTitle = (page: { path: string; title: string; shows?: string }): string => (page.path === '/' ? PROMISE : nameInFull(page));

/** The picture a link to a page is shown with: its size, as every service that shows one expects it, and its address. */
export const PREVIEW = { width: 1200, height: 630 } as const;
export const previewPath = (path: string): string => `/preview${path === '/' ? '/index' : path}.png`;

/**
 * What a page tells a browser, a search engine, an assistant and whoever is
 * sent a link to it: its name and its sentence from the list, its own address
 * as the canonical one, where it is read as Markdown, and its picture.
 */
export function pageMetadata(at: PagePath | Page, more: Metadata = {}): Metadata {
  const page = typeof at === 'string' ? pageAt(at) : at;
  const shown = { title: shownTitle(page), description: page.says, images: [{ url: previewPath(page.path), ...PREVIEW, alt: `${shownTitle(page)}. ${page.says}` }] };
  return {
    // A rule's page led by the name it is searched for says enough alone; otherwise it says it is a rule
    title: 'rule' in page ? page.shows ?? `${page.title} · Rules` : page.group ? `${page.title} · Docs` : nameInFull(page),
    description: page.says,
    alternates: { canonical: page.path, types: { 'text/markdown': markdownPath(page.path) } },
    openGraph: { ...shown, type: 'website', locale: 'en_US', siteName: PRODUCT.name, url: page.path },
    twitter: { ...shown, card: 'summary_large_image' },
    ...more,
  };
}

/** What a title is called in an address: the id of the part of a page it names. */
export const partAddress = (title: string): string => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
