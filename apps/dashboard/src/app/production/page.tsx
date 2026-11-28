"use client";

/**
 * Production: the selected project's runtime evidence. An admin connects the
 * endpoint where its deployment exposes Prometheus metrics; every analysis of
 * the project reads it, and so does "Read now". The page shows the latest
 * read: whether it worked, the alerts that fire, the AI spend the service
 * measured, how the analysis uses them, and every series read.
 */

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { Activity, AlertTriangle, BellRing, CheckCircle2, RefreshCw, Trash2 } from "lucide-react";
import { Page, Section, Stat, buttonClass, inputClass } from "@/components/page";
import { DataView, EmptyState } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import {
  ApiError,
  deleteProductionSource,
  errorMessage,
  getProduction,
  readProductionNow,
  setProductionSource,
  type Production,
  type ProductionSignals,
} from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { hasRole } from "@/lib/navigation";
import { formatDateTime, plural } from "@/lib/format";

const SHOWN_SERIES = 200;

function formatValue(v: number | null): string {
  if (v === null || Number.isNaN(v)) return "NaN";
  if (!Number.isFinite(v)) return v > 0 ? "+Inf" : "-Inf";
  return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { maximumFractionDigits: 6 });
}

type Result = { ok: boolean; message: string } | null;

function Feedback({ result }: { result: Result }) {
  if (!result) return null;
  return (
    <p role={result.ok ? "status" : "alert"} className={`mt-3 text-sm ${result.ok ? "text-emerald-300" : "text-red-300"}`}>
      {result.message}
    </p>
  );
}

/** The form remounts when the saved source changes, so what happened is reported to the page through `onResult`. */
function SourceForm({ current, onSaved, onResult }: { current: Production["source"]; onSaved: (p: Production) => void; onResult: (r: Result) => void }) {
  const [url, setUrl] = useState(current?.url ?? "");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    onResult(null);
    try {
      const saved = await setProductionSource({ url: url.trim(), ...(token ? { token } : {}) });
      setToken("");
      onResult(
        saved.signals?.ok
          ? { ok: true, message: `Saved. Read ${plural(saved.signals.series_count, "series", "series")} just now.` }
          : { ok: false, message: `Saved, but the read failed: ${saved.signals?.error ?? "no answer"}` },
      );
      onSaved(saved);
    } catch (err) {
      onResult({ ok: false, message: errorMessage(err) });
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} aria-label="Production metrics source" className="grid gap-2 md:grid-cols-[2fr_1fr_auto] md:items-end">
      <label className="text-xs text-text-secondary">
        <span className="mb-1 block">Metrics URL</span>
        <input
          required
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className={inputClass}
          placeholder="https://app.example.com/metrics"
          autoComplete="off"
        />
      </label>
      <label className="text-xs text-text-secondary">
        <span className="mb-1 block">Bearer token {current?.has_token ? "(empty keeps the saved one)" : "(optional)"}</span>
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} className={inputClass} autoComplete="new-password" />
      </label>
      <button type="submit" disabled={busy || url.trim().length < 8} className={buttonClass("primary")}>
        {busy ? "Reading…" : current ? "Save and read" : "Connect and read"}
      </button>
    </form>
  );
}

function SeriesTable({ signals }: { signals: ProductionSignals }) {
  const [filter, setFilter] = useState("");
  const matching = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? signals.series.filter((s) => s.key.toLowerCase().includes(f)) : signals.series;
  }, [filter, signals.series]);
  return (
    <Section
      title="Series read"
      description={`${plural(signals.series_count, "series", "series")} at ${formatDateTime(signals.read_at)}${signals.series_truncated ? `; the first ${signals.series.length.toLocaleString("en-US")} by name are kept` : ""}${signals.unparsed_lines > 0 ? `; ${plural(signals.unparsed_lines, "line")} could not be read` : ""}.`}
    >
      <label className="mb-3 block max-w-sm text-xs text-text-secondary">
        <span className="mb-1 block">Filter</span>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} className={inputClass} placeholder="e.g. jobs or alert" />
      </label>
      {matching.length === 0 ? (
        <p className="text-sm text-text-secondary">No series match.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Series read from production</caption>
            <thead className="text-xs uppercase tracking-wider text-text-secondary">
              <tr>
                <th scope="col" className="py-2 pr-4 font-medium">Series</th>
                <th scope="col" className="py-2 text-right font-medium">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {matching.slice(0, SHOWN_SERIES).map((s) => (
                <tr key={s.key}>
                  <td className="break-all py-1.5 pr-4 font-mono text-xs text-text-primary">{s.key}</td>
                  <td className="py-1.5 text-right font-mono text-xs tabular-nums text-text-primary">{formatValue(s.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {matching.length > SHOWN_SERIES && (
            <p className="mt-2 text-xs text-text-secondary">
              Showing {SHOWN_SERIES} of {matching.length.toLocaleString("en-US")}; filter to narrow.
            </p>
          )}
        </div>
      )}
    </Section>
  );
}

function LatestRead({ signals }: { signals: ProductionSignals }) {
  if (!signals.ok) {
    return (
      <Section title="Latest read" description={`${signals.source} at ${formatDateTime(signals.read_at)}`}>
        <p role="alert" className="flex items-start gap-2 text-sm text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{signals.error ?? "The read failed."} The analysis runs without production evidence until a read succeeds.</span>
        </p>
      </Section>
    );
  }
  const firing = signals.alerts.filter((a) => a.firing);
  const quiet = signals.alerts.filter((a) => !a.firing);
  return (
    <>
      <Section title="Latest read" description={`${signals.source} at ${formatDateTime(signals.read_at)}, in ${signals.duration_ms} ms`}>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Stat label="Series" value={signals.series_count.toLocaleString("en-US")} />
          <Stat label="Alerts firing" value={signals.alerts.length > 0 ? firing.length : "—"} hint={signals.alerts.length > 0 ? `of ${signals.alerts.length} alerts` : "No alert series found"} />
          <Stat
            label="AI spend, last 24 h"
            value={signals.ai_spend ? `$${signals.ai_spend.usd.toFixed(2)}` : "—"}
            hint={signals.ai_spend ? "Measured by the service" : "No AI cost series found"}
          />
          <Stat label="Read in" value={`${signals.duration_ms} ms`} hint={signals.http_status ? `HTTP ${signals.http_status}` : undefined} />
        </div>
      </Section>

      <Section title="Alerts" description="Read from ALERTS{alertname, alertstate} or from gauges named *_alert that are 1 while the alert fires.">
        {signals.alerts.length === 0 ? (
          <p className="text-sm text-text-secondary">The metrics carry no alert series.</p>
        ) : (
          <>
            {firing.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-emerald-300">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> None of the {plural(signals.alerts.length, "alert")} fires.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {firing.map((a) => (
                  <li key={a.name} className="flex flex-wrap items-center gap-2 text-sm">
                    <BellRing className="h-4 w-4 text-red-300" aria-hidden="true" />
                    <span className="font-medium text-text-primary">{a.name}</span>
                    <span className="font-mono text-xs text-text-secondary">{a.series}</span>
                  </li>
                ))}
              </ul>
            )}
            {quiet.length > 0 && (
              <details className="mt-3 text-sm text-text-secondary">
                <summary className="cursor-pointer text-text-primary">{plural(quiet.length, "alert")} not firing</summary>
                <p className="mt-1 break-words">{quiet.map((a) => a.name).join(", ")}</p>
              </details>
            )}
          </>
        )}
      </Section>

      <Section title="How the analysis uses it">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-text-secondary">
          <li>
            {signals.ai_spend
              ? <>The measured AI spend (${signals.ai_spend.usd.toFixed(2)} over 24 h, from <code className="break-all">{signals.ai_spend.series.join(" + ")}</code>) bounds the impact of any model calls without an output cap that the analysis finds: the money they are part of is between $0 and that amount per day. The share per call is not measured.</>
              : <>No series measures AI spend (a gauge named like <code>*_ai_cost_usd_24h</code>), so the impact of AI opportunities stays unquantified.</>}
          </li>
          <li>Every analysis of this project reads these metrics first and records the read with the run; a failed read never fails the analysis.</li>
          <li>Other impacts stay unquantified: aggregate metrics cannot be attributed to the code locations a finding names.</li>
        </ul>
        <p className="mt-3 text-sm">
          <Link href="/opportunities" className="text-blue-300 underline-offset-2 hover:underline">See the opportunities</Link>
        </p>
      </Section>

      <SeriesTable signals={signals} />
    </>
  );
}

export default function ProductionPage() {
  const { user } = useAuth();
  const isAdmin = hasRole(user?.role, "admin");
  const canRead = hasRole(user?.role, "analyst");
  const production = useApi(() => getProduction(), []);
  const [override, setOverride] = useState<Production | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);

  const noProject = production.error instanceof ApiError && production.error.code === "NO_PROJECT";
  const state = override ? { ...production, data: override, error: null } : production;

  async function readNow() {
    setBusy(true);
    setResult(null);
    try {
      const signals = await readProductionNow();
      setResult(signals.ok ? { ok: true, message: `Read ${plural(signals.series_count, "series", "series")}.` } : { ok: false, message: signals.error ?? "The read failed." });
      setOverride(null);
      production.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm("Remove this project's metrics source and its reads? Analyses will no longer read production.")) return;
    setResult(null);
    try {
      await deleteProductionSource();
      setOverride(null);
      production.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  if (noProject) {
    return (
      <Page title="Production" subtitle="Runtime evidence from a project's deployment">
        <EmptyState
          icon={<Activity className="h-6 w-6" aria-hidden="true" />}
          title="No project yet"
          description="Production metrics belong to a project. Add one, then connect the metrics of the deployment it runs as."
          action={<Link href="/projects" className={buttonClass("primary")}>Go to Projects</Link>}
        />
      </Page>
    );
  }

  return (
    <Page title="Production" subtitle="Runtime evidence from the project's deployment, read at every analysis">
      <DataView state={state} loadingLabel="Loading production metrics…">
        {(p) => (
          <>
            <Section
              title="Metrics source"
              description={
                <>
                  The endpoint where {p.project.name}&apos;s deployment exposes Prometheus metrics (often <code>/metrics</code>). Recurrsive reads it with a GET, the token
                  as a bearer, through the server&apos;s outbound guard. Use a token that can only read metrics.
                </>
              }
              actions={
                p.source ? (
                  <div className="flex gap-2">
                    {canRead && (
                      <button type="button" onClick={readNow} disabled={busy} className={buttonClass("secondary", "sm")}>
                        <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} aria-hidden="true" />
                        {busy ? "Reading…" : "Read now"}
                      </button>
                    )}
                    {isAdmin && (
                      <button type="button" onClick={remove} className={buttonClass("danger", "sm")} aria-label="Remove the metrics source">
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ) : undefined
              }
            >
              {p.source && (
                <p className="mb-4 text-sm text-text-primary">
                  <span className="break-all">{p.source.url}</span>{" "}
                  <span className="text-xs text-text-secondary">
                    · {p.source.has_token ? "with a token (stored encrypted, never shown)" : "no token"} · saved {formatDateTime(p.source.updated_at)} by {p.source.updated_by}
                  </span>
                </p>
              )}
              {isAdmin ? (
                <SourceForm key={p.source?.updated_at ?? "new"} current={p.source} onSaved={(saved) => setOverride(saved)} onResult={setResult} />
              ) : (
                !p.source && <p className="text-sm text-text-secondary">No metrics source. An admin can connect one here.</p>
              )}
              <Feedback result={result} />
            </Section>

            {p.signals ? (
              <LatestRead signals={p.signals} />
            ) : p.source ? (
              <p className="text-sm text-text-secondary">Not read yet.</p>
            ) : null}
          </>
        )}
      </DataView>
    </Page>
  );
}
