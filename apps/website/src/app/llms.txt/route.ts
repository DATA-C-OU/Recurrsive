import { llmsTxt } from '@/lib/twins';

export const dynamic = 'force-static';

/** The list of the site's pages for an assistant. */
export const GET = (): Response => new Response(llmsTxt(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
