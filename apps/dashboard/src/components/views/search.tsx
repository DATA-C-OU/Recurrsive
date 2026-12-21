"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { buttonClass } from "@/components/button-class";
import { Page, inputClass } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { useLiveApi } from "@/hooks/useApi";
import { searchAll, type SearchResult } from "@/lib/api";
import { humanize } from "@/lib/format";
import { useProjectHref } from "@/lib/projects-context";

const SCOPES = ["", "findings", "opportunities", "entities"] as const;

function hrefFor(r: SearchResult, href: (sub?: string) => string): string {
  const id = encodeURIComponent(r.id);
  if (r.type === "finding") return href(`/findings/${id}`);
  if (r.type === "opportunity") return href(`/opportunities/${id}`);
  return href(`/system-map/${id}`);
}

export default function SearchPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const href = useProjectHref();
  const q = params.get("q") ?? "";
  const scope = params.get("scope") ?? "";
  const [input, setInput] = useState(q);
  const results = useLiveApi(() => searchAll(q, scope || undefined), [q, scope], { enabled: q.trim().length > 0 });

  function submit(e: FormEvent) {
    e.preventDefault();
    const next = new URLSearchParams();
    next.set("tab", "search"); // the Search tab of the System map
    if (input.trim()) next.set("q", input.trim());
    if (scope) next.set("scope", scope);
    router.push(`${pathname}?${next.toString()}`);
  }

  return (
    <Page title="Search" subtitle="Findings, opportunities and knowledge-graph entities">
      <form onSubmit={submit} className="glass-card flex flex-wrap items-end gap-3 p-4" role="search">
        <label className="min-w-[240px] flex-1 text-xs text-text-secondary">
          <span className="mb-1 block">Query</span>
          <input type="search" value={input} onChange={(e) => setInput(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">In</span>
          <select
            value={scope}
            onChange={(e) => {
              const next = new URLSearchParams(params.toString());
              if (e.target.value) next.set("scope", e.target.value);
              else next.delete("scope");
              router.push(`${pathname}?${next.toString()}`);
            }}
            className={inputClass}
          >
            {SCOPES.map((s) => (
              <option key={s} value={s}>
                {s ? humanize(s) : "Everything"}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={buttonClass("primary")}>
          <Search className="h-4 w-4" aria-hidden="true" />
          Search
        </button>
      </form>

      {q.trim() === "" ? (
        <EmptyState title="Enter a search term" description="Search finds findings, opportunities and parts of the code in the latest analysis, by name." />
      ) : (
        <DataView
          state={results}
          loadingLabel="Searching…"
          isEmpty={isEmptyList}
          empty={<EmptyState title={`No results for “${q}”`} description="Nothing in the latest analysis matches. Try a shorter term, or search everything." />}
        >
          {(list) => (
            <ul className="space-y-2" aria-label="Search results">
              {list.map((r) => (
                <li key={`${r.type}-${r.id}`}>
                  <Link
                    href={hrefFor(r, href)}
                    className="block rounded-xl border border-white/10 bg-white/[0.03] p-3 hover:bg-white/[0.06]"
                  >
                    <p className="text-sm font-medium text-text-primary">{r.name}</p>
                    <p className="text-xs text-text-secondary">
                      {humanize(r.type)}
                      {r.match && r.match !== r.name ? ` · ${r.match}` : ""}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DataView>
      )}
    </Page>
  );
}
