/**
 * The site's pages, once: the sitemap, the documentation's index and the
 * footer are made from this list, so a page added here is found everywhere.
 */

export interface SitePage {
  path: string;
  title: string;
  /** What a person finds there, in a sentence. */
  says: string;
  /** For a search engine, against the site's other pages. */
  priority: number;
  /** Changes with the product, or seldom. */
  often?: boolean;
}

export const PAGES: readonly SitePage[] = [
  { path: '/', title: 'Recurrsive', says: 'What it does, on a real project: a short ranked list, the code, the fix, and the check that it landed.', priority: 1, often: true },
  { path: '/example', title: 'A real result', says: 'Everything one analysis found in a public project, with the code of each place, and a fix followed to its check.', priority: 0.9, often: true },
  { path: '/product', title: 'Product', says: 'What an opportunity holds, how a decision becomes a verified fix, and every way in.', priority: 0.9, often: true },
  { path: '/docs', title: 'Documentation', says: 'Every page of the documentation.', priority: 0.9, often: true },
  { path: '/docs/getting-started', title: 'Getting started', says: 'Your first analysis, decisions, CI gating with SARIF, the server and dashboard, and MCP.', priority: 0.8, often: true },
  { path: '/docs/rules', title: 'The rules', says: 'Every rule: what it finds, how sure it is and why, the languages it reads and its fix.', priority: 0.8, often: true },
  { path: '/docs/cli-reference', title: 'CLI reference', says: 'Every command, option and subcommand, generated from the CLI itself.', priority: 0.7, often: true },
  { path: '/docs/api-reference', title: 'API reference', says: 'Authentication, roles, errors, real-time events and signed webhooks.', priority: 0.8, often: true },
  { path: '/docs/deployment', title: 'Deployment', says: 'Docker Compose or EasyPanel, configuration and operations.', priority: 0.6 },
  { path: '/docs/your-data', title: 'Your data', says: 'Every request that can leave your machine, and everything the server keeps, for how long.', priority: 0.7 },
  { path: '/docs/architecture', title: 'How it works', says: 'The pipeline from files to verified outcomes, and how confidence and ranking are computed.', priority: 0.6 },
  { path: '/docs/limits', title: 'What it does not do yet', says: 'What was not measured, what is not read, and what an analysis says when it could not judge.', priority: 0.7 },
  { path: '/changelog', title: 'Changelog', says: 'What changed, newest first.', priority: 0.7, often: true },
  { path: '/contact', title: 'Contact', says: 'How to reach the people who make it.', priority: 0.6 },
];

/** The documentation's own pages, without its index. */
export const DOCS = PAGES.filter((p) => p.path.startsWith('/docs/'));
