"use client";

import { Page, Section } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import HealthChart from "@/components/health-chart";
import { useLiveApi } from "@/hooks/useApi";
import { getTimelineEvents, getTimelineTrends, type TimelineEventType } from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/format";

/** What each kind of event means, in the words the rest of the dashboard uses. */
const EVENT_STYLE: Record<TimelineEventType, { label: string; dot: string }> = {
  analysis: { label: "Analysis", dot: "bg-blue-400" },
  analysis_failed: { label: "Analysis failed", dot: "bg-red-400" },
  fix_verified: { label: "Rule-level validation", dot: "bg-emerald-400" },
  progress: { label: "Rule reports fewer occurrences", dot: "bg-teal-300" },
  regression: { label: "Rule reported the issue again", dot: "bg-orange-400" },
  no_longer_detected: { label: "No longer detected without a tracked change", dot: "bg-slate-400" },
};

export default function TimelinePage() {
  const events = useLiveApi(() => getTimelineEvents(100), []);
  const trends = useLiveApi(() => getTimelineTrends(), []);

  return (
    <Page title="Timeline" subtitle="Every analysis of this project, the scores it recorded and the outcomes it recorded">
      <Section title="Scores across analyses" description="Health and each dimension, as recorded when each analysis completed.">
      <DataView
        state={trends}
        loadingLabel="Loading trends…"
        isEmpty={isEmptyList}
        empty={<EmptyState title="No scores recorded yet" description="Each completed analysis records the health score and findings per dimension." />}
      >
        {(series) => (
          <div className="grid gap-6 lg:grid-cols-2">
            {series.map((s) => (
              <HealthChart
                key={s.dimension}
                title={humanize(s.dimension)}
                data={s.data_points.map((p) => ({ timestamp: p.timestamp, score: p.value, complete: p.complete, same_scale: p.same_scale }))}
              />
            ))}
          </div>
        )}
      </DataView>
      </Section>

      <Section title="Events" description="Newest first. A tracked opportunity is validated when its rule no longer reports the issue after a tracked change. This is rule-level evidence, not proof of functional correctness.">
        <DataView
          state={events}
          loadingLabel="Loading events…"
          isEmpty={isEmptyList}
          empty={<EmptyState title="No events recorded" description="Analyses, rule-level validations, progress and regressions appear here as they happen." />}
        >
          {(list) => (
            <ol className="relative space-y-4 border-l border-white/10 pl-6">
              {list.map((e) => {
                const style = EVENT_STYLE[e.type] ?? { label: humanize(e.type), dot: "bg-blue-400" };
                return (
                  <li key={e.id} className="relative">
                    <span className={`absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full ${style.dot}`} aria-hidden="true" />
                    <p className="text-sm font-medium text-text-primary">{e.title}</p>
                    <p className="text-sm text-text-secondary">{e.description}</p>
                    <p className="mt-0.5 text-xs text-text-secondary">
                      {style.label} · {formatDateTime(e.timestamp)}
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </DataView>
      </Section>
    </Page>
  );
}
