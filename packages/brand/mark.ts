/**
 * The product's mark (mark.svg beside this, held to it by a test) as an
 * address that holds the drawing itself: it is there when the page is, with
 * no request to wait for. As a file, it came after everything around it.
 */

import { PRODUCT } from '../core/src/product';

const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="${PRODUCT.name}">
  <rect width="64" height="64" rx="15" fill="#5c42ca"/>
  <rect x="8.16" y="8.16" width="47.68" height="47.68" rx="11.18" fill="#f7f5f0" transform="rotate(22 32 32)"/>
  <rect x="14.24" y="14.24" width="35.52" height="35.52" rx="8.33" fill="#5c42ca" transform="rotate(44 32 32)"/>
  <rect x="18.77" y="18.77" width="26.46" height="26.46" rx="6.2" fill="#70d4da" transform="rotate(66 32 32)"/>
</svg>`;

export const MARK = `data:image/svg+xml,${encodeURIComponent(DRAWING)}`;
