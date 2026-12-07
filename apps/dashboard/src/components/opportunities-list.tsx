import Link from "next/link";
import { ArrowRight } from "lucide-react";
import CategoryBadge, { SeverityBadge } from "@/components/category-badge";
import { impactLabel } from "@/components/opportunity-detail";
import type { Opportunity } from "@/lib/api";
import { formatHours, formatPercent } from "@/lib/format";
import { useProjectHref } from '@/lib/projects-context';

interface OpportunitiesListProps {
  /** Opportunities in the server's ranked order. */
  opportunities: Opportunity[];
  limit?: number;
}

export default function OpportunitiesList({ opportunities, limit = 5 }: OpportunitiesListProps) {
  const href = useProjectHref();
  const top = opportunities.slice(0, limit);

  return (
    <section className="glass-card p-5" aria-labelledby="top-opportunities-title">
      <div className="mb-4 flex items-center justify-between">
        <h3 id="top-opportunities-title" className="text-sm font-semibold text-text-primary">
          Top opportunities
        </h3>
        <Link href={href("/opportunities")} className="flex items-center gap-1 text-xs font-medium text-blue-300 hover:underline">
          All opportunities
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      </div>

      {top.length === 0 ? (
        <div className="py-8 text-center">
          <p className="text-sm text-text-secondary">No opportunities found yet.</p>
          <p className="mt-1 text-xs text-text-secondary">Run an analysis to discover improvement opportunities.</p>
        </div>
      ) : (
        <ul className="space-y-3" aria-label="Top opportunities">
          {top.map((opp) => (
            <li key={opp.id}>
              <Link
                href={href(`/opportunities/${encodeURIComponent(opp.id)}`)}
                className="block rounded-xl border border-white/10 bg-white/[0.03] p-4 hover:bg-white/[0.06]"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="line-clamp-2 text-sm font-medium leading-snug text-text-primary">{opp.title}</p>
                  <SeverityBadge severity={opp.severity} />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-text-secondary">
                  <CategoryBadge category={opp.category} />
                  {opp.ranking.rank !== null && <span className="tabular-nums">rank {opp.ranking.rank}</span>}
                  <span>
                    effort {opp.effort.estimated_hours !== undefined ? formatHours(opp.effort.estimated_hours) : "not estimated"}
                  </span>
                  <span>confidence {formatPercent(opp.confidence)}</span>
                  <span>{impactLabel(opp)}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
