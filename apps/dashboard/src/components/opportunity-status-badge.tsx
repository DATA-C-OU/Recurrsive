import type { OpportunityStatus } from '@/lib/api';

interface OpportunityStatusBadgeProps {
  status: OpportunityStatus;
}

const STATUS_PRESENTATION: Record<OpportunityStatus, { label: string; className: string }> = {
  proposed: {
    label: 'Proposed',
    className: 'border-accent-purple/30 bg-accent-purple/10 text-accent-purple',
  },
  accepted: {
    label: 'Accepted',
    className: 'border-state-info/30 bg-state-info/10 text-state-info',
  },
  in_progress: {
    label: 'In progress',
    className: 'border-state-info/30 bg-state-info/10 text-state-info',
  },
  implemented: {
    label: 'Marked fixed',
    className: 'border-state-warning/30 bg-state-warning/10 text-state-warning',
  },
  validated: {
    label: 'Validated',
    className: 'border-state-success/30 bg-state-success/10 text-state-success',
  },
  rejected: {
    label: 'Rejected',
    className: 'border-border bg-card text-text-secondary',
  },
  archived: {
    label: 'Archived',
    className: 'border-border bg-card text-text-secondary',
  },
};

/**
 * An opportunity decision shown as a state, not as a severity or priority.
 * "Marked fixed" remains distinct from "Validated": only a later analysis
 * can move an implemented opportunity to the rule-level validated state.
 */
export function OpportunityStatusBadge({ status }: OpportunityStatusBadgeProps) {
  const presentation = STATUS_PRESENTATION[status];
  return (
    <span
      data-status={status}
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${presentation.className}`}
    >
      {presentation.label}
    </span>
  );
}
