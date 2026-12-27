import type { MetadataRoute } from 'next';
import { PAGES } from '@/lib/pages';
import { SITE_URL } from '@/lib/site';

/**
 * Every page there is. No page says when it last changed: the site is built
 * whole, so the only day at hand is the build's, and a search engine that is
 * told every page changed every day stops believing it.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map((p) => ({
    url: p.path === '/' ? SITE_URL : `${SITE_URL}${p.path}`,
    changeFrequency: p.often ? 'weekly' : 'monthly',
    priority: p.priority,
  }));
}
