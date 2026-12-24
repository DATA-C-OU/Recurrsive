/** How the model's verdict on a finding is said and shown, everywhere it is. */

import type { Tone } from '@/components/callout';
import type { FindingVerdict } from '@/lib/api';

export const VERDICT: Record<FindingVerdict, { label: string; tone: Tone | 'neutral' }> = {
  confirmed: { label: 'Confirmed', tone: 'success' },
  likely_false_positive: { label: 'Likely false positive', tone: 'warning' },
  unclear: { label: 'Unclear', tone: 'neutral' },
};
