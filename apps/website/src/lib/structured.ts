/**
 * What a page is, said to a machine in the words of https://schema.org: a
 * search engine and an assistant read from it that this is software, whose it
 * is, what it costs, where the page stands among the others and, of a rule,
 * what the rest of the world calls the problem. Everything in it is on the
 * page or the site for a person too, and comes from the same list.
 */

import { DOCS, pageAt, PREVIEW, previewPath, shownTitle, type ListedPage, type RulePage } from './pages';
import { PROMISE, REPOSITORY, SITE_URL } from './site';

type Thing = Readonly<Record<string, unknown>>;

const address = (path: string): string => `${SITE_URL}${path === '/' ? '' : path}`;
const known = (id: string): Thing => ({ '@id': `${SITE_URL}/#${id}` });
const [SITE, SOFTWARE, MAKER] = [known('site'), known('software'), known('maker')];

const ALWAYS: readonly Thing[] = [
  { '@type': 'Organization', ...MAKER, name: 'DATA C' },
  { '@type': 'WebSite', ...SITE, name: 'Recurrsive', url: SITE_URL, description: PROMISE, inLanguage: 'en', publisher: MAKER },
  {
    '@type': 'SoftwareApplication', ...SOFTWARE, name: 'Recurrsive', url: SITE_URL, description: PROMISE, applicationCategory: 'DeveloperApplication',
    softwareRequirements: 'Node.js 22, git', license: 'https://www.apache.org/licenses/LICENSE-2.0', isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' }, sameAs: REPOSITORY, publisher: MAKER, image: `${SITE_URL}${previewPath('/')}`,
  },
];

/** The pages that lead to a page, from the home page to itself. */
function trail(page: ListedPage | RulePage): Array<{ path: string; title: string }> {
  if (page.path === '/') return [];
  const above = 'of' in page ? [pageAt('/docs'), pageAt(page.of)] : DOCS.some((p) => p.path === page.path) ? [pageAt('/docs')] : [];
  return [pageAt('/'), ...above, page];
}

/** Everything a page says of itself to a machine. */
export function structured(page: ListedPage | RulePage): Thing {
  const url = address(page.path);
  const crumbs = trail(page);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      ...ALWAYS,
      {
        '@type': page.group || 'of' in page ? 'TechArticle' : 'WebPage', '@id': `${url}#page`, url, name: shownTitle(page), headline: shownTitle(page), description: page.says,
        inLanguage: 'en', isPartOf: SITE, publisher: MAKER, image: { '@type': 'ImageObject', url: `${SITE_URL}${previewPath(page.path)}`, ...PREVIEW },
        about: 'rule' in page ? page.rule.knownAs.map(({ name, address: url }) => ({ '@type': 'DefinedTerm', name, ...(url ? { url } : {}) })) : SOFTWARE,
      },
      ...(crumbs.length === 0 ? [] : [{
        '@type': 'BreadcrumbList',
        itemListElement: crumbs.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.title, item: address(p.path) })),
      }]),
    ],
  };
}
