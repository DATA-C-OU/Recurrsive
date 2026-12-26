"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Page } from "@/components/page";
import { DataView } from "@/components/data-state";
import OpportunityDetail from "@/components/opportunity-detail";
import { useLiveApi } from "@/hooks/useApi";
import { useRouteParam } from '@/hooks/useRouteParam';
import { getOpportunity } from "@/lib/api";
import { useProjectHref } from '@/lib/projects-context';

export default function OpportunityPage() {
  const href = useProjectHref();
  const id = useRouteParam('id');
  const opportunity = useLiveApi(() => getOpportunity(id), [id]);

  return (
    <Page
      title={opportunity.data?.title ?? "Opportunity"}
      actions={
        <Link href={href("/opportunities")} className="inline-flex items-center gap-1.5 text-sm text-link">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All opportunities
        </Link>
      }
    >
      <DataView state={opportunity} loadingLabel="Loading opportunity…">
        {(o) => (
          <OpportunityDetail titled opportunity={o} onChanged={opportunity.set} />
        )}
      </DataView>
    </Page>
  );
}
