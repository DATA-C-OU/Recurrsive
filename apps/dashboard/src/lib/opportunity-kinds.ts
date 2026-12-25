import { OPPORTUNITY_KINDS } from '../../../../packages/core/src/words';

/** The kind as a person reads it, capitalized for a badge; a kind this build does not know is shown as stored. */
export function kindLabel(type: string): string {
  const word = type in OPPORTUNITY_KINDS ? OPPORTUNITY_KINDS[type as keyof typeof OPPORTUNITY_KINDS].one : type.replace(/_/g, ' ');
  return word.charAt(0).toUpperCase() + word.slice(1);
}
