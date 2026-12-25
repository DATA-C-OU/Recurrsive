/**
 * The product's mark (mark.svg beside this, held to it by a test) as an
 * address that holds the drawing itself: it is there when the page is, with
 * no request to wait for. As a file, it came after everything around it.
 */

const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="Recurrsive">
  <rect width="64" height="64" rx="15" fill="#111a26"/>
  <path d="M17 29a16 16 0 0 1 26-11l4 4" fill="none" stroke="#a99bff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M47 13v9H38" fill="none" stroke="#a99bff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M47 35a16 16 0 0 1-26 11l-4-4" fill="none" stroke="#70d4da" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M17 51v-9h9" fill="none" stroke="#70d4da" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="32" cy="32" r="4" fill="#f2f5f9"/>
</svg>`;

export const MARK = `data:image/svg+xml,${encodeURIComponent(DRAWING)}`;
