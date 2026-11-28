"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Page, Section } from "@/components/page";
import { DataView } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import { getPolicy } from "@/lib/api";

const ACTION_STYLES: Record<string, string> = {
  block: "bg-red-500/15 text-red-200",
  warn: "bg-amber-500/15 text-amber-200",
  require_approval: "bg-blue-500/15 text-blue-200",
};

export default function PolicyPage() {
  const { id } = useParams<{ id: string }>();
  const policy = useApi(() => getPolicy(id), [id]);

  return (
    <Page
      title={policy.data?.name ?? "Policy set"}
      subtitle={policy.data?.description}
      actions={
        <Link href="/policies" className="inline-flex items-center gap-1.5 text-sm text-blue-300 hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All policy sets
        </Link>
      }
    >
      <DataView state={policy} loadingLabel="Loading policy set…">
        {(p) => (
          <Section title={`Rules (${p.rules.length})`} description={p.enabled ? "Enabled" : "Disabled"}>
            <ul className="space-y-3">
              {p.rules.map((r) => (
                <li key={r.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-text-primary">{r.name}</p>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${ACTION_STYLES[r.action] ?? "bg-slate-500/20 text-slate-200"}`}>
                      {r.action}
                    </span>
                    <span className="text-xs text-text-secondary">scope {r.scope}</span>
                  </div>
                  {r.description && <p className="mt-1 text-sm text-text-secondary">{r.description}</p>}
                  <p className="mt-2 text-xs text-text-secondary">
                    Condition: <code className="text-text-primary">{r.condition}</code>
                  </p>
                  {r.message && <p className="mt-1 text-xs text-text-secondary">Message: {r.message}</p>}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </DataView>
    </Page>
  );
}
