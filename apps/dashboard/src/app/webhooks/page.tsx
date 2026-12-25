"use client";

import { useState } from "react";
import { Pause, Pencil, Play, Plus, Send, Trash2 } from "lucide-react";
import { buttonClass } from "@/components/button-class";
import { Page, Section } from "@/components/page";
import { ConfirmButton } from "@/components/confirm-button";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { WebhookForm } from "@/components/webhook-form";
import { useApi } from "@/hooks/useApi";
import {
  deleteWebhook,
  getWebhookDeliveries,
  getWebhookEventTypes,
  getWebhookFormats,
  getWebhooks,
  testWebhook,
  updateWebhook,
  type Webhook,
  type WebhookEventType,
  type WebhookFormat,
} from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import { formatCount, formatDateTime, plural } from "@/lib/format";

/** What was sent, and whether it arrived. */
function Went({ event, status, error, events }: { event: string; status: string; error?: string | null; events: readonly WebhookEventType[] }) {
  const what = event === "test" ? "a test" : (events.find((e) => e.event === event)?.name ?? event);
  return (
    <span className={status === "success" ? "text-success" : "text-danger"}>
      <span className="inline-block first-letter:uppercase">{what}</span>: {status === "success" ? "delivered" : `not delivered, ${error ?? "the server did not say why"}`}
    </span>
  );
}

/** How the latest delivery went, and how many did not arrive. */
function LastDelivery({ webhook: { last_delivery: last, delivery_count, failure_count }, events }: { webhook: Webhook; events: readonly WebhookEventType[] }) {
  if (!last) return <p className="text-xs text-muted">Nothing sent yet.</p>;
  return (
    <p className="text-xs text-muted">
      <Went {...last} events={events} /> · {formatDateTime(last.at)} · {plural(delivery_count, "delivery", "deliveries")}, {formatCount(failure_count)} failed
    </p>
  );
}

function Deliveries({ webhook, events }: { webhook: Webhook; events: readonly WebhookEventType[] }) {
  const deliveries = useApi(() => getWebhookDeliveries(webhook.id), [webhook.id, webhook.delivery_count]);
  return (
    <DataView state={deliveries} loadingLabel="Loading deliveries…" isEmpty={isEmptyList} empty={<p className="text-sm text-muted">No deliveries yet.</p>}>
      {(list) => (
        <ul className="divide-y divide-line text-sm">
          {list.map((d, i) => (
            <li key={`${d.timestamp}-${i}`} className="flex flex-wrap justify-between gap-2 py-2">
              <Went event={d.event} status={d.status} error={d.error} events={events} />
              <span className="text-xs text-muted">
                {formatDateTime(d.timestamp)}
                {d.duration_ms !== undefined ? ` · ${formatCount(d.duration_ms)} ms` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </DataView>
  );
}

function WebhookRow({ webhook: w, events, formats, onChanged }: { webhook: Webhook; events: readonly WebhookEventType[]; formats: readonly WebhookFormat[]; onChanged: () => void }) {
  const [open, setOpen] = useState<"deliveries" | "form" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const turn = (to: "deliveries" | "form") => setOpen((now) => (now === to ? null : to));

  async function act(what: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await what();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72 space-y-1">
          <p className="wrap-anywhere text-sm font-semibold text-ink">
            {formats.find((f) => f.format === w.format)?.name ?? w.format} <span className="font-normal text-muted">{w.address}</span>
            {!w.active && <span className="text-warning"> · paused</span>}
          </p>
          <p className="text-sm text-ink">{w.sends}{w.signed ? ". Signed" : ""}.</p>
          <LastDelivery webhook={w} events={events} />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => act(() => testWebhook(w.id))} className={buttonClass("secondary", "sm")}>
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            {busy ? "Sending…" : "Send test"}
          </button>
          <button type="button" onClick={() => turn("deliveries")} aria-expanded={open === "deliveries"} className={buttonClass("secondary", "sm")}>
            Deliveries
          </button>
          <button type="button" onClick={() => turn("form")} aria-expanded={open === "form"} aria-label={`Edit webhook ${w.address}`} className={buttonClass("secondary", "sm")}>
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            Edit
          </button>
          <button type="button" disabled={busy} onClick={() => act(() => updateWebhook(w.id, { active: !w.active }))} className={buttonClass("secondary", "sm")}>
            {w.active ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
            {w.active ? "Pause" : "Resume"}
          </button>
          <ConfirmButton
            label={`Delete webhook ${w.address}`}
            consequence="Nothing is sent there any more, and its delivery log is removed."
            confirm="Delete webhook"
            keep="Keep"
            disabled={busy}
            onConfirm={() => act(() => deleteWebhook(w.id))}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </ConfirmButton>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {open === "deliveries" && <div className="border-t border-line pt-3"><Deliveries webhook={w} events={events} /></div>}
      {open === "form" && (
        <div className="border-t border-line pt-4">
          <WebhookForm
            webhook={w}
            events={events}
            formats={formats}
            onSaved={() => {
              setOpen(null);
              onChanged();
            }}
            onCancel={() => setOpen(null)}
          />
        </div>
      )}
    </li>
  );
}

export default function WebhooksPage() {
  const [adding, setAdding] = useState(false);
  const webhooks = useApi(() => getWebhooks(), []);
  // What a webhook may ask for, and how each form is recognized: the page cannot say a webhook without them
  const kinds = useApi(async () => {
    const [events, formats] = await Promise.all([getWebhookEventTypes(), getWebhookFormats()]);
    return { events, formats };
  }, []);
  const add = (
    <button type="button" onClick={() => setAdding(true)} className={buttonClass("primary", "sm")}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      New webhook
    </button>
  );
  const none = webhooks.data?.length === 0;

  return (
    <Page
      title="Webhooks"
      subtitle="Tells a channel in Slack, Microsoft Teams, Google Chat or Discord what needs somebody, or a system of your own everything that happens"
      // With none, the empty page has the button
      actions={adding || !webhooks.data?.length ? undefined : add}
    >
      <DataView state={kinds} loadingLabel="Loading webhooks…">
        {({ events, formats }) => (
          <>
            {adding && (
              <Section title="New webhook">
                <WebhookForm
                  events={events}
                  formats={formats}
                  onSaved={() => {
                    setAdding(false);
                    webhooks.reload();
                  }}
                  onCancel={() => setAdding(false)}
                />
              </Section>
            )}
            {!(adding && none) && (
              <DataView state={webhooks} loadingLabel="Loading webhooks…" isEmpty={isEmptyList} empty={<EmptyState title="No webhooks" description="Paste the address of a channel or of a system of yours: that is enough. A channel is told what somebody has something to do about, a system everything." action={add} />}>
                {(list) => (
                  <ul className="space-y-3">
                    {list.map((w) => <WebhookRow key={w.id} webhook={w} events={events} formats={formats} onChanged={webhooks.reload} />)}
                  </ul>
                )}
              </DataView>
            )}
          </>
        )}
      </DataView>
    </Page>
  );
}
