"use client";

import { plural } from '@/lib/format';
import { Page, Section } from "@/components/page";
import { DataView } from "@/components/data-state";
import ScoreGauge from "@/components/score-gauge";
import HealthChart from "@/components/health-chart";
import { CoverageNotice, dimensionScoreText } from "@/components/coverage-notice";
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
            <Section title="Codebase health" description={h.analyzed_at ? `Analysed ${formatDateTime(h.analyzed_at)}` : undefined}>
              <div className="flex flex-col items-center gap-4">
                <ScoreGauge value={h.overall_health} size={150} label="Health" />
                <p className="text-sm text-text-secondary">
                  {plural(h.finding_count, 'finding')} · {plural(h.opportunity_count, 'open opportunity', 'open opportunities')}
                </p>
                {h.formula && (
                  <details className="w-full text-xs text-text-secondary">
                    <summary className="cursor-pointer text-text-primary">How is this computed?</summary>
                    <p className="mt-1">{h.formula} Each dimension: 100 × e^(−findings/10).</p>
                  </details>
                )}
              </div>
            </Section>
          )}
        </DataView>

        <div className="lg:col-span-2">
          <DataView state={score} loadingLabel="Loading dimensions…">
            {(h) => (
              <Section title="Dimensions" description="Score per maturity dimension (0–100). A dimension none of whose rules ran is not measured.">
                {Object.keys(h.dimensions).length === 0 ? (
                  <p className="text-sm text-text-secondary">The server reported no dimension scores.</p>
                ) : (
                  <ul className="space-y-3">
                    {Object.entries(h.dimensions).map(([dim, value]) => (
                      <li key={dim}>
                        <div className="mb-1 flex justify-between text-sm">
                          <span className="text-text-secondary">{humanize(dim)}</span>
                          <span className={value === null ? "text-text-secondary" : "font-medium tabular-nums text-text-primary"}>{dimensionScoreText(value)}</span>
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
