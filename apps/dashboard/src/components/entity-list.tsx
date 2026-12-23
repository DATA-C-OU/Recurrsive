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
import type { GraphEntity } from "@/lib/api";
import { humanize } from "@/lib/format";
import { useProjectHref } from "@/lib/projects-context";

export function EntityList({ entities, label }: { entities: readonly GraphEntity[]; label: string }) {
  const href = useProjectHref();
  return (
    <ul className="divide-y divide-white/5" aria-label={label}>
      {entities.map((e) => (
        <li key={e.id}>
          <Link href={href(`/system-map/${encodeURIComponent(e.id)}`)} className="flex items-center gap-3 py-2.5 hover:bg-white/[0.03]">
            <span className="w-20 shrink-0 text-xs text-text-secondary wrap-anywhere sm:w-24">{humanize(e.type)}</span>
            <span className="min-w-0 flex-1 text-sm text-text-primary">
              <span className="block wrap-anywhere">{e.name}</span>
              {e.qualified_name && e.qualified_name !== e.name && (
                <code className="block text-xs text-text-secondary wrap-anywhere">{e.qualified_name}</code>
              )}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
