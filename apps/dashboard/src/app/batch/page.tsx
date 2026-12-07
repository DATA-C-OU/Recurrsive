"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ChevronRight, Layers } from "lucide-react";
import { Page, Section, buttonClass, inputClass } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import { createBatchRun, getBatchHistory } from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import { useAuth } from "@/lib/auth-context";
import { hasRole } from "@/lib/navigation";
import { formatDateTime } from "@/lib/format";

const MAX_PROJECTS = 10;

function NewBatchForm({ onCreated }: { onCreated: () => void }) {
  const [paths, setPaths] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = paths
    .split("\n")
    .map((p) => p.trim())
    .filter(Boolean);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createBatchRun(list);
      setPaths("");
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="New batch" description={`Analyse up to ${MAX_PROJECTS} repositories (paths on the API server), one per line.`}>
      <form onSubmit={submit} className="space-y-3">
        <label className="block text-xs text-text-secondary">
          <span className="sr-only">Repository paths</span>
          <textarea
            value={paths}
            onChange={(e) => setPaths(e.target.value)}
            rows={4}
            placeholder={"/app/repos/service-a\n/app/repos/service-b"}
            className={inputClass}
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-200">
            {error}
          </p>
        )}
        <button type="submit" disabled={saving || list.length === 0 || list.length > MAX_PROJECTS} className={buttonClass("primary")}>
          {saving ? "Starting…" : `Start batch (${list.length})`}
        </button>
      </form>
    </Section>
  );
}

export default function BatchPage() {
  const { user } = useAuth();
  const history = useApi(() => getBatchHistory(), []);

  return (
    <Page title="Batch analysis" subtitle="Analyse several repositories in one run">
      {hasRole(user?.role, "analyst") && <NewBatchForm onCreated={history.reload} />}
      <DataView
        state={history}
        loadingLabel="Loading batch runs…"
        isEmpty={isEmptyList}
        empty={<EmptyState icon={<Layers className="h-6 w-6" aria-hidden="true" />} title="No batch runs yet" />}
      >
        {(runs) => (
          <ul className="space-y-2" aria-label="Batch runs">
            {runs.map((b) => {
              const done = b.projects.filter((p) => p.status === "completed").length;
              const failed = b.projects.filter((p) => p.status === "failed").length;
              return (
                <li key={b.batch_id}>
                  <Link
                    href={`/batch/${encodeURIComponent(b.batch_id)}`}
                    className="flex items-center gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-4 hover:bg-white/[0.06]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-text-primary">
                        {b.batch_id} · {b.status}
                      </p>
                      <p className="mt-0.5 text-xs text-text-secondary">
                        {b.projects.length} repositories · {done} completed · {failed} failed · started {formatDateTime(b.created_at)}
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-text-secondary" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </DataView>
    </Page>
  );
}
