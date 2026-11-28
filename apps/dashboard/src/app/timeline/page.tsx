"use client";

import { Page, Section } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import HealthChart from "@/components/health-chart";
import { useApi } from "@/hooks/useApi";
import { getTimelineEvents, getTimelineTrends } from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/format";

export default function TimelinePage() {
  const events = useApi(() => getTimelineEvents(100), []);
  const trends = useApi(() => getTimelineTrends(), []);

  return (
    <Page title="Timeline" subtitle="Analysis events and how scores moved between snapshots">
      <DataView
        state={trends}
        loadingLabel="Loading trends…"
        isEmpty={isEmptyList}
        empty={<EmptyState title="No trend data yet" description="Trends are recorded from evolution snapshots taken after each analysis." />}
      >
        {(series) => (
          <div className="grid gap-6 lg:grid-cols-2">
            {series.map((s) => (
              <HealthChart
                key={s.dimension}
                title={humanize(s.dimension)}
                data={s.data_points.map((p) => ({ timestamp: p.timestamp, score: p.value }))}
              />
            ))}
          </div>
        )}
      </DataView>

      <Section title="Events">
        <DataView
          state={events}
          loadingLabel="Loading events…"
          isEmpty={isEmptyList}
          empty={<EmptyState title="No events recorded" />}
        >
          {(list) => (
            <ol className="relative space-y-4 border-l border-white/10 pl-6">
              {list.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full bg-blue-400" aria-hidden="true" />
                  <p className="text-sm font-medium text-text-primary">{e.title}</p>
                  <p className="text-sm text-text-secondary">{e.description}</p>
                  <p className="mt-0.5 text-xs text-text-secondary">
                    {humanize(e.type)} · {formatDateTime(e.timestamp)}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </DataView>
      </Section>
    </Page>
  );
}
