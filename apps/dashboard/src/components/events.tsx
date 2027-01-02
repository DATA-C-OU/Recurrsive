"use client";

/**
 * What happened to a project, one thing after another: on its timeline, and
 * between two of its analyses. One list and one set of words for both.
 */

import Link from "next/link";
import type { ChangeSince, TimelineEvent } from "@/lib/api";
import { formatDateTime, formatSpan, humanize } from "@/lib/format";
import { useProjectHref } from "@/lib/projects-context";

/** What each kind of event means, in the words the rest of the dashboard uses, and what several of them are called; first what a person looks for. */
export const EVENT_STYLE: Record<ChangeSince['type'], { label: string; many: string; dot: string }> = {
  fix_verified: { label: "Fix verified", many: "Fixes verified", dot: "bg-success" },
  regression: { label: "Regression", many: "Came back", dot: "bg-severity-high" },
  progress: { label: "Progress", many: "Progress", dot: "bg-brand-secondary" },
  new: { label: "First reported since", many: "New", dot: "bg-severity-medium" },
  grew: { label: "More occurrences", many: "Grew", dot: "bg-severity-medium" },
  no_longer_detected: { label: "No longer detected (not counted as a fix)", many: "No longer detected", dot: "bg-disabled" },
  recounted: { label: "Counted differently (not a change to the code)", many: "Counted differently", dot: "bg-disabled" },
  analysis: { label: "Analysis", many: "Analyses", dot: "bg-info" },
  analysis_failed: { label: "Analysis failed", many: "Failed analyses", dot: "bg-danger" },
};

/** What happened; where it is about an opportunity that is still known, the way to it. */
function EventTitle({ event: e }: { event: TimelineEvent | ChangeSince }) {
  const href = useProjectHref();
  const { opportunity_id: id, rule_id: rule } = e.metadata ?? {};
  // One that is no longer known goes by its rule's id
  const known = typeof id === "string" && !(typeof rule === "string" && e.title.endsWith(rule));
  return known ? <Link href={href(`/opportunities/${encodeURIComponent(id)}`)} className="hover:underline">{e.title}</Link> : e.title;
}

export function Events({ events, label }: { events: ReadonlyArray<TimelineEvent | ChangeSince>; label?: string }) {
  return (
    <ol className="relative space-y-4 border-l border-line pl-6" aria-label={label}>
      {events.map((e) => {
        const style = EVENT_STYLE[e.type] ?? { label: humanize(e.type), dot: "bg-info" };
        return (
          <li key={e.id} className="relative">
            <span className={`absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full ${style.dot}`} aria-hidden="true" />
            <p className="text-sm font-medium text-ink"><EventTitle event={e} /></p>
            <p className="text-sm text-muted">{e.description}</p>
            <p className="mt-0.5 text-xs text-muted">
              {/* A run of analyses that found the same: from its first to its last */}
              {style.label} · {typeof e.metadata?.since === "string" ? formatSpan(e.metadata.since, e.timestamp) : formatDateTime(e.timestamp)}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
