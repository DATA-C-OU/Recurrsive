/**
 * @module Single sign-on settings
 *
 * What the SSO page's form turns into the provider's settings.
 */

import type { Role } from '@/lib/auth-context';

const ROLES: readonly Role[] = ['admin', 'analyst', 'viewer'];

/** `group = role` lines as a mapping, or the sentence saying which line is not one. */
export function parseGroupRoles(text: string): Record<string, Role> | string {
  const mapping: Record<string, Role> = {};
  for (const [i, raw] of text.split('\n').entries()) {
    const line = raw.trim();
    if (!line) continue;
    const at = line.lastIndexOf('=');
    const group = at > 0 ? line.slice(0, at).trim() : '';
    const role = at > 0 ? line.slice(at + 1).trim().toLowerCase() : '';
    const known = ROLES.find((r) => r === role);
    if (!group || !known) return `Line ${i + 1} is not 'group = role' with a role of admin, analyst or viewer: ${line}`;
    mapping[group] = known;
  }
  return mapping;
}

