"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Page } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import { getPolicies } from "@/lib/api";

export default function PoliciesPage() {
  const policies = useApi(() => getPolicies(), []);

  return (
    <Page title="Policies" subtitle="Built-in rules applied to every project's open opportunities; each project's Overview shows how many pass. They report: a rule that blocks or asks for approval prevents nothing, and nobody is asked to approve. To fail a build, use analyze --fail-on.">
      <DataView state={policies} loadingLabel="Loading policy sets…" isEmpty={isEmptyList} empty={<EmptyState title="No policy sets" />}>
        {(list) => (
          <ul className="space-y-2" aria-label="Policy sets">
            {list.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/policies/${encodeURIComponent(p.id)}`}
                  className="flex items-center gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-4 hover:bg-white/[0.06]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-text-primary">
                      {p.name}{" "}
                      <span className={p.enabled ? "text-green-200" : "text-text-secondary"}>· {p.enabled ? "enabled" : "disabled"}</span>
                    </p>
                    <p className="text-sm text-text-secondary">{p.description}</p>
                    <p className="mt-0.5 text-xs text-text-secondary">{p.rule_count} rules</p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-text-secondary" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </DataView>
    </Page>
  );
}
