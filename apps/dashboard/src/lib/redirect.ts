/**
 * Only allow redirects to paths on this site (`/x`), never to another origin
 * (`//evil.example`, `https://…`, `/\\evil`).
 */
export function safeRedirectPath(value: string | null | undefined, fallback = '/'): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  return value;
}
