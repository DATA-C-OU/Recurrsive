import type { MetadataRoute } from 'next';
import { PAGES } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';

/**
 * Every page there is. No page says when it last changed: the site is built
 * whole, so the only day at hand is the build's, and a search engine that is
 * told every page changed every day stops believing it.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map((p) => ({
    url: p.path === '/' ? PRODUCT.site : `${PRODUCT.site}${p.path}`,
    changeFrequency: p.often ? 'weekly' : 'monthly',
    priority: p.priority,
  }));
}
