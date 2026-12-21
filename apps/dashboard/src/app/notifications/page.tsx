"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { buttonClass } from "@/components/button-class";
import { Page, Section } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import {
  getNotificationChannels,
  getNotificationHistory,
  testNotificationChannel,
  type NotificationChannel,
  type NotificationChannelName,
} from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import { useAuth } from "@/lib/auth-context";
import { hasRole } from "@/lib/navigation";
import { formatDateTime } from "@/lib/format";

function ChannelRow({ channel, canTest, onSent }: { channel: NotificationChannel; canTest: boolean; onSent: () => void }) {
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function send() {
    setSending(true);
    setResult(null);
    try {
      const r = await testNotificationChannel(channel.channel as NotificationChannelName);
      // A failed delivery says why, never the test message itself
      setResult(r.status === "sent" ? { ok: true, message: "Test message delivered to Slack." } : { ok: false, message: `Not delivered: ${r.error ?? "the server did not say why"}` });
      onSent();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setSending(false);
    }
  }

  return (
    <li className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-text-primary">
            {channel.channel}{" "}
            <span className={channel.configured ? "text-green-200" : "text-amber-200"}>
              · {channel.configured ? "configured" : "not configured"}
            </span>
          </p>
          <p className="text-sm text-text-secondary">{channel.description}</p>
          <p className="mt-1 text-xs text-text-secondary">{channel.config_hint}</p>
        </div>
        {canTest && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={send}
              disabled={sending}
              className={buttonClass("secondary", "sm")}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {sending ? "Sending…" : "Send test"}
            </button>
          </div>
        )}
      </div>
      {result && (
        <p role={result.ok ? "status" : "alert"} className={`mt-2 text-sm ${result.ok ? "text-green-200" : "text-red-200"}`}>
          {result.message}
        </p>
      )}
    </li>
  );
}

export default function NotificationsPage() {
  const { user } = useAuth();
  const channels = useApi(() => getNotificationChannels(), []);
  const history = useApi(() => getNotificationHistory(), []);

  return (
    <Page title="Notifications" subtitle="Delivery channels and the server's delivery log">
      <Section title="Channels">
        <DataView state={channels} loadingLabel="Loading channels…" isEmpty={isEmptyList} empty={<EmptyState title="No channels available" description="This server offers no notification channel." />}>
          {(list) => (
            <ul className="space-y-3">
              {list.map((c) => (
                <ChannelRow key={c.channel} channel={c} canTest={hasRole(user?.role, "admin")} onSent={history.reload} />
              ))}
            </ul>
          )}
        </DataView>
      </Section>

      <Section title="Delivery log" description="The server keeps the most recent deliveries">
        <DataView state={history} loadingLabel="Loading deliveries…" isEmpty={(p) => p.data.length === 0} empty={<EmptyState title="No notifications sent yet" description="Each notification the server sends is listed here: after an analysis, and when an admin sends a test." />}>
          {(page) => (
            <ul className="divide-y divide-white/5">
              {page.data.map((n) => (
                <li key={n.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-sm">
                  <span className="text-text-primary">{n.message}</span>
                  <span className="text-xs text-text-secondary">
                    {n.channel} · {n.status} · {formatDateTime(n.sent_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DataView>
      </Section>
    </Page>
  );
}
