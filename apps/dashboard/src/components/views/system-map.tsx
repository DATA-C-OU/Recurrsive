"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { buttonClass } from "@/components/button-class";
import { Page, Section, Stat, inputClass } from "@/components/page";
import { Pager } from "@/components/pager";
import { EntityList } from "@/components/entity-list";
import { DataView, EmptyState } from "@/components/data-state";
import { useLiveApi } from "@/hooks/useApi";
import { getGraphEntities, getGraphStats, GRAPH_EXPORT_FORMATS, graphExportUrl, searchGraphEntities } from "@/lib/api";
import { formatCount, humanize } from "@/lib/format";

/** Entities one page of the map lists. */
const LISTED = 100;

export default function SystemMapPage() {
  const [type, setType] = useState("");
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [offset, setOffset] = useState(0);
  const stats = useLiveApi(() => getGraphStats(), []);
  // A search gives the closest matches; without one, a page of the entities and how many there are in all
  const entities = useLiveApi(
    async () =>
      submitted
        ? { list: await searchGraphEntities(submitted, { type: type || undefined, limit: LISTED }), total: null }
        : await getGraphEntities({ type: type || undefined, limit: LISTED, offset }).then((p) => ({ list: p.data, total: p.total })),
    [type, submitted, offset],
  );
  const types = Object.keys(stats.data?.entities_by_type ?? {}).sort();

  return (
    <Page title="System map" subtitle="The knowledge graph extracted from the analyzed code">
      <DataView state={stats} loadingLabel="Loading graph statistics…">
        {(s) => (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="grid grid-cols-2 gap-4">
                <Stat label="Entities" value={s.total_entities} />
                <Stat label="Relationships" value={s.total_relationships} />
              </div>
              <Section title="Relationships by type">
                <ul className="flex flex-wrap gap-2 text-xs text-muted">
                  {Object.entries(s.relationships_by_type).map(([t, n]) => (
                    <li key={t} className="rounded-full border border-line px-2.5 py-1">
                      {humanize(t)} <span className="tabular-nums text-ink">{formatCount(n)}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            </div>
          </>
        )}
      </DataView>

      <Section title="Entities" description="What the most depends on comes first: the files most imported, the packages and models most used.">
        <form
          className="mb-4 flex flex-wrap items-end gap-3"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setSubmitted(query.trim());
            setOffset(0);
          }}
        >
          <label className="text-xs text-muted">
            <span className="mb-1 block">Type</span>
            <select
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                setOffset(0);
              }}
              className={inputClass}
            >
              <option value="">All types</option>
              {types.map((t) => (
                <option key={t} value={t}>
                  {humanize(t)} ({formatCount(stats.data?.entities_by_type[t])})
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-[220px] flex-1 text-xs text-muted">
            <span className="mb-1 block">Name, path or description contains (press Enter)</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} className={inputClass} />
          </label>
        </form>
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
