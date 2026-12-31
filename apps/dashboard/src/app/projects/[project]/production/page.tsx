"use client";

/**
 * Production: the selected project's runtime evidence. An admin connects the
 * endpoint where its deployment exposes Prometheus metrics; every analysis of
 * the project reads it, and so does "Read now". The page shows the latest
 * read: whether it worked, the alerts that fire, the AI spend the service
 * measured, how the analysis uses them, and every series read.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, BellRing, CheckCircle2, RefreshCw, Trash2 } from "lucide-react";
import { More } from "@/components/opens";
import { buttonClass } from "@/components/button-class";
import { Page, Section, Stat, inputClass } from "@/components/page";
import { ConfirmButton } from "@/components/confirm-button";
import { DataView } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import {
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
import { formatCount, formatDateTime, plural } from "@/lib/format";
import { useProjectHref } from '@/lib/projects-context';
import { sent, type Held } from '@/lib/sent';

const SHOWN_SERIES = 200;

function formatValue(v: number | null): string {
  if (v === null || Number.isNaN(v)) return "NaN";
  if (!Number.isFinite(v)) return v > 0 ? "+Inf" : "-Inf";
  return formatCount(v, 6);
}

type Result = { ok: boolean; message: string } | null;

function Feedback({ result }: { result: Result }) {
  if (!result) return null;
  return (
    <p role={result.ok ? "status" : "alert"} className={`mt-3 text-sm ${result.ok ? "text-success" : "text-danger"}`}>
      {result.message}
    </p>
  );
}

/** The form remounts when the saved source changes, so what happened is reported to the page through `onResult`. */
function SourceForm({ current, onSaved, onResult }: { current: Production["source"]; onSaved: (p: Production) => void; onResult: (r: Result) => void }) {
  const [url, setUrl] = useState(current?.url ?? "");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(held: Held) {
    const [address, secret] = [held("url", setUrl).trim(), held("token", setToken)];
    setBusy(true);
    onResult(null);
    try {
      const saved = await setProductionSource({ url: address, ...(secret ? { token: secret } : {}) });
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
    <form onSubmit={(e) => sent(e, save)} aria-label="Production metrics source" className="grid gap-2 @3xl/page:grid-cols-[2fr_1fr_auto] @3xl/page:items-end">
      <label className="text-xs text-muted">
        <span className="mb-1 block">Metrics URL</span>
        <input
          name="url"
          required
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className={inputClass}
          placeholder="https://app.example.com/metrics"
          autoComplete="off"
        />
      </label>
      <label className="text-xs text-muted">
        <span className="mb-1 block">Token {current?.has_token ? "(empty keeps the saved one)" : "(if it asks for one; it need only read metrics)"}</span>
        <input name="token" type="password" value={token} onChange={(e) => setToken(e.target.value)} className={inputClass} autoComplete="new-password" />
      </label>
      <button type="submit" disabled={busy} className={buttonClass("primary")}>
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
      description={`${plural(signals.series_count, "series", "series")} at ${formatDateTime(signals.read_at)}${signals.series_truncated ? `; the first ${formatCount(signals.series.length)} by name are kept` : ""}${signals.unparsed_lines > 0 ? `; ${plural(signals.unparsed_lines, "line")} could not be read` : ""}.`}
    >
      <label className="mb-3 block max-w-sm text-xs text-muted">
        <span className="mb-1 block">Filter</span>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} className={inputClass} placeholder="e.g. jobs or alert" />
      </label>
      {matching.length === 0 ? (
        <p className="text-sm text-muted">No series match.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Series read from production</caption>
            <thead className="text-xs uppercase tracking-wider text-muted">
              <tr>
                <th scope="col" className="py-2 pr-4 font-medium">Series</th>
                <th scope="col" className="py-2 text-right font-medium">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {matching.slice(0, SHOWN_SERIES).map((s) => (
                <tr key={s.key}>
                  <td className="wrap-anywhere py-1.5 pr-4 font-mono text-xs text-ink">{s.key}</td>
                  <td className="py-1.5 text-right font-mono text-xs tabular-nums text-ink">{formatValue(s.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {matching.length > SHOWN_SERIES && (
            <p className="mt-2 text-xs text-muted">
              Showing {SHOWN_SERIES} of {formatCount(matching.length)}; filter to narrow.
            </p>
          )}
        </div>
      )}
    </Section>
  );
}

function LatestRead({ signals }: { signals: ProductionSignals }) {
  const href = useProjectHref();
  if (!signals.ok) {
    return (
      <Section title="Latest read" description={`${signals.source} at ${formatDateTime(signals.read_at)}`}>
        <p role="alert" className="flex items-start gap-2 text-sm text-danger">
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
        <div className="grid grid-cols-2 gap-4 @3xl/page:grid-cols-4">
          <Stat label="Series" value={signals.series_count} />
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
          <p className="text-sm text-muted">The metrics carry no alert series.</p>
        ) : (
          <>
            {firing.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-success">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> None of the {plural(signals.alerts.length, "alert")} fires.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {firing.map((a) => (
                  <li key={a.name} className="flex flex-wrap items-center gap-2 text-sm">
                    <BellRing className="h-4 w-4 text-danger" aria-hidden="true" />
                    <span className="font-medium text-ink">{a.name}</span>
                    <span className="font-mono text-xs text-muted">{a.series}</span>
                  </li>
                ))}
              </ul>
            )}
            {quiet.length > 0 && (
              <More summary={`${plural(quiet.length, "alert")} not firing`} className="mt-3 text-sm text-muted">
                <p className="break-words">{quiet.map((a) => a.name).join(", ")}</p>
              </More>
            )}
          </>
        )}
      </Section>

      <Section title="How the analysis uses it">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted">
          <li>
            {signals.ai_spend
              ? <>The measured AI spend (${signals.ai_spend.usd.toFixed(2)} over 24 h, from <code className="wrap-anywhere">{signals.ai_spend.series.join(" + ")}</code>) bounds the impact of any model calls without an output cap that the analysis finds: the money they are part of is between $0 and that amount per day. The share per call is not measured.</>
              : <>No series measures AI spend (a gauge named like <code>*_ai_cost_usd_24h</code>), so the impact of AI opportunities stays unquantified.</>}
          </li>
          <li>Every analysis of this project reads these metrics first and records the read with the run; a failed read never fails the analysis.</li>
          <li>Other impacts stay unquantified: aggregate metrics cannot be attributed to the code locations a finding names.</li>
        </ul>
        <p className="mt-3 text-sm">
          <Link href={href("/opportunities")} className="text-link">See the opportunities</Link>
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
    setResult(null);
    try {
      await deleteProductionSource();
      setOverride(null);
      production.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }


  return (
    <Page title="Production" subtitle="Runtime evidence from the project's deployment, read at every analysis">
      <DataView state={state} loadingLabel="Loading production metrics…">
        {(p) => (
          <>
            <Section
              title={p.source ? "Metrics source" : "Connect what the running project measures of itself"}
              description={
                p.source
                  ? <>Where {p.project.name} serves its metrics. Each analysis reads them once, with the token if there is one, and changes nothing there.</>
                  : <>If {p.project.name} serves metrics in Prometheus&apos;s format (often at <code>/metrics</code>), each analysis reads them once and changes nothing there.</>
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
                      <ConfirmButton
                        label="Remove the metrics source"
                        consequence="Its reads are removed and analyses no longer read production."
                        confirm="Remove source"
                        keep="Keep"
                        onConfirm={remove}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </ConfirmButton>
                    )}
                  </div>
                ) : undefined
              }
            >
              {!p.source && (
                <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-ink">
                  <li>The alerts that fire now stand here, beside what the code says.</li>
                  <li>What its AI calls cost in the last 24 hours, where it measures that, becomes a number on the opportunities about those calls. Without it they say that their cost is not known.</li>
                </ul>
              )}
              {p.source && (
                <p className="mb-4 text-sm text-ink">
                  <span className="wrap-anywhere">{p.source.url}</span>{" "}
                  <span className="text-xs text-muted">
                    · {p.source.has_token ? "with a token (stored encrypted, never shown)" : "no token"} · saved {formatDateTime(p.source.updated_at)} by {p.source.updated_by}
                  </span>
                </p>
              )}
              {isAdmin ? (
                <SourceForm key={p.source?.updated_at ?? "new"} current={p.source} onSaved={(saved) => setOverride(saved)} onResult={setResult} />
              ) : (
                !p.source && <p className="text-sm text-muted">No metrics source. An admin can connect one here.</p>
              )}
              <Feedback result={result} />
            </Section>

            {p.signals ? (
              <LatestRead signals={p.signals} />
            ) : p.source ? (
              <p className="text-sm text-muted">Not read yet.</p>
            ) : null}
          </>
        )}
      </DataView>
    </Page>
  );
}
