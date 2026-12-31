/**
 * The picture a link to a page is shown with, in a chat, a feed or a search:
 * what the page is called and what it holds, beside the mark in paper. One
 * for every page of the site, from the same list as everything else said of
 * it (lib/pages.ts), and made once, when the site is built.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { PAGES, PREVIEW, previewPath, shownTitle } from '@/lib/pages';
import { MARK } from '../../../../../../packages/brand/mark';
import { PRINT } from '../../../../../../packages/brand/print';
import { PRODUCT } from '@/lib/product';

export const dynamic = 'force-static';
export const dynamicParams = false;

const BRAND = join(process.cwd(), '../../packages/brand');

export function generateStaticParams(): Array<{ path: string[] }> {
  return PAGES.map((p) => ({ path: previewPath(p.path).split('/').slice(2) }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const asked = `/preview/${(await params).path.join('/')}`;
  const page = PAGES.find((p) => previewPath(p.path) === asked);
  if (!page) return new Response('No page of the site has this picture.\n', { status: 404 });
  const [medium, bold, paper] = await Promise.all(['fonts/Inter-Medium.woff', 'fonts/Inter-Bold.woff', 'mark-in-paper.jpg'].map((file) => readFile(join(BRAND, file))));
  const title = shownTitle(page);
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: '100%', height: '100%', background: PRINT['bg-canvas'], color: PRINT['text-primary'], fontFamily: 'Inter' }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: 720, padding: '64px 0 60px 72px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18, fontSize: 34, fontWeight: 700, letterSpacing: '-0.02em' }}>
            <img src={MARK} width={52} height={52} alt="" />
            {PRODUCT.name}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            <div style={{ fontSize: title.length > 72 ? 42 : title.length > 48 ? 50 : 62, fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1.12 }}>{title}</div>
            <div style={{ color: PRINT['text-secondary'], fontSize: 27, lineHeight: 1.42, lineClamp: 3 }}>{page.says}</div>
          </div>
          <div style={{ color: PRINT['text-tertiary'], fontSize: 24 }}>{`${PRODUCT.domain}${page.path === '/' ? '' : page.path}`}</div>
        </div>
        <img src={`data:image/jpeg;base64,${paper!.toString('base64')}`} width={540} height={540} alt="" style={{ position: 'absolute', top: 45, left: 836 }} />
      </div>
    ),
    { ...PREVIEW, fonts: [{ name: 'Inter', data: medium!, weight: 500 }, { name: 'Inter', data: bold!, weight: 700 }] },
  );
}
