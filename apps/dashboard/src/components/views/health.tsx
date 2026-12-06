"use client";

import { plural } from '@/lib/format';
import { Page, Section, Stat } from "@/components/page";
import { DataView } from "@/components/data-state";
import ScoreGauge from "@/components/score-gauge";
import HealthChart from "@/components/health-chart";
import { useApi } from "@/hooks/useApi";
import { getHealthScore, getHealthScoreHistory, getServerHealth } from "@/lib/api";
import { DASH, formatBytes, formatDateTime, humanize } from "@/lib/format";

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default function HealthPage() {
  const score = useApi(() => getHealthScore(), []);
  const history = useApi(() => getHealthScoreHistory(), []);
  const server = useApi(() => getServerHealth(), []);

  return (
    <Page title="Health" subtitle="Codebase health from the latest analysis, and the API server's status">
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
              <Section title="Dimensions" description="Score per maturity dimension (0–100)">
                {Object.keys(h.dimensions).length === 0 ? (
                  <p className="text-sm text-text-secondary">The server reported no dimension scores.</p>
                ) : (
                  <ul className="space-y-3">
                    {Object.entries(h.dimensions).map(([dim, value]) => (
                      <li key={dim}>
                        <div className="mb-1 flex justify-between text-sm">
                          <span className="text-text-secondary">{humanize(dim)}</span>
                          <span className="font-medium tabular-nums text-text-primary">{value}</span>
                        </div>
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

      <Section title="API server" description="Process status reported by GET /api/v1/health/detailed">
        <DataView state={server} loadingLabel="Checking the API server…">
          {(s) => (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <Stat label="Status" value={s.status} hint={s.initialized ? "Analysis state loaded" : "No analysis loaded"} />
              <Stat label="Version" value={s.version} />
              <Stat label="Uptime" value={formatUptime(s.uptime)} />
              <Stat
                label="Process memory (RSS)"
                value={s.process?.rss !== undefined ? formatBytes(s.process.rss) : DASH}
                hint={s.system?.node_version ? `Node ${s.system.node_version}` : undefined}
              />
            </div>
          )}
        </DataView>
      </Section>
    </Page>
  );
}
