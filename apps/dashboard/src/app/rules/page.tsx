"use client";

/**
 * @module Rules
 *
 * What the analysis checks, by analyzer, and how precise each rule is. An
 * admin switches an analyzer or a rule here, and each switch takes effect when
 * it is changed (for every project on this server, from the next analysis):
 * one place and one way to say what runs.
 */

import Link from "next/link";
import { useMemo, useState } from "react";
import { Page, Section, inputClass } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { SeverityBadge } from "@/components/category-badge";
import { Switch } from "@/components/switch";
import { useApi } from "@/hooks/useApi";
import { getConfig, getRules, setRuleEnabled, updateConfig, type Rule } from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import { useAuth } from "@/lib/auth-context";
import { hasRole } from "@/lib/navigation";
import { formatHours, formatPercent, humanize, plural } from "@/lib/format";

const SEVERITIES = ["critical", "high", "medium", "low", "info"];

function RuleDetails({ rule: r }: { rule: Rule }) {
  return (
    <div className="space-y-3 pt-3 text-sm">
      <p>
        <span className="font-medium text-text-primary">Detection basis: </span>
        <span className="text-text-secondary">{r.basis}</span>
      </p>
      {r.languages !== undefined && (
        <p>
          <span className="font-medium text-text-primary">Reads: </span>
          <span className="text-text-secondary">
            {r.languages ? `${r.languages.join(", ")} code. A project with none is not told this rule ran.` : "the repository itself, whatever its code is written in."}
          </span>
        </p>
      )}
      <p>
        <span className="font-medium text-text-primary">Precision: </span>
        <span className="text-text-secondary">
          {r.judged
            ? `${formatPercent(r.precision)}: its author's estimate of ${formatPercent(r.stated_precision)}, brought to what reviewers judged of its findings on audited repositories (${r.judged.true_positive} true, ${r.judged.false_positive} false, ${r.judged.debatable} debatable; a debatable one counts half as each).`
            : `${formatPercent(r.precision)}: its author's estimate. No finding of this rule has been judged by a reviewer.`}
        </span>
      </p>
      <p>
        <span className="font-medium text-text-primary">Why it matters: </span>
        <span className="text-text-secondary">{r.rationale}</span>
      </p>
      <p>
        <span className="font-medium text-text-primary">Fix: </span>
        <span className="text-text-secondary">{r.fix}</span>
      </p>
      {r.when_asked && (
        <p className="text-text-secondary">
          This rule runs only in an analysis that asks for what it reads: an admin turns that on for every project under{" "}
          <Link href="/settings" className="text-link">Settings</Link>, or a repository asks for itself in its
          configuration. An analysis that did not ask does not count it among its rules.
        </p>
      )}
      <p className="text-text-secondary">
        Effort estimate: {formatHours(r.effort.baseHours)} + {formatHours(r.effort.perOccurrenceHours)} per occurrence (rule estimate, not measured).
      </p>
      <p className="text-text-secondary">
        {r.quantifiable_with.length > 0
          ? `Impact can be quantified with: ${r.quantifiable_with.join("; ")}.`
          : "No data source is known that would quantify this rule's impact."}
      </p>
    </div>
  );
}

function RuleRow({
  rule: r,
  enabled,
  analyzerOn,
  canEdit,
  onChanged,
}: {
  rule: Rule;
  enabled: boolean;
  analyzerOn: boolean;
  canEdit: boolean;
  onChanged: (enabled: boolean) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    setSaving(true);
    setError(null);
    try {
      onChanged((await setRuleEnabled(r.id, next)).enabled);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <details className="group min-w-0 flex-1">
          <summary className="cursor-pointer list-none rounded-lg hover:bg-white/[0.04]">
            <span className="block text-sm font-medium text-text-primary group-open:underline">{r.title}</span>
            <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
              <SeverityBadge severity={r.severity} />
              <code className="wrap-anywhere">{r.id}</code>
              <span>{humanize(r.category)}</span>
              {r.languages && <span>{r.languages.join(", ")}</span>}
              <span>precision {formatPercent(r.precision)}</span>
              {r.when_asked && <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-blue-100">runs when asked for</span>}
              {!canEdit && !enabled && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-100">off</span>}
              {enabled && !analyzerOn && <span>not run while its analyzer is off</span>}
            </span>
          </summary>
          <RuleDetails rule={r} />
        </details>
        {canEdit && <Switch checked={enabled} onChange={toggle} saving={saving} label={`Run the rule ${r.title}`} />}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-200">
          {error}
        </p>
      )}
    </li>
  );
}

function AnalyzerSwitch({
  name,
  on,
  canEdit,
  onToggle,
}: {
  name: string;
  on: boolean;
  canEdit: boolean;
  onToggle: (next: boolean) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!canEdit) return on ? null : <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-100">analyzer off</span>;
  return (
    <span className="flex flex-wrap items-center gap-2">
      {error && (
        <span role="alert" className="text-xs text-red-200">
          {error}
        </span>
      )}
      <Switch
        checked={on}
        saving={saving}
        label={`Run the ${name} analyzer`}
        onChange={async (next) => {
          setSaving(true);
          setError(null);
          try {
            await onToggle(next);
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setSaving(false);
          }
        }}
      />
    </span>
  );
}

export default function RulesPage() {
  const { user } = useAuth();
  const canEdit = hasRole(user?.role, "admin");
  const rules = useApi(() => getRules(), []);
  const config = useApi(() => getConfig(), []);
  // What was switched here since the page was read: the server's answer to each change
  const [ruleOverrides, setRuleOverrides] = useState<Record<string, boolean>>({});
  const [analyzersOn, setAnalyzersOn] = useState<ReadonlySet<string> | null>(null);
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState("");
  const [state, setState] = useState("");

  const runningAnalyzers = useMemo(
    () => analyzersOn ?? new Set((config.data?.analyzers ?? []).filter((a) => a.enabled).map((a) => a.id)),
    [analyzersOn, config.data],
  );
  const enabledOf = (r: Rule) => ruleOverrides[r.id] ?? r.enabled;
  const runs = (r: Rule) => enabledOf(r) && (!config.data || runningAnalyzers.has(r.analyzer));

  async function toggleAnalyzer(id: string, next: boolean) {
    const want = new Set(runningAnalyzers);
    if (next) want.add(id);
    else want.delete(id);
    if (want.size === 0) throw new Error("At least one analyzer runs: turn another on first.");
    const saved = await updateConfig({ enabled_analyzers: [...want] });
    setAnalyzersOn(new Set(saved.enabled_analyzers ?? [...want]));
  }

  const all = rules.data ?? [];
  const shown = all.filter((r) => {
    const q = search.trim().toLowerCase();
    return (
      (!q || r.title.toLowerCase().includes(q) || r.id.includes(q) || r.category.includes(q)) &&
      (!severity || r.severity === severity) &&
      (!state || (state === "on" ? runs(r) : !runs(r)))
    );
  });
  const groups = new Map<string, { name: string; rules: Rule[] }>();
  for (const r of shown) {
    const g = groups.get(r.analyzer) ?? { name: r.analyzer_name, rules: [] };
    g.rules.push(r);
    groups.set(r.analyzer, g);
  }
  const off = all.filter((r) => !runs(r)).length;

  return (
    <Page title="Rules" subtitle="What the analysis checks in every project, and how precise each rule is. What re-analysis confirmed is in each project's History.">
      <DataView state={rules} loadingLabel="Loading rules…" isEmpty={isEmptyList} empty={<EmptyState title="No rules reported by the server" description="An analysis on this server would check nothing. The server's log says why its rules did not load." />}>
        {() => (
          <div className="space-y-6">
            <div className="glass-card space-y-3 p-4">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                <label className="block text-xs text-text-secondary">
                  <span className="mb-1 block">Search rules</span>
                  <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} className={inputClass} />
                </label>
                <label className="block text-xs text-text-secondary">
                  <span className="mb-1 block">Severity</span>
                  <select value={severity} onChange={(e) => setSeverity(e.target.value)} className={inputClass}>
                    <option value="">All</option>
                    {SEVERITIES.map((s) => (
                      <option key={s} value={s}>
                        {humanize(s)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-text-secondary">
                  <span className="mb-1 block">Runs</span>
                  <select value={state} onChange={(e) => setState(e.target.value)} className={inputClass}>
                    <option value="">All</option>
                    <option value="on">Runs</option>
                    <option value="off">Does not run</option>
                  </select>
                </label>
              </div>
              <p className="text-xs text-text-secondary" aria-live="polite">
                {shown.length} of {plural(all.length, "rule")}
                {off > 0 ? `; ${off} not run` : ""}.{" "}
                {canEdit
                  ? "A switch applies to every project on this server from the next analysis. While a rule does not run, its opportunities keep their state: not checked is not fixed."
                  : "Only an admin switches analyzers and rules."}
              </p>
            </div>
            {groups.size === 0 && <EmptyState title="No rules match these filters" description="Clear the search, or choose All in Severity and Runs." />}
            {[...groups.entries()].map(([id, g]) => (
              <Section
                key={id}
                title={`${g.name} · ${plural(g.rules.length, "rule")}`}
                actions={
                  config.data ? (
                    <AnalyzerSwitch name={g.name} on={runningAnalyzers.has(id)} canEdit={canEdit} onToggle={(next) => toggleAnalyzer(id, next)} />
                  ) : undefined
                }
              >
                <ul className="divide-y divide-white/5">
                  {g.rules.map((r) => (
                    <RuleRow
                      key={r.id}
                      rule={r}
                      enabled={enabledOf(r)}
                      analyzerOn={!config.data || runningAnalyzers.has(r.analyzer)}
                      canEdit={canEdit}
                      onChanged={(enabled) => setRuleOverrides((prev) => ({ ...prev, [r.id]: enabled }))}
                    />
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
