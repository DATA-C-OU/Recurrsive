"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Page } from "@/components/page";
import { DataView } from "@/components/data-state";
import FindingDetail from "@/components/finding-detail";
import { useApi } from "@/hooks/useApi";
import { getFinding } from "@/lib/api";

export default function FindingPage() {
  const { id } = useParams<{ id: string }>();
  const finding = useApi(() => getFinding(id), [id]);

  return (
    <Page
      title="Finding"
      actions={
        <Link href="/findings" className="inline-flex items-center gap-1.5 text-sm text-blue-300 hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All findings
        </Link>
      }
    >
      <DataView state={finding} loadingLabel="Loading finding…">
        {(f) => <FindingDetail finding={f} />}
      </DataView>
    </Page>
  );
}
