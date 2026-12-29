/**
 * @module Tab title
 *
 * What the browser's tab, its history and a screen reader call a page: the
 * page, its project, the product. It is an element the page renders, which
 * React keeps in the document's head, and the only title there is (the
 * layout declares none): one written into `document.title` by hand is
 * written over whenever the framework draws the head again, after a redirect
 * and on every change of the address's query.
 */

import { PRODUCT } from '@/lib/product';

export function documentTitle(title: string, project?: string): string {
  return [title, project, PRODUCT.name].filter(Boolean).join(' · ');
}

export function TabTitle({ title, project }: { title: string; project?: string | undefined }) {
  return <title>{documentTitle(title, project)}</title>;
}
