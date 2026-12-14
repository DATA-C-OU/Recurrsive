"use client";

/**
 * What a later analysis recorded for one project: each tracked opportunity
 * validated by its rule, progressing, regressed, or no longer detected
 * without a tracked change, with occurrences before and after.
 */

import { Page } from "@/components/page";
import { DataView, isEmptyList } from "@/components/data-state";
import { useLiveApi } from "@/hooks/useApi";
import { getOutcomes } from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/format";

const OUTCOME_LABELS: Record<string, string> = {
  validated: "Tracked change; rule no longer reports the issue",
  progress: "Rule reports fewer occurrences",
  regressed: "Rule reported the tracked issue again",
  resolved_untracked: "No longer detected without a tracked change (not validated)",
  suppressed: "Every location suppressed in the repository (not validated)",
};

export default function OutcomesView() {
  const outcomes = useLiveApi(() => getOutcomes(50), []);
  return (
    <Page title="Outcomes">
      <p className="text-sm text-text-secondary">Recorded when an analysis of this project is compared with the previous one.</p>
      <DataView
        state={outcomes}
        loadingLabel="Loading outcomes…"
        isEmpty={isEmptyList}
        empty={<p className="text-sm text-text-secondary">No outcomes yet. They appear once the project is analyzed again.</p>}
      >
        {(list) => (
          <ul className="glass-card divide-y divide-white/5 px-5">
            {list.map((o, i) => (
              <li key={`${o.opportunityId}-${o.at}-${i}`} className="flex flex-wrap justify-between gap-2 py-2.5 text-sm">
                <span className="text-text-primary">
                  <code>{o.ruleId}</code> · {OUTCOME_LABELS[o.kind] ?? humanize(o.kind)} · {o.counts}
                </span>
                <span className="text-xs text-text-secondary">{formatDateTime(o.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </DataView>
    </Page>
  );
}
