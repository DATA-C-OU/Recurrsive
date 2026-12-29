'use client';

import { TabbedPage } from '@/components/tabs';
import PartsListView from '@/components/views/parts-list';
import PartsMapView from '@/components/views/parts-map';

/** How the project is made: its parts and what they import of each other, and a list of everything the analysis read. */
export default function ProjectSystemMapPage() {
  return (
    <TabbedPage
      title="System map"
      subtitle="How the project is made, as the latest analysis read it: its parts, and every file, function, route, package and model in them"
      label="System map views"
      tabs={[
        { key: 'map', label: 'Map', render: () => <PartsMapView /> },
        { key: 'list', label: 'List', render: () => <PartsListView /> },
      ]}
    />
  );
}
