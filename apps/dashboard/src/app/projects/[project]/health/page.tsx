'use client';

import { TabbedPage } from '@/components/tabs';
import HealthView from '@/components/views/health';
import AnalyticsView from '@/components/views/analytics';

/** The project's health: the index and its dimensions, then its runs and what the findings are made of. */
export default function ProjectHealthPage() {
  return (
    <TabbedPage
      title="Health"
      subtitle="The health index of the latest analysis, and how runs and findings break down"
      label="Health views"
      tabs={[
        { key: 'index', label: 'Health index', render: () => <HealthView /> },
        { key: 'runs', label: 'Runs and findings', render: () => <AnalyticsView /> },
      ]}
    />
  );
}
