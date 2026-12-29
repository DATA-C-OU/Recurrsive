'use client';

import { TabbedPage } from '@/components/tabs';
import AnalysesView from '@/components/views/analyses';
import TimelineView from '@/components/views/timeline';

/** The project over time: what happened in it, and every analysis on record. */
export default function ProjectHistoryPage() {
  return (
    <TabbedPage
      title="History"
      subtitle="How this project moved: what was fixed, what came back, and what each analysis found"
      label="History views"
      tabs={[
        { key: 'timeline', label: 'Timeline', render: () => <TimelineView /> },
        { key: 'analyses', label: 'Analyses', render: () => <AnalysesView /> },
      ]}
    />
  );
}
