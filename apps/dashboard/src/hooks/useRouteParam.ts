/**
 * @module useRouteParam
 *
 * A dynamic route segment, decoded. Next.js `useParams()` returns segments
 * still percent-encoded (`builtin%3Asecurity-baseline`); the API client
 * encodes path segments itself, so passing the raw value would encode it
 * twice (`%253A`) and the server would not find the record.
 */

'use client';

import { useParams } from 'next/navigation';

export function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value; // malformed escape: use as given
  }
}

export function useRouteParam(name: string): string {
  const params = useParams<Record<string, string | string[]>>();
  const raw = params[name];
  return decodeSegment(Array.isArray(raw) ? raw.join('/') : (raw ?? ''));
}
