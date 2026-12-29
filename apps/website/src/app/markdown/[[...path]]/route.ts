/**
 * A page of the site as Markdown. It is reached at the page's own address,
 * with `.md` after it or asked for as `text/markdown` (next.config.ts), and
 * is made once, when the site is built.
 */

import { PAGES } from '@/lib/pages';
import { twin } from '@/lib/twins';
import { PRODUCT } from '@/lib/product';

export const dynamic = 'force-static';
export const dynamicParams = false;

const segments = (path: string): string[] => path.split('/').filter(Boolean);

export function generateStaticParams(): Array<{ path: string[] }> {
  return PAGES.map((p) => ({ path: segments(p.path) }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ path?: string[] }> }): Promise<Response> {
  const path = `/${((await params).path ?? []).join('/')}`;
  const words = twin(path);
  if (words === undefined) return new Response('No page of the site is at this address.\n', { status: 404 });
  return new Response(words, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      // The page a person reads is the one a search engine should name
      Link: `<${PRODUCT.site}${path === '/' ? '' : path}>; rel="canonical"`,
    },
  });
}
