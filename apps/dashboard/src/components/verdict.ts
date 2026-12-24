/** How the model's verdict on a finding is said and shown, everywhere it is. */

import type { FindingVerdict } from '@/lib/api';

export const VERDICT: Record<FindingVerdict, { label: string; className: string }> = {
  confirmed: { label: 'Confirmed', className: 'border-state-success/30 bg-state-success/10 text-state-success' },
  likely_false_positive: { label: 'Likely false positive', className: 'border-state-warning/30 bg-state-warning/10 text-state-warning' },
  unclear: { label: 'Unclear', className: 'border-border bg-card text-text-secondary' },
};
