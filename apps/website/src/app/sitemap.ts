import type { MetadataRoute } from 'next';
import { changedOn } from '@/lib/changed';
import { PAGES } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';

/**
 * Every page there is. A page says when it last changed only where the record
 * kept with the site shows it (`lib/changed.ts`): the day its own words last
 * moved, never the build's, which would be said of every page at every build
 * until a search engine stopped believing it.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map((p) => {
    const changed = changedOn(p.path);
    return {
      url: p.path === '/' ? PRODUCT.site : `${PRODUCT.site}${p.path}`,
      ...(changed ? { lastModified: changed } : {}),
      changeFrequency: p.often ? 'weekly' : 'monthly',
      priority: p.priority,
    };
  });
}
