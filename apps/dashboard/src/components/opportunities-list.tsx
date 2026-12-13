import Link from "next/link";
import { ArrowRight } from "lucide-react";
import CategoryBadge, { SeverityBadge } from "@/components/category-badge";
import { OpportunityStatusBadge } from "@/components/opportunity-status-badge";
import { impactLabel } from "@/components/opportunity-detail";
import type { Opportunity } from "@/lib/api";
import { formatHours, formatPercent } from "@/lib/format";
import { useProjectHref } from '@/lib/projects-context';

interface OpportunitiesListProps {
  /** Opportunities in the server's ranked order. */
  opportunities: Opportunity[];
  limit?: number;
  title?: string;
  /** Those the project's gate fails on: said on each, since they are what stands between it and passing. */
  blocking?: ReadonlySet<string>;
  /** Whether the project has been analyzed with nothing open (rather than not analyzed at all). */
  analyzed?: boolean;
}

export default function OpportunitiesList({ opportunities, limit = 5, title = "Top opportunities", blocking, analyzed = true }: OpportunitiesListProps) {
  const href = useProjectHref();
  const top = opportunities.slice(0, limit);

  return (
    <section className="glass-card p-5" aria-labelledby="top-opportunities-title">
      <div className="mb-4 flex items-center justify-between">
        <h3 id="top-opportunities-title" className="text-sm font-semibold text-text-primary">
          {title}
        </h3>
        <Link href={href("/opportunities")} className="flex items-center gap-1 text-xs font-medium text-accent-purple hover:underline">
          All opportunities
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      </div>

      {top.length === 0 ? (
        <div className="py-8 text-center">
          {analyzed ? (
            <p className="text-sm text-text-secondary">Nothing open: every opportunity of the latest analysis is decided or fixed.</p>
          ) : (
            <p className="text-sm text-text-secondary">Not analyzed yet: the first analysis lists what to do here.</p>
          )}
        </div>
      ) : (
        <ul className="space-y-3" aria-label="Top opportunities">
          {top.map((opp) => (
            <li key={opp.id}>
              <Link
                href={href(`/opportunities/${encodeURIComponent(opp.id)}`)}
                className="block rounded-xl border border-border bg-card p-4 hover:bg-card-hover"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="line-clamp-2 text-sm font-medium leading-snug text-text-primary">{opp.title}</p>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                    <SeverityBadge severity={opp.severity} />
                    <OpportunityStatusBadge status={opp.status} />
                  </div>
                </div>
                {blocking?.has(opp.id) && (
                  <p className="mt-2 inline-flex rounded-full border border-state-danger/30 bg-state-danger/10 px-2 py-0.5 text-[11px] font-medium text-state-danger">
                    Fails the gate
                  </p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-text-secondary">
                  <CategoryBadge category={opp.category} />
                  {opp.ranking.rank !== null && <span className="tabular-nums">#{opp.ranking.rank} of {opp.ranking.of}</span>}
                  <span>
                    effort {opp.effort.estimated_hours !== undefined ? formatHours(opp.effort.estimated_hours) : "not estimated"}
                  </span>
                  <span>confidence {formatPercent(opp.confidence)}</span>
                  {/* Impact is said where it was measured; "not quantified" on every card says nothing */}
                  {opp.expected_impact.quantification?.status === "quantified" && <span>{impactLabel(opp)}</span>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
