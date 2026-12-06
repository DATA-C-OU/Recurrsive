"use client";

import { useMemo, useState } from "react";
import { Page, Section, inputClass } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { SeverityBadge } from "@/components/category-badge";
import { useApi } from "@/hooks/useApi";
import { getOutcomes, getRules, setRuleEnabled, type Rule } from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import { useAuth } from "@/lib/auth-context";
import { hasRole } from "@/lib/navigation";
import { formatDateTime, formatHours, formatPercent, humanize } from "@/lib/format";

const OUTCOME_LABELS: Record<string, string> = {
  validated: "Fixed and confirmed by re-analysis",
  progress: "Fewer occurrences, not yet fixed",
  regressed: "Came back after being validated",
  resolved_untracked: "No longer detected without a tracked change (not counted as a fix)",
  suppressed: "Every location suppressed in the repository (not counted as a fix)",
};

function RuleRow({ rule: r, canEdit }: { rule: Rule; canEdit: boolean }) {
  const [enabled, setEnabled] = useState(r.enabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    setSaving(true);
    setError(null);
    try {
      const res = await setRuleEnabled(r.id, next);
      setEnabled(res.enabled);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="rounded-xl border border-white/10 bg-white/[0.03]">
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 p-4 hover:bg-white/[0.04]">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-text-primary">{r.title}</span>
            <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
              <SeverityBadge severity={r.severity} />
              <code>{r.id}</code>
              <span>{humanize(r.category)}</span>
              <span>precision {formatPercent(r.precision)}</span>
              {!enabled && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-100">disabled</span>}
            </span>
          </span>
        </summary>
        <div className="space-y-3 border-t border-white/10 p-4 text-sm">
          <p>
            <span className="font-medium text-text-primary">Detection basis: </span>
            <span className="text-text-secondary">{r.basis}</span>
          </p>
          <p>
            <span className="font-medium text-text-primary">Why it matters: </span>
            <span className="text-text-secondary">{r.rationale}</span>
          </p>
          <p>
            <span className="font-medium text-text-primary">Fix: </span>
            <span className="text-text-secondary">{r.fix}</span>
          </p>
          <p className="text-text-secondary">
            Effort estimate: {formatHours(r.effort.baseHours)} + {formatHours(r.effort.perOccurrenceHours)} per occurrence (rule estimate, not measured).
          </p>
          <p className="text-text-secondary">
            {r.quantifiable_with.length > 0
              ? `Impact can be quantified with: ${r.quantifiable_with.join("; ")}.`
              : "No data source is known that would quantify this rule's impact."}
          </p>
        </div>
      </details>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-3 border-t border-white/10 px-4 py-2.5">
          <label className="flex items-center gap-2 text-sm text-text-primary">
            <input type="checkbox" checked={enabled} disabled={saving} onChange={(e) => toggle(e.target.checked)} />
            Run this rule in the next analysis, for every project on this server
          </label>
          <span className="text-xs text-text-secondary">While it is off, its opportunities keep their state: not checked is not fixed.</span>
          {error && (
            <span role="alert" className="text-sm text-red-200">
              {error}
            </span>
          )}
        </div>
      )}
    </li>
  );
}

export default function RulesPage() {
  const { user } = useAuth();
  const canEdit = hasRole(user?.role, "admin");
  const rules = useApi(() => getRules(), []);
  const outcomes = useApi(() => getOutcomes(50), []);
  const [filter, setFilter] = useState("");

  const grouped = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = (rules.data ?? []).filter(
      (r) => !q || r.title.toLowerCase().includes(q) || r.id.includes(q) || r.category.includes(q),
    );
    const map = new Map<string, Rule[]>();
    for (const r of list) map.set(r.analyzer_name, [...(map.get(r.analyzer_name) ?? []), r]);
    return [...map.entries()];
  }, [rules.data, filter]);

  return (
    <Page title="Rules" subtitle="What the analysis checks, how precise each rule is, and what re-analysis confirmed">
      <Section title="Verified outcomes" description="Recorded when a new analysis is compared with the previous one">
        <DataView
          state={outcomes}
          loadingLabel="Loading outcomes…"
          isEmpty={isEmptyList}
          empty={<p className="text-sm text-text-secondary">No outcomes yet. They appear after a project is analysed again.</p>}
        >
          {(list) => (
            <ul className="divide-y divide-white/5">
              {list.map((o, i) => (
                <li key={`${o.opportunityId}-${o.at}-${i}`} className="flex flex-wrap justify-between gap-2 py-2.5 text-sm">
                  <span className="text-text-primary">
                    <code>{o.ruleId}</code> · {OUTCOME_LABELS[o.kind] ?? humanize(o.kind)} · occurrences {o.before} → {o.after}
                  </span>
                  <span className="text-xs text-text-secondary">{formatDateTime(o.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </DataView>
      </Section>

      <DataView state={rules} loadingLabel="Loading rules…" isEmpty={isEmptyList} empty={<EmptyState title="No rules reported by the server" />}>
        {() => (
          <div className="space-y-6">
            <label className="block max-w-sm text-xs text-text-secondary">
              <span className="mb-1 block">Filter rules</span>
              <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} className={inputClass} />
            </label>
            {grouped.length === 0 && <p className="text-sm text-text-secondary">No rules match.</p>}
            {grouped.map(([analyzer, list]) => (
              <Section key={analyzer} title={`${analyzer} (${list.length})`}>
                <ul className="space-y-2">
                  {list.map((r) => (
                    <RuleRow key={r.id} rule={r} canEdit={canEdit} />
                  ))}
                </ul>
              </Section>
            ))}
          </div>
        )}
      </DataView>
    </Page>
  );
}
