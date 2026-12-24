import { Tag, type Tone } from '@/components/callout';
import type { OpportunityStatus } from '@/lib/api';

interface OpportunityStatusBadgeProps {
  status: OpportunityStatus;
}

const STATUS_PRESENTATION: Record<OpportunityStatus, { label: string; tone: Tone | 'neutral' }> = {
  proposed: {
    label: 'Proposed',
    tone: 'neutral',
  },
  accepted: {
    label: 'Accepted',
    tone: 'info',
  },
  in_progress: {
    label: 'In progress',
    tone: 'info',
  },
  implemented: {
    label: 'Marked fixed',
    tone: 'warning',
  },
  validated: {
    label: 'Fix verified',
    tone: 'success',
  },
  rejected: {
    label: 'Rejected',
    tone: 'neutral',
  },
  archived: {
    label: 'Archived',
    tone: 'neutral',
  },
};

/**
 * An opportunity decision shown as a state, not as a severity or priority.
 * "Marked fixed" remains distinct from "Fix verified": only a later analysis
 * can move an implemented opportunity to validated.
 */
export function OpportunityStatusBadge({ status }: OpportunityStatusBadgeProps) {
  const presentation = STATUS_PRESENTATION[status];
  return (
    <Tag tone={presentation.tone} data-status={status}>
      {presentation.label}
    </Tag>
  );
}
