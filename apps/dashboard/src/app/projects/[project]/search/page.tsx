"use client";

/**
 * @module Search
 *
 * Everything in a project that has a word: its opportunities, its findings
 * and the parts of its code, whole where the palette shows the first of each.
 */

import Link from "next/link";
import { FilterBar } from "@/components/filter-bar";
import { Page } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { KIND_NAME, resultPath, ResultRow } from "@/components/search-result";
import { useLiveApi } from "@/hooks/useApi";
import { searchAll } from "@/lib/api";
import { useProjectHref } from "@/lib/projects-context";
import { useQueryState } from "@/lib/query-state";

/** What a search is held to, as the server calls it and under the name its results are listed by. */
const KINDS = [
  { value: "opportunities", label: KIND_NAME.opportunity },
  { value: "findings", label: KIND_NAME.finding },
  { value: "entities", label: KIND_NAME.entity },
];

export default function SearchPage() {
  const href = useProjectHref();
  const [q, setQ] = useQueryState("q");
  const [scope, setScope] = useQueryState("scope");
  const asked = q.trim();
  const results = useLiveApi(() => searchAll(asked, { scope: scope || undefined }), [asked, scope], { enabled: asked.length > 0 });

  return (
    <Page title="Search" subtitle="Opportunities, findings and every part of the code, in the latest analysis">
      <FilterBar
        search={{ name: "Search this project", value: q, onChange: setQ, wait: 300 }}
        by={{ name: "Kind", value: scope, onChange: setScope, choices: KINDS, all: "Everything" }}
      />
      {asked === "" ? (
        <EmptyState title="What are you looking for?" description="A word of an opportunity or a finding, or the name or path of a file, a function, a route or a package." />
      ) : (
        <DataView
          state={results}
          loadingLabel="Searching…"
          isEmpty={isEmptyList}
          empty={<EmptyState title={`Nothing has “${asked}”`} description="Nothing in the latest analysis matches. Try a shorter word, or everything instead of one kind." />}
        >
          {(list) => (
            <ul className="card divide-y divide-line overflow-hidden" aria-label="Search results">
              {list.map((r) => (
                <li key={`${r.type}-${r.id}`}>
                  <Link href={href(resultPath(r))} className="flex px-4 py-2.5 hover:bg-raised">
                    <ResultRow result={r} />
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
