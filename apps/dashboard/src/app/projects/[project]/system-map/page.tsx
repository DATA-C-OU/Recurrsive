'use client';

import { TabbedPage } from '@/components/tabs';
import SystemMapView from '@/components/views/system-map';
import SearchView from '@/components/views/search';

/** The project's knowledge graph: browse it, or search it. */
export default function ProjectSystemMapPage() {
  return (
    <TabbedPage
      title="System map"
      subtitle="The knowledge graph of the latest analysis: files, modules, functions, endpoints, models and dependencies"
      label="System map views"
      tabs={[
        { key: 'map', label: 'Map', render: () => <SystemMapView /> },
        { key: 'search', label: 'Search', render: () => <SearchView /> },
      ]}
    />
  );
}
