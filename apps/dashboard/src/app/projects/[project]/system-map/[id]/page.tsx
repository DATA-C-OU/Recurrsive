"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { OnThisPage, Page, Section } from "@/components/page";
import { PlaceText } from "@/components/code-block";
import { DataView } from "@/components/data-state";
import { EntityList } from "@/components/entity-list";
import { Pager } from "@/components/pager";
import { useLiveApi } from "@/hooks/useApi";
import { useRouteParam } from '@/hooks/useRouteParam';
import { getEntity, getEntityConnections, type GraphConnections } from "@/lib/api";
import { formatCount, humanize } from "@/lib/format";
import { useProjectHref } from '@/lib/projects-context';

function formatValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

const anchorOf = (kind: GraphConnections): string => `${kind.type}-${kind.direction}`;
const titleOf = (kind: GraphConnections): string => `${kind.label} (${formatCount(kind.total)})`;

/** One entity of the graph: what the analysis recorded of it, and what it is connected to, a kind at a time. */
export default function EntityPage() {
  const href = useProjectHref();
  const id = useRouteParam('id');
  const entity = useLiveApi(() => getEntity(id), [id]);

  return (
    <Page
      title={entity.data?.entity.name ?? "Part of the code"}
      subtitle={entity.data ? humanize(entity.data.entity.type) : undefined}
      actions={
        <Link href={href("/system-map?tab=list")} className="inline-flex items-center gap-1.5 text-sm text-link">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          System map
        </Link>
      }
    >
      <DataView state={entity} loadingLabel="Loading what the analysis read of it…">
        {({ entity: e, connections }) => (
          <>
            {connections.length > 1 && <OnThisPage items={connections.map((kind) => ({ id: anchorOf(kind), label: titleOf(kind) }))} />}
            <Section title="Properties" description={e.qualified_name ? <code className="wrap-anywhere"><PlaceText name={e.qualified_name} /></code> : undefined}>
              {Object.keys(e.properties ?? {}).length === 0 ? (
                <p className="text-sm text-muted">No properties recorded.</p>
              ) : (
                <dl className="grid gap-x-6 gap-y-2 text-sm @3xl/page:grid-cols-2">
                  {Object.entries(e.properties ?? {}).map(([k, v]) => (
                    <div key={k} className="flex gap-2">
                      <dt className="shrink-0 text-muted">{k}</dt>
                      <dd className="min-w-0 wrap-anywhere text-ink">{formatValue(v)}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {e.source && <p className="mt-3 text-xs text-muted">Source: {e.source}</p>}
              {/* What the rules found where it lies: the Findings page, asked for its file */}
              {e.source_location?.file && (
                <p className="mt-3 text-sm">
                  <Link href={href(`/findings?path=${encodeURIComponent(e.source_location.file)}`)} className="text-link" data-testid="findings-there">
                    What the rules found in <span className="wrap-anywhere"><PlaceText name={e.source_location.file} /></span>
                  </Link>
                </p>
              )}
            </Section>
            {connections.length === 0 && (
              <Section title="Connections">
                <p className="text-sm text-muted">Nothing in the graph is connected to it.</p>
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
              <Pager offset={offset} total={total} size={size} loading={state.loading} onChange={setOffset} label={`${first.label}: pages`} className="mt-3" />
            )}
          </>
        )}
      </DataView>
    </Section>
  );
}
