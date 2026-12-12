"use client";

import { plural } from '@/lib/format';
import { Page, Section } from "@/components/page";
import { DataView } from "@/components/data-state";
import ScoreGauge from "@/components/score-gauge";
import HealthChart from "@/components/health-chart";
import { CoverageNotice, DimensionScore } from "@/components/coverage-notice";
import { useLiveApi } from "@/hooks/useApi";
import { getHealthScore, getHealthScoreHistory } from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/format";


export default function HealthPage() {
  const score = useLiveApi(() => getHealthScore(), []);
  const history = useLiveApi(() => getHealthScoreHistory(), []);

  return (
    <Page title="Health" subtitle="Codebase health from the latest analysis, and how it moved">
      <CoverageNotice coverage={score.data?.coverage} />
      <div className="grid gap-6 lg:grid-cols-3">
        <DataView state={score} loadingLabel="Loading health score…">
          {(h) => (
            <Section title="Codebase health" description={h.analyzed_at ? `Analyzed ${formatDateTime(h.analyzed_at)}` : undefined}>
              <div className="flex flex-col items-center gap-4">
                <ScoreGauge value={h.overall_health} size={150} label="Health" />
                <p className="text-sm text-text-secondary">
                  {plural(h.finding_count, 'finding')} · {plural(h.opportunity_count, 'open opportunity', 'open opportunities')}
                </p>
                {h.formula && (
                  <details className="w-full text-xs text-text-secondary">
                    <summary className="cursor-pointer text-text-primary">How is this computed?</summary>
                    <p className="mt-1">{h.formula} Each dimension: 100 × e^(−findings / (10 × size)).</p>
                    <p className="mt-1">{sizeSentence(h.coverage.product_lines, h.size)}</p>
                  </details>
                )}
              </div>
            </Section>
          )}
        </DataView>

        <div className="lg:col-span-2">
          <DataView state={score} loadingLabel="Loading dimensions…">
            {(h) => (
              <Section title="Dimensions" description="Score per dimension (0–100); a score below 100 opens the findings it counts. A dimension none of whose rules ran is not measured.">
                {Object.keys(h.dimensions).length === 0 ? (
                  <p className="text-sm text-text-secondary">The server reported no dimension scores.</p>
                ) : (
                  <ul className="space-y-3">
                    {Object.entries(h.dimensions).map(([dim, value]) => (
                      <li key={dim}>
                        <div className="mb-1 flex justify-between text-sm">
                          <span className="text-text-secondary">{humanize(dim)}</span>
                          <DimensionScore dimension={dim} score={value} />
                        </div>
                        {/* None of its rules ran: there is no score to draw, and an empty bar would read as zero */}
                        {value !== null && (
                          <div
                            className="h-2 overflow-hidden rounded-full bg-white/10"
                            role="meter"
                            aria-label={humanize(dim)}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={value}
                          >
                            <div className="h-full rounded-full bg-blue-500" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}
          </DataView>
        </div>
      </div>

      <DataView state={history} loadingLabel="Loading history…">
        {(points) => <HealthChart data={points} />}
      </DataView>

    </Page>
  );
}

/** What size this analysis was divided over, in words. */
function sizeSentence(productLines: number | null | undefined, size: number | undefined): string {
  if (productLines === null || productLines === undefined) {
    return 'This analysis did not record the size of the product code, so its size is 1.';
  }
  const factor = size ?? 1;
  return `This project: ${plural(productLines, 'line')} of product code, so its size is ${factor <= 1 ? '1' : factor.toFixed(1)}.`;
}
