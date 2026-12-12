"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Page } from "@/components/page";
import { DataView } from "@/components/data-state";
import FindingDetail from "@/components/finding-detail";
import { useLiveApi } from "@/hooks/useApi";
import { useRouteParam } from '@/hooks/useRouteParam';
import { getFinding } from "@/lib/api";
import { useProjectHref } from '@/lib/projects-context';

export default function FindingPage() {
  const href = useProjectHref();
  const id = useRouteParam('id');
  const finding = useLiveApi(() => getFinding(id), [id]);

  return (
    <Page
      title="Finding"
      actions={
        <Link href={href("/findings")} className="inline-flex items-center gap-1.5 text-sm text-accent-purple hover:underline">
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
