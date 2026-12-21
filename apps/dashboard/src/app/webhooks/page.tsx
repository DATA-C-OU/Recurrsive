"use client";

import { useState, type FormEvent } from "react";
import { Plus, Send, Trash2 } from "lucide-react";
import { buttonClass } from "@/components/button-class";
import { Page, Section, inputClass } from "@/components/page";
import { ConfirmButton } from "@/components/confirm-button";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import {
  createWebhook,
  deleteWebhook,
  getWebhookDeliveries,
  getWebhookEventTypes,
  getWebhooks,
  testWebhook,
  type Webhook,
  type WebhookEventType,
} from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import { formatDateTime } from "@/lib/format";

function NewWebhookForm({ events, onDone }: { events: WebhookEventType[]; onDone: () => void }) {
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createWebhook({ url: url.trim(), events: selected, secret: secret || undefined });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="New webhook">
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          <label className="text-xs text-text-secondary">
            <span className="mb-1 block">Endpoint URL</span>
            <input required type="url" value={url} onChange={(e) => setUrl(e.target.value)} className={inputClass} />
          </label>
          <label className="text-xs text-text-secondary">
            <span className="mb-1 block">Signing secret (optional)</span>
            <input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} className={inputClass} />
          </label>
        </div>
        <fieldset>
          <legend className="mb-2 text-xs text-text-secondary">Events</legend>
          <div className="grid gap-2 md:grid-cols-2">
            {events.map((ev) => (
              <label key={ev.event} className="flex items-start gap-2 text-sm text-text-primary">
                <input
                  type="checkbox"
                  checked={selected.includes(ev.event)}
                  onChange={(e) =>
                    setSelected((prev) => (e.target.checked ? [...prev, ev.event] : prev.filter((x) => x !== ev.event)))
                  }
                  className="mt-1"
                />
                <span className="font-mono">
                  {ev.event}
                  <span className="block font-sans text-xs text-text-secondary">{ev.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="text-sm text-red-200">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <button type="submit" disabled={saving || selected.length === 0} className={buttonClass("primary")}>
            {saving ? "Saving…" : "Create webhook"}
          </button>
          <button type="button" onClick={onDone} className={buttonClass("secondary")}>
            Cancel
          </button>
        </div>
      </form>
    </Section>
  );
}

function WebhookRow({ webhook: w, onChanged }: { webhook: Webhook; onChanged: () => void }) {
  const [showDeliveries, setShowDeliveries] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const deliveries = useApi(() => getWebhookDeliveries(w.id), [w.id, w.delivery_count, w.failure_count], { enabled: showDeliveries });

  async function test() {
    setBusy(true);
    setMessage(null);
    try {
      const r = await testWebhook(w.id);
      setMessage(
        r.delivered
          ? { ok: true, text: `Test delivered (HTTP ${r.delivery?.status_code ?? "?"}).` }
          : { ok: false, text: `Test not delivered: ${r.delivery?.error ?? "unknown error"}` },
      );
      onChanged();
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await deleteWebhook(w.id);
      onChanged();
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="wrap-anywhere text-sm font-semibold text-text-primary">{w.url}</p>
          <p className="text-xs text-text-secondary">
            {w.active ? "active" : "inactive"} · {w.signed ? "signed" : "unsigned"} · {w.events.join(", ")} · {w.delivery_count} deliveries, {w.failure_count} failed · created{" "}
            {formatDateTime(w.created_at)}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setShowDeliveries((s) => !s)} aria-expanded={showDeliveries} className={buttonClass("secondary", "sm")}>
            Deliveries
          </button>
          <button type="button" disabled={busy} onClick={test} className={buttonClass("secondary", "sm")}>
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            Test
          </button>
          <ConfirmButton
            label={`Delete webhook ${w.url}`}
            consequence="Its events stop being delivered and its delivery log is removed."
            confirm="Delete webhook"
            keep="Keep"
            disabled={busy}
            onConfirm={remove}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </ConfirmButton>
        </div>
      </div>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`mt-2 text-sm ${message.ok ? "text-green-200" : "text-red-200"}`}>
          {message.text}
        </p>
      )}
      {showDeliveries && (
        <div className="mt-3">
          <DataView state={deliveries} loadingLabel="Loading deliveries…" isEmpty={isEmptyList} empty={<p className="text-sm text-text-secondary">No deliveries yet.</p>}>
            {(list) => (
              <ul className="divide-y divide-white/5 text-sm">
                {list.map((d, i) => (
                  <li key={`${d.timestamp}-${i}`} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className={d.status === "success" ? "text-green-200" : "text-red-200"}>
                      {d.event} · {d.status}
                      {d.response_code ? ` (HTTP ${d.response_code})` : ""}
                      {d.error ? ` · ${d.error}` : ""}
                    </span>
                    <span className="text-xs text-text-secondary">
                      {formatDateTime(d.timestamp)}
                      {d.duration_ms !== undefined ? ` · ${d.duration_ms} ms` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </DataView>
        </div>
      )}
    </li>
  );
}

export default function WebhooksPage() {
  const [creating, setCreating] = useState(false);
  const webhooks = useApi(() => getWebhooks(), []);
  const events = useApi(() => getWebhookEventTypes(), []);

  return (
    <Page
      title="Webhooks"
      subtitle="HTTP callbacks when an analysis finishes or fails, opportunities appear or change, and a fix is confirmed or comes back. Admins only: an address often carries a token."
      actions={
        !creating ? (
          <button type="button" onClick={() => setCreating(true)} className={buttonClass("primary", "sm")}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New webhook
          </button>
        ) : undefined
      }
    >
      {creating && (
        <DataView state={events} loadingLabel="Loading event types…">
          {(list) => (
            <NewWebhookForm
              events={list}
              onDone={() => {
                setCreating(false);
                webhooks.reload();
              }}
            />
          )}
        </DataView>
      )}
      <DataView state={webhooks} loadingLabel="Loading webhooks…" isEmpty={isEmptyList} empty={<EmptyState
            title="No webhooks registered"
            description="A webhook sends the events you choose to an address you own, signed with its secret."
            action={
              !creating ? (
                <button type="button" onClick={() => setCreating(true)} className={buttonClass("primary", "sm")}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New webhook
                </button>
              ) : undefined
            }
          />}>
        {(list) => (
          <ul className="space-y-3">
            {list.map((w) => (
              <WebhookRow key={w.id} webhook={w} onChanged={webhooks.reload} />
            ))}
          </ul>
        )}
      </DataView>
    </Page>
  );
}
