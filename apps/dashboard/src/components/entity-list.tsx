"use client";

/**
 * @module Entity list
 *
 * Entities of the knowledge graph as links to their pages: what each is, its
 * name, and where it is, whole (what tells two paths apart is often their
 * end). The same row wherever entities are listed.
 */

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PlaceText } from "@/components/code-block";
import type { GraphEntity } from "@/lib/api";
import { formatCount, humanize } from "@/lib/format";
import { useProjectHref } from "@/lib/projects-context";

export function EntityList({ entities, label }: { entities: readonly GraphEntity[]; label: string }) {
  const href = useProjectHref();
  return (
    <ul className="divide-y divide-line" aria-label={label}>
      {entities.map((e) => (
        <li key={e.id}>
          <Link href={href(`/system-map/${encodeURIComponent(e.id)}`)} className="flex items-center gap-3 py-2.5 hover:bg-fill">
            <span className="w-20 shrink-0 text-xs text-muted wrap-anywhere sm:w-24">{humanize(e.type)}</span>
            <span className="min-w-0 flex-1 text-sm text-ink">
              <span className="block wrap-anywhere">{e.name}</span>
              {e.qualified_name && e.qualified_name !== e.name && (
                <code className="block text-xs text-muted wrap-anywhere"><PlaceText name={e.qualified_name} /></code>
              )}
            </span>
            {/* In a listing ordered by it: how many entities depend on this one */}
            {e.dependents ? <span className="shrink-0 text-xs tabular-nums text-muted" data-testid="dependents">{e.dependents === 1 ? "1 depends on it" : `${formatCount(e.dependents)} depend on it`}</span> : null}
            <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
