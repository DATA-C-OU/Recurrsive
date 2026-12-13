"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Page } from "@/components/page";
import { DataView } from "@/components/data-state";
import OpportunityDetail from "@/components/opportunity-detail";
import { useLiveApi } from "@/hooks/useApi";
import { useRouteParam } from '@/hooks/useRouteParam';
import { getOpportunity, type Opportunity } from "@/lib/api";
import { useProjectHref } from '@/lib/projects-context';

export default function OpportunityPage() {
  const href = useProjectHref();
  const id = useRouteParam('id');
  const opportunity = useLiveApi(() => getOpportunity(id), [id]);
  const [updated, setUpdated] = useState<Opportunity | null>(null);

  return (
    <Page
      title="Opportunity"
      actions={
        <Link href={href("/opportunities")} className="inline-flex items-center gap-1.5 text-sm text-accent-purple hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All opportunities
        </Link>
      }
    >
      <DataView state={opportunity} loadingLabel="Loading opportunity…">
        {(o) => (
          <div className="glass-card max-w-5xl p-6">
            <OpportunityDetail
              // A decision's answer, until the page reads the opportunity again; its issue is only ever read with it
              opportunity={updated?.id === o.id && updated.updated_at >= o.updated_at ? { ...updated, issue: o.issue } : o}
              onChanged={setUpdated}
            />
          </div>
        )}
      </DataView>
    </Page>
  );
}
