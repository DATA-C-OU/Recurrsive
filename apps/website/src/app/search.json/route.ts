import { searchIndex } from '@/lib/twins';

export const dynamic = 'force-static';

/** What the site's search looks through, asked for when it is first opened. */
export const GET = (): Response => Response.json(searchIndex());
