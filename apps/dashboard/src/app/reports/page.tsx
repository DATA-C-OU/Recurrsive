"use client";

import { plural } from '@/lib/format';
import { Download } from "lucide-react";
import { Page, Section, buttonClass } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import { getAnalysisHistory, REPORT_FORMATS, reportUrl } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

const FORMAT_LABELS: Record<(typeof REPORT_FORMATS)[number], string> = {
  markdown: "Markdown",
  html: "HTML",
  sarif: "SARIF (code scanning)",
  json: "JSON",
};

export default function ReportsPage() {
  const runs = useApi(() => getAnalysisHistory(), []);

  return (
    <Page title="Reports" subtitle="Download the latest analysis as a report">
      <DataView
        state={runs}
        loadingLabel="Checking for analyses…"
        isEmpty={isEmptyList}
        empty={<EmptyState title="No analysis to report on" description="Run an analysis from the Projects page first." />}
      >
        {(list) => (
          <Section
            title="Latest analysis"
            description={`Started ${formatDateTime(list[0]!.startedAt)} · ${plural(list[0]!.findingCount, 'finding')} · ${plural(list[0]!.opportunityCount, 'open opportunity', 'open opportunities')}`}
          >
            <ul className="flex flex-wrap gap-3">
              {REPORT_FORMATS.map((f) => (
                <li key={f}>
                  <a href={reportUrl(f)} download className={buttonClass("secondary")}>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    {FORMAT_LABELS[f]}
                  </a>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </DataView>
    </Page>
  );
}
