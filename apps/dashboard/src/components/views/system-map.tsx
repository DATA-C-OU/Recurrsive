"use client";

import { Download } from "lucide-react";
import { buttonClass } from "@/components/button-class";
import { FilterBar } from "@/components/filter-bar";
import { Page, Section } from "@/components/page";
import { Pager } from "@/components/pager";
import { EntityList } from "@/components/entity-list";
import { DataView, EmptyState } from "@/components/data-state";
import { useLiveApi } from "@/hooks/useApi";
import { getGraphEntities, getGraphStats, GRAPH_EXPORT_FORMATS, graphExportUrl, searchGraphEntities } from "@/lib/api";
import { formatCount, humanize } from "@/lib/format";
import { useListOffset, useQueryState } from "@/lib/query-state";

/** Entities one page of the map lists. */
const LISTED = 100;

export default function SystemMapPage() {
  const [type, setType] = useQueryState("type");
  const [search, setSearch] = useQueryState("name");
  const { offset, setOffset, anew } = useListOffset();
  const stats = useLiveApi(() => getGraphStats(), []);
  // A search gives the closest matches; without one, a page of the entities and how many there are in all
  const entities = useLiveApi(
    async () =>
      search
        ? { list: await searchGraphEntities(search, { type: type || undefined, limit: LISTED }), total: null }
        : await getGraphEntities({ type: type || undefined, limit: LISTED, offset }).then((p) => ({ list: p.data, total: p.total })),
    [type, search, offset],
  );
  const types = Object.keys(stats.data?.entities_by_type ?? {}).sort();

  return (
    <Page title="Entities">
      <Section title="Entities" description="What the most depends on comes first: the files most imported, the packages and models most used.">
        <div className="mb-4">
          <FilterBar
            search={{ name: "Search by name, path or description", value: search, onChange: anew(setSearch), wait: 300 }}
            by={{ name: "Type", value: type, onChange: anew(setType), total: stats.data?.total_entities, choices: types.map((t) => ({ value: t, label: humanize(t), count: stats.data?.entities_by_type[t] ?? 0 })) }}
          />
        </div>
        <DataView state={entities} loadingLabel="Loading entities…" isEmpty={(r) => r.list.length === 0} empty={<EmptyState title="No entities match" description="Nothing in the knowledge graph matches this search and type. Clear the search, or choose another type." />}>
          {({ list, total }) => (
            <>
              <EntityList entities={list} label="Entities" />
              {total !== null && <Pager offset={offset} total={total} size={LISTED} loading={entities.loading} onChange={setOffset} className="mt-3" />}
              {total === null && list.length === LISTED && (
                <p className="mt-3 text-xs text-muted" role="status" data-testid="entities-note">
                  The closest {LISTED} matches. Add to the search to narrow them.
                </p>
              )}
            </>
          )}
        </DataView>
      </Section>

      {stats.data && (
        <>
          <Section title={`Relationships (${formatCount(stats.data.total_relationships)})`} description="How the entities are connected, by kind. Each entity's own page lists its own.">
            <ul className="flex flex-wrap gap-2 text-xs text-muted">
              {Object.entries(stats.data.relationships_by_type).map(([t, n]) => (
                <li key={t} className="rounded-full border border-line px-2.5 py-1">
                  {humanize(t)} <span className="tabular-nums text-ink">{formatCount(n)}</span>
                </li>
              ))}
            </ul>
          </Section>
          {/* The whole graph as one file: the one way it leaves the server, in each of its formats */}
          <Section title="Download the graph">
            <ul className="space-y-3">
              {GRAPH_EXPORT_FORMATS.map((f) => (
                <li key={f.format} className="flex flex-wrap items-center gap-3">
                  <a href={graphExportUrl(f.format)} download className={buttonClass("secondary")}>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    {f.label}
                  </a>
                  <span className="text-sm text-muted">{f.about}</span>
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </Page>
  );
}
