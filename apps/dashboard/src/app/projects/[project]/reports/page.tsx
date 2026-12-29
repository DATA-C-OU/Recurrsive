"use client";

import { plural } from '@/lib/format';
import { Download } from "lucide-react";
import { buttonClass } from "@/components/button-class";
import { Page, Section } from "@/components/page";
import { DataView, isEmptyList, NoAnalysisState } from "@/components/data-state";
import { useLiveApi } from "@/hooks/useApi";
import { getAnalysisHistory, REPORT_FORMATS, reportUrl } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { FailedRunBanner, latestRuns } from "@/components/failed-run";
import { PRODUCT } from '@/lib/product';

const FORMAT_LABELS: Record<(typeof REPORT_FORMATS)[number], string> = {
  markdown: "Markdown",
  html: "HTML",
  sarif: "SARIF (code scanning)",
  json: "JSON",
};

export default function ReportsPage() {
  const runs = useLiveApi(() => getAnalysisHistory(), []);

  return (
    <Page title="Reports" subtitle="Download the latest analysis as a report">
      <DataView
        state={runs}
        loadingLabel="Checking for analyses…"
        isEmpty={isEmptyList}
        empty={<NoAnalysisState what="a report" />}
      >
        {(list) => {
          const { lastSuccess, failedSince } = latestRuns(list);
          return (
          <>
          {failedSince[0] && <FailedRunBanner failed={failedSince[0]} lastSuccess={lastSuccess} />}
          {!lastSuccess ? (
            <NoAnalysisState what="a report" />
          ) : (
          <Section
            title="Latest successful analysis"
            description={`Analyzed ${formatDateTime(lastSuccess.completedAt)} · ${plural(lastSuccess.findingCount, 'finding')} · ${plural(lastSuccess.opportunityCount, 'open opportunity', 'open opportunities')}`}
          >
            <p className="mb-3 text-sm text-muted">
              Each format is the same report: the health index, what the analysis checked, the findings, and the open
              opportunities in rank order with what their priority is made of. Closed ones are counted, not listed. SARIF lists the open
              opportunities for code scanning. <code>{PRODUCT.command} report</code> and MCP give the same report.
            </p>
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
          </>
          );
        }}
      </DataView>
    </Page>
  );
}
