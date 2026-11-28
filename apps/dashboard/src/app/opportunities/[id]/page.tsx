"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Page } from "@/components/page";
import { DataView } from "@/components/data-state";
import OpportunityDetail from "@/components/opportunity-detail";
import { useApi } from "@/hooks/useApi";
import { getOpportunity, type Opportunity } from "@/lib/api";

export default function OpportunityPage() {
  const { id } = useParams<{ id: string }>();
  const opportunity = useApi(() => getOpportunity(id), [id]);
  const [updated, setUpdated] = useState<Opportunity | null>(null);

  return (
    <Page
      title="Opportunity"
      actions={
        <Link href="/opportunities" className="inline-flex items-center gap-1.5 text-sm text-blue-300 hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All opportunities
        </Link>
      }
    >
      <DataView state={opportunity} loadingLabel="Loading opportunity…">
        {(o) => (
          <div className="glass-card max-w-5xl p-6">
            <OpportunityDetail opportunity={updated?.id === o.id ? updated : o} onChanged={setUpdated} />
          </div>
        )}
      </DataView>
    </Page>
  );
}
