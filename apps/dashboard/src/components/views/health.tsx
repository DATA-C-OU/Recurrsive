"use client";

import Link from 'next/link';
import { plural } from '@/lib/format';
import { More } from "@/components/opens";
import { Page, Section } from "@/components/page";
import { DataView } from "@/components/data-state";
import ScoreGauge from "@/components/score-gauge";
import { CoverageNotice, DimensionScore } from "@/components/coverage-notice";
import { useLiveApi } from "@/hooks/useApi";
import { getHealthScore, getHealthScoreHistory, type HealthScorePoint } from "@/lib/api";
import { formatDate, formatDateTime, humanize } from "@/lib/format";
import { useProjectHref } from "@/lib/projects-context";


export default function HealthPage() {
  const score = useLiveApi(() => getHealthScore(), []);
  const history = useLiveApi(() => getHealthScoreHistory(), []);

  return (
    <Page title="Health" subtitle="Codebase health from the latest analysis">
      <CoverageNotice coverage={score.data?.coverage} />
      <div className="grid gap-6 @3xl/page:grid-cols-3">
        <DataView state={score} loadingLabel="Loading health score…">
          {(h) => (
            <Section title="Codebase health" description={h.analyzed_at ? `Analyzed ${formatDateTime(h.analyzed_at)}` : undefined}>
              <div className="flex flex-col items-center gap-4">
                <ScoreGauge value={h.overall_health} size={150} label="Health" />
                <p className="text-sm text-muted">
                  {plural(h.finding_count, 'finding')} · {plural(h.opportunity_count, 'open opportunity', 'open opportunities')}
                </p>
                {history.data && <Before points={history.data} />}
                {h.formula && (
                  <More summary="How is this computed?" className="w-full text-xs text-muted">
                    <p>{h.formula} Each dimension: 100 × e^(−findings / (10 × size)).</p>
                    <p>{sizeSentence(h.coverage.product_lines, h.size)}</p>
                  </More>
                )}
              </div>
            </Section>
          )}
        </DataView>

        <div className="@3xl/page:col-span-2">
          <DataView state={score} loadingLabel="Loading dimensions…">
            {(h) => (
              <Section title="Dimensions" description="Score per dimension (0–100); a score below 100 opens the findings it counts. A dimension none of whose rules ran is not measured.">
                {Object.keys(h.dimensions).length === 0 ? (
                  <p className="text-sm text-muted">The server reported no dimension scores.</p>
                ) : (
                  <ul className="space-y-3">
                    {Object.entries(h.dimensions).map(([dim, value]) => (
                      <li key={dim}>
                        <div className="mb-1 flex justify-between text-sm">
                          <span className="text-muted">{humanize(dim)}</span>
                          <DimensionScore dimension={dim} score={value} />
                        </div>
                        {/* None of its rules ran: there is no score to draw, and an empty bar would read as zero */}
                        {value !== null && (
                          <div
                            className="h-2 overflow-hidden rounded-full bg-fill-strong"
                            role="meter"
                            aria-label={humanize(dim)}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={value}
                          >
                            <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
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
    </Page>
  );
}

/** Where the index was at the analysis before, in a line: how it moved over all of them is what History shows. */
function Before({ points }: { points: readonly HealthScorePoint[] }) {
  const href = useProjectHref();
  const [before, latest] = points.slice(-2);
  if (!before || !latest) return null;
  // Scored on another scale, the number before says nothing beside this one
  const said = before.same_scale === false ? null : `${before.score === latest.score ? 'The same' : before.score} at the analysis before, on ${formatDate(before.timestamp)}.`;
  return (
    <p className="text-center text-sm text-muted">
      {said && <>{said} </>}<Link href={href('/history')} className="text-link">How it moved</Link>
    </p>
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
