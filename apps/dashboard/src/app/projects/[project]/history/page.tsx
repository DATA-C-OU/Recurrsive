'use client';

import { TabbedPage } from '@/components/tabs';
import TimelineView from '@/components/views/timeline';
import ComparisonsView from '@/components/views/comparisons';
import SnapshotsView from '@/components/views/snapshots';
import OutcomesView from '@/components/views/outcomes';

/** Everything the project's analyses recorded over time. */
export default function ProjectHistoryPage() {
  return (
    <TabbedPage
      title="History"
      subtitle="What each analysis of this project recorded, and how runs compare"
      label="History views"
      tabs={[
        { key: 'timeline', label: 'Timeline', render: () => <TimelineView /> },
        { key: 'outcomes', label: 'Outcomes', render: () => <OutcomesView /> },
        { key: 'compare', label: 'Compare runs', render: () => <ComparisonsView /> },
        { key: 'snapshots', label: 'Snapshots', render: () => <SnapshotsView /> },
      ]}
    />
  );
}
