'use client';

import { TabbedPage } from '@/components/tabs';
import EntitiesView from '@/components/views/system-map';
import PartsMapView from '@/components/views/parts-map';
import SearchView from '@/components/views/search';

/** How the project is made: its parts and what they import of each other, everything the analysis read, and a search. */
export default function ProjectSystemMapPage() {
  return (
    <TabbedPage
      title="System map"
      subtitle="How the project is made, as the latest analysis read it: its parts, and every file, function, route, package and model in them"
      label="System map views"
      tabs={[
        { key: 'map', label: 'Map', render: () => <PartsMapView /> },
        { key: 'entities', label: 'Entities', render: () => <EntitiesView /> },
        { key: 'search', label: 'Search', render: () => <SearchView /> },
      ]}
    />
  );
}
