"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ChevronRight, Layers } from "lucide-react";
import { buttonClass } from "@/components/button-class";
import { Page, Section, inputClass } from "@/components/page";
import { DataView, EmptyState, ErrorState, isEmptyList } from "@/components/data-state";
import { useLiveApi } from "@/hooks/useApi";
import { createBatchRun, getBatchHistory } from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import { useAuth } from "@/lib/auth-context";
import { hasRole } from "@/lib/navigation";
import { useProjects } from "@/lib/projects-context";
import { formatDateTime } from "@/lib/format";

const MAX_PROJECTS = 10;

function NewBatchForm({ onCreated }: { onCreated: () => void }) {
  const { projects, error: projectsError, reload: reloadProjects } = useProjects();
  const [chosen, setChosen] = useState<string[]>([]);
  const [others, setOthers] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const extra = others
    .split("\n")
    .map((p) => p.trim())
    .filter(Boolean);
  const count = chosen.length + extra.length;

  function toggle(id: string) {
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createBatchRun([...chosen, ...extra]);
      setChosen([]);
      setOthers("");
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="New batch" description={`Analyze up to ${MAX_PROJECTS} projects one after another.`}>
      <form onSubmit={submit} className="space-y-4">
        {!projects && Boolean(projectsError) && <ErrorState error={projectsError} onRetry={reloadProjects} title="Could not load the projects" />}
        {projects && projects.length > 0 && (
          <fieldset>
            <legend className="mb-2 flex w-full flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
              <span>Projects</span>
              <button
                type="button"
                onClick={() => setChosen(chosen.length === projects.length ? [] : projects.map((p) => p.id))}
                className="text-blue-200 underline underline-offset-2"
              >
                {chosen.length === projects.length ? "Clear" : "Select all"}
              </button>
            </legend>
            <ul className="divide-y divide-white/5 rounded-lg border border-white/10">
              {projects.map((p) => (
                <li key={p.id}>
                  <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm hover:bg-white/[0.03]">
                    <input type="checkbox" checked={chosen.includes(p.id)} onChange={() => toggle(p.id)} className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="min-w-0 text-text-primary">
                      {p.name}
                      <span className="block wrap-anywhere text-xs text-text-secondary">
                        {p.repository}
                        {p.branch ? ` · ${p.branch}` : ""}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        )}
        <label className="block text-xs text-text-secondary">
          <span className="mb-1 block">
            {projects && projects.length > 0 ? "Other repositories (optional)" : "Repositories"}: git URLs, or directories on the API server, one per line. Each becomes a project.
          </span>
          <textarea
            value={others}
            onChange={(e) => setOthers(e.target.value)}
            rows={3}
            placeholder={"https://github.com/org/service-a\nhttps://github.com/org/service-b"}
            className={inputClass}
          />
        </label>
        {count > MAX_PROJECTS && (
          <p role="alert" className="text-sm text-red-200">
            {count} chosen: a batch holds at most {MAX_PROJECTS}.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-200">
            {error}
          </p>
        )}
        <button type="submit" disabled={saving || count === 0 || count > MAX_PROJECTS} className={buttonClass("primary")}>
          {saving ? "Starting…" : `Start batch (${count})`}
        </button>
      </form>
    </Section>
  );
}

export default function BatchPage() {
  const { user } = useAuth();
  const history = useLiveApi(() => getBatchHistory(), []);

  return (
    <Page title="Batch analysis" subtitle="Analyze several projects in one run">
      {hasRole(user?.role, "analyst") && <NewBatchForm onCreated={history.reload} />}
      <DataView
        state={history}
        loadingLabel="Loading batch runs…"
        isEmpty={isEmptyList}
        empty={<EmptyState icon={<Layers className="h-6 w-6" aria-hidden="true" />} title="No batch runs yet"
            description={
              hasRole(user?.role, "analyst")
                ? "A batch analyses several projects one after another. Start one with the form above."
                : "A batch analyses several projects one after another; an analyst or admin starts one."
            }
          />}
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
                        {b.projects.length} project{b.projects.length === 1 ? "" : "s"} · {done} completed · {failed} failed · started {formatDateTime(b.created_at)}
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
