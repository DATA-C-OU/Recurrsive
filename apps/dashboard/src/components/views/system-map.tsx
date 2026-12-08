"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Page, Section, Stat, inputClass } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { useLiveApi } from "@/hooks/useApi";
import { getGraphEntities, getGraphStats, searchGraphEntities } from "@/lib/api";
import { humanize } from "@/lib/format";
import { useProjectHref } from '@/lib/projects-context';

export default function SystemMapPage() {
  const href = useProjectHref();
  const [type, setType] = useState("");
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const stats = useLiveApi(() => getGraphStats(), []);
  const entities = useLiveApi(
    () =>
      submitted
        ? searchGraphEntities(submitted, { type: type || undefined, limit: 100 })
        : getGraphEntities({ type: type || undefined, limit: 100 }).then((p) => p.data),
    [type, submitted],
  );
  const types = Object.keys(stats.data?.entities_by_type ?? {}).sort();

  return (
    <Page title="System map" subtitle="The knowledge graph extracted from the analysed code">
      <DataView state={stats} loadingLabel="Loading graph statistics…">
        {(s) => (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid grid-cols-2 gap-4">
              <Stat label="Entities" value={s.total_entities} />
              <Stat label="Relationships" value={s.total_relationships} />
            </div>
            <Section title="Relationships by type">
              <ul className="flex flex-wrap gap-2 text-xs text-text-secondary">
                {Object.entries(s.relationships_by_type).map(([t, n]) => (
                  <li key={t} className="rounded-full border border-white/10 px-2.5 py-1">
                    {humanize(t)} <span className="tabular-nums text-text-primary">{n}</span>
                  </li>
                ))}
              </ul>
            </Section>
          </div>
        )}
      </DataView>

      <Section title="Entities">
        <form
          className="mb-4 flex flex-wrap items-end gap-3"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setSubmitted(query.trim());
          }}
        >
          <label className="text-xs text-text-secondary">
            <span className="mb-1 block">Type</span>
            <select value={type} onChange={(e) => setType(e.target.value)} className={inputClass}>
              <option value="">All types</option>
              {types.map((t) => (
                <option key={t} value={t}>
                  {humanize(t)} ({stats.data?.entities_by_type[t]})
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-[220px] flex-1 text-xs text-text-secondary">
            <span className="mb-1 block">Name contains (press Enter)</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} className={inputClass} />
          </label>
        </form>
        <DataView state={entities} loadingLabel="Loading entities…" isEmpty={isEmptyList} empty={<EmptyState title="No entities match" />}>
          {(list) => (
            <ul className="divide-y divide-white/5" aria-label="Entities">
              {list.map((e) => (
                <li key={e.id}>
                  <Link href={href(`/system-map/${encodeURIComponent(e.id)}`)} className="flex items-center gap-3 py-2.5 hover:bg-white/[0.03]">
                    <span className="w-24 shrink-0 text-xs text-text-secondary">{humanize(e.type)}</span>
                    <span className="min-w-0 flex-1 truncate text-sm text-text-primary">
                      {e.name}
                      {e.qualified_name && e.qualified_name !== e.name && (
                        <code className="ml-2 text-xs text-text-secondary">{e.qualified_name}</code>
                      )}
                    </span>
                    <ChevronRight className="h-4 w-4 text-text-secondary" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DataView>
      </Section>
    </Page>
  );
}
