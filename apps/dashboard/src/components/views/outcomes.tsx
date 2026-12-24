"use client";

/**
 * What re-analysis confirmed for one project: each opportunity validated,
 * progressing, grown, regressed, no longer detected, suppressed or counted
 * differently, with its occurrences before and after.
 */

import { Page } from "@/components/page";
import { DataView, isEmptyList } from "@/components/data-state";
import { useLiveApi } from "@/hooks/useApi";
import { getOutcomes } from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/format";

const OUTCOME_LABELS: Record<string, string> = {
  validated: "Fixed and confirmed by re-analysis",
  progress: "Fewer occurrences, not yet fixed",
  grown: "More occurrences than at the analysis before",
  recounted: "Counted differently (not a change to the code)",
  regressed: "Came back after being validated",
  resolved_untracked: "No longer detected (not counted as a fix)",
  suppressed: "Every location suppressed in the repository (not counted as a fix)",
};

export default function OutcomesView() {
  const outcomes = useLiveApi(() => getOutcomes(50), []);
  return (
    <Page title="Outcomes">
      <p className="text-sm text-muted">Recorded when an analysis of this project is compared with the previous one.</p>
      <DataView
        state={outcomes}
        loadingLabel="Loading outcomes…"
        isEmpty={isEmptyList}
        empty={<p className="text-sm text-muted">No outcomes yet. They appear once the project is analyzed again.</p>}
      >
        {(list) => (
          <ul className="card divide-y divide-line px-5">
            {list.map((o, i) => (
              <li key={`${o.opportunityId}-${o.at}-${i}`} className="flex flex-wrap justify-between gap-2 py-2.5 text-sm">
                <span className="text-ink">
                  <code>{o.ruleId}</code> · {OUTCOME_LABELS[o.kind] ?? humanize(o.kind)} · {o.counts}
                </span>
                <span className="text-xs text-muted">{formatDateTime(o.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </DataView>
    </Page>
  );
}
