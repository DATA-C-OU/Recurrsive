"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Page, Section } from "@/components/page";
import { DataView } from "@/components/data-state";
import { useLiveApi } from "@/hooks/useApi";
import { useRouteParam } from '@/hooks/useRouteParam';
import { getEntityNeighbors, getEntityWithRelationships } from "@/lib/api";
import { humanize } from "@/lib/format";
import { useProjectHref } from '@/lib/projects-context';

function formatValue(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export default function EntityPage() {
  const href = useProjectHref();
  const id = useRouteParam('id');
  const entity = useLiveApi(() => getEntityWithRelationships(id), [id]);
  const neighbors = useLiveApi(() => getEntityNeighbors(id), [id]);
  const names = new Map((neighbors.data?.entities ?? []).map((e) => [e.id, e]));

  return (
    <Page
      title={entity.data?.entity.name ?? "Entity"}
      subtitle={entity.data ? humanize(entity.data.entity.type) : undefined}
      actions={
        <Link href={href("/system-map")} className="inline-flex items-center gap-1.5 text-sm text-accent-purple hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          System map
        </Link>
      }
    >
      <DataView state={entity} loadingLabel="Loading entity…">
        {({ entity: e, relationships }) => (
          <>
            <Section title="Properties" description={e.qualified_name ? <code>{e.qualified_name}</code> : undefined}>
              {Object.keys(e.properties ?? {}).length === 0 ? (
                <p className="text-sm text-text-secondary">No properties recorded.</p>
              ) : (
                <dl className="grid gap-x-6 gap-y-2 text-sm md:grid-cols-2">
                  {Object.entries(e.properties ?? {}).map(([k, v]) => (
                    <div key={k} className="flex gap-2">
                      <dt className="shrink-0 text-text-secondary">{k}</dt>
                      <dd className="min-w-0 wrap-anywhere text-text-primary">{formatValue(v)}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {e.source && <p className="mt-3 text-xs text-text-secondary">Source: {e.source}</p>}
            </Section>

            <Section title={`Relationships (${relationships.length})`}>
              {relationships.length === 0 ? (
                <p className="text-sm text-text-secondary">No relationships.</p>
              ) : (
                <ul className="divide-y divide-white/5">
                  {relationships.map((r) => {
                    const outgoing = r.source_id === e.id;
                    const otherId = outgoing ? r.target_id : r.source_id;
                    const other = names.get(otherId);
                    return (
                      <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
                        <span className="w-28 shrink-0 text-xs text-text-secondary">
                          {outgoing ? humanize(r.type) : `${humanize(r.type)} (incoming)`}
                        </span>
                        <ArrowRight className={`h-3.5 w-3.5 shrink-0 text-text-secondary ${outgoing ? "" : "rotate-180"}`} aria-hidden="true" />
                        <Link href={href(`/system-map/${encodeURIComponent(otherId)}`)} className="min-w-0 truncate text-accent-purple hover:underline">
                          {other ? `${other.name} (${humanize(other.type)})` : otherId}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>
          </>
        )}
      </DataView>
    </Page>
  );
}
