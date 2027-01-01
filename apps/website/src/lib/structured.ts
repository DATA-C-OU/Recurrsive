/**
 * What a page is, said to a machine in the words of https://schema.org: a
 * search engine and an assistant read from it that this is software, whose it
 * is, what it costs, where the page stands among the others and what it is
 * about: of a rule, what the rest of the world calls the problem. Everything in it is on the
 * page or the site for a person too, and comes from the same list.
 */

import { changedOn } from './changed';
import { isDocumentation, listedOn, pageAt, PREVIEW, previewPath, shownTitle, type Page } from './pages';
import { PROMISE } from './site';
import { PRODUCT } from '@/lib/product';

type Thing = Readonly<Record<string, unknown>>;

const address = (path: string): string => `${PRODUCT.site}${path === '/' ? '' : path}`;
const known = (id: string): Thing => ({ '@id': `${PRODUCT.site}/#${id}` });
const [SITE, SOFTWARE, MAKER] = [known('site'), known('software'), known('maker')];

const ALWAYS: readonly Thing[] = [
  { '@type': 'Organization', ...MAKER, name: PRODUCT.company },
  { '@type': 'WebSite', ...SITE, name: PRODUCT.name, url: PRODUCT.site, description: PROMISE, inLanguage: 'en', publisher: MAKER },
  {
    '@type': 'SoftwareApplication', ...SOFTWARE, name: PRODUCT.name, url: PRODUCT.site, description: PROMISE, applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Linux, macOS, Windows', softwareRequirements: 'git', installUrl: `${PRODUCT.site}/docs/getting-started#install`, license: 'https://www.apache.org/licenses/LICENSE-2.0', isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' }, sameAs: PRODUCT.source, publisher: MAKER, image: `${PRODUCT.site}${previewPath('/')}`,
  },
];

/** The pages that lead to a page, from the home page to itself. */
function trail(page: Page): Array<{ path: string; title: string }> {
  if (page.path === '/') return [];
  const list = listedOn(page);
  return [pageAt('/'), ...(isDocumentation(page) ? [pageAt('/docs')] : []), ...(list ? [list] : []), page];
}

/** What a page is about: the product, a rule's problem as the rest of the world calls it, or the product and the tool beside it. */
function subject(page: Page): Thing | Thing[] {
  if ('rule' in page) return page.rule.knownAs.map(({ name, address: url }) => ({ '@type': 'DefinedTerm', name, ...(url ? { url } : {}) }));
  return 'tool' in page ? [SOFTWARE, { '@type': 'SoftwareApplication', name: page.tool.name, url: page.tool.site }] : SOFTWARE;
}

/** Everything a page says of itself to a machine. */
export function structured(page: Page): Thing {
  const url = address(page.path);
  const crumbs = trail(page);
  const changed = changedOn(page.path);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      ...ALWAYS,
      {
        '@type': isDocumentation(page) ? 'TechArticle' : 'WebPage', '@id': `${url}#page`, url, name: shownTitle(page), headline: shownTitle(page), description: page.says,
        inLanguage: 'en', isPartOf: SITE, publisher: MAKER, image: { '@type': 'ImageObject', url: `${PRODUCT.site}${previewPath(page.path)}`, ...PREVIEW },
        about: subject(page),
        // The day its words last changed, where the record shows one: the page says the same day to whoever reads it
        ...(changed ? { dateModified: changed } : {}),
      },
      ...(crumbs.length === 0 ? [] : [{
        '@type': 'BreadcrumbList',
        itemListElement: crumbs.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.title, item: address(p.path) })),
      }]),
    ],
  };
}
