/**
 * What a person reads for an opportunity's kind. The whole list is
 * "opportunities", so the kind stored as `opportunity` is said as what it
 * is, an improvement, beside a risk and debt. The words are the product's
 * (`OPPORTUNITY_KINDS` in `@recurrsive/core`, which the CLI, the report and
 * MCP read); a test in the core holds this table to that one.
 */
export const OPPORTUNITY_KINDS: Readonly<Record<string, { one: string; many: string }>> = {
  risk: { one: 'risk', many: 'risks' },
  debt: { one: 'debt', many: 'debt' },
  opportunity: { one: 'improvement', many: 'improvements' },
};

/** The kind as a person reads it, capitalized for a badge; a kind this build does not know is shown as stored. */
export function kindLabel(type: string): string {
  const word = OPPORTUNITY_KINDS[type]?.one ?? type.replace(/_/g, ' ');
  return word.charAt(0).toUpperCase() + word.slice(1);
}
