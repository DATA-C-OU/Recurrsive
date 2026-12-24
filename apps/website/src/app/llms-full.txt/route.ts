import { llmsFullTxt } from '@/lib/twins';

export const dynamic = 'force-static';

/** Every page of the site in one file, for an assistant. */
export const GET = (): Response => new Response(llmsFullTxt(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
