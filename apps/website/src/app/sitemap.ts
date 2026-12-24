import type { MetadataRoute } from 'next';
import { PAGES } from '@/lib/pages';
import { SITE_URL } from '@/lib/site';

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return PAGES.map((p) => ({
    url: p.path === '/' ? SITE_URL : `${SITE_URL}${p.path}`,
    lastModified: now,
    changeFrequency: p.often ? 'weekly' : 'monthly',
    priority: p.priority,
  }));
}
