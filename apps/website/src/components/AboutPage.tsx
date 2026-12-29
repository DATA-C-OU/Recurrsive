import { structured } from '@/lib/structured';
import type { Page } from '@/lib/pages';

/** What the page is, for a search engine and an assistant (lib/structured.ts). Nothing in it can end the element it stands in. */
export function AboutPage({ page }: { page: Page }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structured(page)).replaceAll('<', '\\u003c') }} />;
}
