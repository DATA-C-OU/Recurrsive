/** Conditions as placeholders, their values beside them: nothing handed in is in the text. */
export function where(filter: { state?: string; name?: string }): { clause: string; params: string[] } {
  const parts: string[] = [];
  const params: string[] = [];
  if (filter.state) { params.push(filter.state); parts.push(`state = $${params.length}`); }
  if (filter.name) { params.push(filter.name); parts.push(`name = $${params.length}`); }
  return { clause: parts.length > 0 ? `where ${parts.join(' and ')}` : '', params };
}

/** The value written into the text. */
export const quoted = (filter: { state?: string }): string => `where state = '${filter.state}'`;
