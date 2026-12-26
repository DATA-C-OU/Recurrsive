"use client";

/**
 * @module Rules
 *
 * What the analysis checks, by analyzer, how precise each rule is, and what
 * it found in the projects here and came to. An
 * admin switches an analyzer or a rule here, and each switch takes effect when
 * it is changed (for every project on this server, from the next analysis):
 * one place and one way to say what runs.
 */

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import clsx from "clsx";
import { Page, Section, inputClass } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { SeverityBadge } from "@/components/category-badge";
import { Switch } from "@/components/switch";
import { useApi } from "@/hooks/useApi";
import { getConfig, getRule, getRules, setRuleEnabled, updateConfig, type Rule } from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import { useAuth } from "@/lib/auth-context";
import { hasRole } from "@/lib/navigation";
import { AlsoCalled } from '@/components/also-called';
import { Examples } from '@/components/example';
import { useOpenIfAsked } from '@/components/opens';
import { Inline } from '@/components/inline';
import { FoundHere, foundInWords } from '@/components/found-here';
import { Tag } from '@/components/callout';
import { formatHours, formatPercent, humanize, plural } from "@/lib/format";

const SEVERITIES = ["critical", "high", "medium", "low", "info"];

/** What it finds and what it advises, shown: read when the rule is opened, for it is most of what a rule says. */
function Shown({ id }: { id: string }) {
  const rule = useApi(() => getRule(id), [id]);
  if (rule.error) return <p className="text-muted">Its example could not be read: {errorMessage(rule.error)}</p>;
  if (!rule.data) return <p className="text-muted" role="status">Reading its example…</p>;
  if (rule.data.examples.length === 0) return null;
  return (
    <div className="space-y-2">
      <p><span className="font-medium text-ink">In an example: </span><span className="text-muted">what it finds (−) and what it advises (+), as the rule itself reads them.</span></p>
      <Examples examples={rule.data.examples} />
    </div>
  );
}

/** One thing a rule says of itself, under its name. */
function Says({ name, children }: { name: string; children: ReactNode }) {
  return (
    <p className="max-w-[var(--rc-reading-max)]">
      <span className="font-medium text-ink">{name}: </span>
      <span className="text-muted">{children}</span>
    </p>
  );
}

/** A rule read top to bottom: why it matters, how it is fixed, both in an example; then how it knows, and how sure it is. */
function RuleDetails({ rule: r, opened }: { rule: Rule; opened: boolean }) {
  return (
    <div className="space-y-3 pt-3 text-sm">
      <FoundHere found={r.found} />
      <Says name="Why it matters"><Inline text={r.rationale} /></Says>
      <Says name="How to fix it"><Inline text={r.fix} /></Says>
      {r.check_yourself && <Says name="Check yourself"><Inline text={r.check_yourself} /></Says>}
      {opened && <Shown id={r.id} />}
      <Says name="How it knows"><Inline text={r.basis} /></Says>
      <Says name="How sure it is">
        {r.judged
          ? `${formatPercent(r.precision)}: its author's estimate of ${formatPercent(r.stated_precision)}, brought to what reviewers judged of its findings on audited repositories (${r.judged.true_positive} true, ${r.judged.false_positive} false, ${r.judged.debatable} debatable; a debatable one counts half as each).`
          : `${formatPercent(r.precision)}: its author's estimate. No finding of this rule has been judged by a reviewer.`}
      </Says>
      {r.languages !== undefined && (
        <Says name="Reads">
          {r.languages ? `${r.languages.join(", ")} code. A project with none is not told this rule ran.` : "the repository itself, whatever its code is written in."}
        </Says>
      )}
      {r.known_as && r.known_as.length > 0 && <p><AlsoCalled names={r.known_as} /></p>}
      {r.when_asked && (
        <p className="max-w-[var(--rc-reading-max)] text-muted">
          This rule runs only in an analysis that asks for what it reads: an admin turns that on for every project under{" "}
          <Link href="/settings" className="text-link">Settings</Link>, or a repository asks for itself in its
          configuration. An analysis that did not ask does not count it among its rules.
        </p>
      )}
      <p className="text-muted">
        Effort estimate: {formatHours(r.effort.baseHours)} + {formatHours(r.effort.perOccurrenceHours)} per occurrence (rule estimate, not measured).{" "}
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
  const [opened, setOpened] = useState(false);
  const row = useOpenIfAsked(r.id);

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
      {/* The switch stands beside the rule's own line; what opens under it has the whole width, on a phone too */}
      <div className="relative">
        <details ref={row} id={r.id} onToggle={(e) => { if (e.currentTarget.open) setOpened(true); }} className="group scroll-mt-20">
          <summary className={clsx("cursor-pointer list-none rounded-lg hover:bg-fill", canEdit && "mr-28")}>
            <span className="block text-sm font-medium text-ink group-open:underline">{r.title}</span>
            <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
              <SeverityBadge severity={r.severity} />
              <code className="wrap-anywhere">{r.id}</code>
              <span>{humanize(r.category)}</span>
              {r.languages && <span>{r.languages.join(", ")}</span>}
              <span>precision {formatPercent(r.precision)}</span>
              {r.when_asked && <Tag tone="info">runs when asked for</Tag>}
              {!canEdit && !enabled && <Tag tone="warning">off</Tag>}
              {enabled && !analyzerOn && <span>not run while its analyzer is off</span>}
            </span>
            {r.found.length > 0 && <span className="mt-0.5 block text-xs text-ink">Here: {foundInWords(r.found)}</span>}
          </summary>
          <RuleDetails rule={r} opened={opened} />
        </details>
        {canEdit && <span className="absolute right-0 top-0"><Switch checked={enabled} onChange={toggle} saving={saving} label={`Run the rule ${r.title}`} /></span>}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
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
  if (!canEdit) return on ? null : <Tag tone="warning">analyzer off</Tag>;
  return (
    <span className="flex flex-wrap items-center gap-2">
      {error && (
        <span role="alert" className="text-xs text-danger">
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
  const [here, setHere] = useState("");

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
      (!q || [r.title, r.id, r.category, ...(r.known_as ?? []).map((k) => k.name)].some((name) => name.toLowerCase().includes(q))) &&
      (!severity || r.severity === severity) &&
      (!state || (state === "on" ? runs(r) : !runs(r))) &&
      (!here || (here === "nothing" ? r.found.length === 0 : r.found.some((f) => f.state === here)))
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
    <Page title="Rules" subtitle="What the analysis checks in every project, how precise each rule is, and what it found here.">
      <DataView state={rules} loadingLabel="Loading rules…" isEmpty={isEmptyList} empty={<EmptyState title="No rules reported by the server" description="An analysis on this server would check nothing. The server's log says why its rules did not load." />}>
        {() => (
          <div className="space-y-6">
            <div className="card space-y-3 p-4">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
                <label className="block text-xs text-muted">
                  <span className="mb-1 block">Search rules</span>
                  <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} className={inputClass} />
                </label>
                <label className="block text-xs text-muted">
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
                <label className="block text-xs text-muted">
                  <span className="mb-1 block">Runs</span>
                  <select value={state} onChange={(e) => setState(e.target.value)} className={inputClass}>
                    <option value="">All</option>
                    <option value="on">Runs</option>
                    <option value="off">Does not run</option>
                  </select>
                </label>
                {all.some((r) => r.found.length > 0) && (
                  <label className="block text-xs text-muted">
                    <span className="mb-1 block">In the projects here</span>
                    <select value={here} onChange={(e) => setHere(e.target.value)} className={inputClass}>
                      <option value="">All</option>
                      <option value="open">Has something open</option>
                      <option value="false_positive">Was rejected as a false positive</option>
                      <option value="nothing">Found nothing</option>
                    </select>
                  </label>
                )}
              </div>
              <p className="text-xs text-muted" aria-live="polite">
                {shown.length} of {plural(all.length, "rule")}
                {off > 0 ? `; ${off} not run` : ""}.{" "}
                {canEdit
                  ? "A switch applies to every project on this server from the next analysis. While a rule does not run, its opportunities keep their state: not checked is not fixed."
                  : "Only an admin switches analyzers and rules."}
              </p>
            </div>
            {groups.size === 0 && <EmptyState title="No rules match these filters" description="Clear the search, or choose All in the lists beside it." />}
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
                <ul className="divide-y divide-line">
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
