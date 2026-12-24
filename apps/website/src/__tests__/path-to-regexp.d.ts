/** What Next.js reads the sources of its rewrites with, which it ships without types. */
declare module 'next/dist/compiled/path-to-regexp' {
  export function pathToRegexp(source: string, keys: unknown[], options: { strict: boolean }): RegExp;
}
