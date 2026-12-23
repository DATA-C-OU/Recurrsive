"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { OnThisPage, Page, Section } from "@/components/page";
import { DataView } from "@/components/data-state";
import { EntityList } from "@/components/entity-list";
import { Pager } from "@/components/pager";
import { useLiveApi } from "@/hooks/useApi";
import { useRouteParam } from '@/hooks/useRouteParam';
import { getEntity, getEntityConnections, type GraphConnections } from "@/lib/api";
import { humanize } from "@/lib/format";
import { useProjectHref } from '@/lib/projects-context';

function formatValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

const anchorOf = (kind: GraphConnections): string => `${kind.type}-${kind.direction}`;
const titleOf = (kind: GraphConnections): string => `${kind.label} (${kind.total.toLocaleString("en")})`;

/** One entity of the graph: what the analysis recorded of it, and what it is connected to, a kind at a time. */
export default function EntityPage() {
  const href = useProjectHref();
  const id = useRouteParam('id');
  const entity = useLiveApi(() => getEntity(id), [id]);

  return (
    <Page
      title={entity.data?.entity.name ?? "Entity"}
      subtitle={entity.data ? humanize(entity.data.entity.type) : undefined}
      actions={
        <Link href={href("/system-map")} className="inline-flex items-center gap-1.5 text-sm text-link">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          System map
        </Link>
      }
    >
      <DataView state={entity} loadingLabel="Loading entity…">
        {({ entity: e, connections }) => (
          <>
            {connections.length > 1 && <OnThisPage items={connections.map((kind) => ({ id: anchorOf(kind), label: titleOf(kind) }))} />}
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
            {connections.length === 0 && (
              <Section title="Connections">
                <p className="text-sm text-text-secondary">Nothing in the graph is connected to it.</p>
              </Section>
            )}
            {connections.map((kind) => <Connections key={`${e.id}-${anchorOf(kind)}`} entityId={e.id} first={kind} />)}
          </>
        )}
      </DataView>
    </Page>
  );
}

/** One kind of connection: the entities at the other end, the first of them given, the rest read a page at a time. */
function Connections({ entityId, first }: { entityId: string; first: GraphConnections }) {
  const [offset, setOffset] = useState(0);
  const { direction, type, total } = first;
  const size = first.connections.length;
  const later = useLiveApi(
    async () => (await getEntityConnections(entityId, { direction, type, limit: size, offset }))[0] ?? first,
    [entityId, direction, type, size, offset],
    { enabled: offset > 0 },
  );
  // The first page came with the entity, and stays until the next one is here
  const state = offset === 0 || (later.data === undefined && !later.error) ? { ...later, data: first, error: null } : later;
  return (
    <Section id={anchorOf(first)} title={titleOf(first)}>
      <DataView state={state} loadingLabel="Loading connections…">
        {(kind) => (
          <>
            <EntityList entities={kind.connections.map((c) => c.entity)} label={first.label} />
            {total > size && (
              <Pager offset={offset} shown={kind.connections.length} total={total} size={size} onChange={setOffset} label={`${first.label}: pages`} className="mt-3" />
            )}
          </>
        )}
      </DataView>
    </Section>
  );
}
