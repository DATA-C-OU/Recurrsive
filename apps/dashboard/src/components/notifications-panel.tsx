/**
 * @module Notifications popover
 *
 * Shows the server's recent notification deliveries
 * (`GET /api/v1/notifications/history`). The server keeps a delivery log,
 * not a per-user inbox, so there is no unread state here.
 */

'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import { useApi } from '@/hooks/useApi';
import { getNotificationHistory } from '@/lib/api';
import { DataView, EmptyState } from '@/components/data-state';
import { formatDateTime } from '@/lib/format';

export default function NotificationsPanel() {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const history = useApi(() => getNotificationHistory(10), [], { enabled: open });

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node;
      if (!panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') close();
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  return (
    <div className="relative max-sm:static">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/5 bg-white/5 hover:bg-white/10"
        aria-label="Recent notifications"
        aria-expanded={open}
        aria-controls={panelId}
      >
        <Bell className="h-4 w-4 text-text-secondary" aria-hidden="true" />
      </button>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="region"
          aria-label="Recent notifications"
          // On a phone the panel spans the header's width (anchored to the header, not to the bell: a 320 px panel
          // hung from the bell would start left of the screen); from 640 px it hangs from the bell
          className="absolute top-full z-50 mt-2 overflow-hidden rounded-2xl border border-white/10 bg-surface shadow-2xl max-sm:inset-x-4 sm:right-0 sm:w-80"
        >
          <div className="border-b border-white/10 px-4 py-3">
            <p className="text-sm font-semibold text-text-primary">Recent notifications</p>
            <p className="text-xs text-text-secondary">Deliveries recorded by the server</p>
          </div>
          <div className="max-h-80 overflow-y-auto p-3">
            <DataView
              state={history}
              loadingLabel="Loading notifications…"
              isEmpty={(page) => page.data.length === 0}
              empty={<EmptyState title="No notifications sent yet" />}
            >
              {(page) => (
                <ul className="space-y-2">
                  {page.data.map((n) => (
                    <li key={n.id} className="rounded-xl border border-white/5 bg-white/[0.03] p-3">
                      <p className="text-sm text-text-primary">{n.message}</p>
                      <p className="mt-1 text-xs text-text-secondary">
                        {n.channel} · {n.status} · {formatDateTime(n.sent_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </DataView>
          </div>
          <div className="border-t border-white/10 px-4 py-2.5">
            <Link href="/notifications" onClick={() => setOpen(false)} className="text-xs font-medium text-blue-300 hover:underline">
              Notification channels
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
