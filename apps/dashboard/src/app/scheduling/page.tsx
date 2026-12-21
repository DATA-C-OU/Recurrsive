"use client";

import { SCHEDULE_PRESETS, describeSchedule } from "@/lib/schedule";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { useProjects } from "@/lib/projects-context";
import { useEffect, useState, type FormEvent } from "react";
import { Pause, Play, Plus, Trash2, Zap } from "lucide-react";
import { buttonClass } from "@/components/button-class";
import { Page, Section, inputClass } from "@/components/page";
import { ConfirmButton } from "@/components/confirm-button";
import { DataView, EmptyState, ErrorState, isEmptyList } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import {
  createSchedule,
  deleteSchedule,
  getScheduleHistory,
  getSchedules,
  runScheduleNow,
  toggleSchedule,
  REPORT_FORMATS,
  type ReportSchedule,
} from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import { useAuth } from "@/lib/auth-context";
import { hasRole } from "@/lib/navigation";
import { formatBytes, formatDateTime, formatDuration } from "@/lib/format";

function NewScheduleForm({ onCreated, onCancel }: { onCreated: () => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [cron, setCron] = useState(SCHEDULE_PRESETS[0]!.cron);
  // A preset, or the expression typed when none fits
  const [custom, setCustom] = useState(false);
  const [format, setFormat] = useState<string>("html");
  const { projects, error: projectsError, reload: reloadProjects } = useProjects();
  // A project's settings link here with ?project=<slug>; a workspace of one project needs no choosing
  const wanted = useSearchParams().get("project");
  const preset = projects?.find((p) => p.slug === wanted) ?? (projects?.length === 1 ? projects[0] : undefined);
  const [chosen, setChosen] = useState<string | null>(null);
  const projectId = chosen ?? preset?.id ?? "";
  const [reanalyze, setReanalyze] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createSchedule({ name: name.trim(), schedule: cron.trim(), formats: [format], projectId, reanalyze });
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (!projects && projectsError) {
    return (
      <Section title="New schedule">
        <ErrorState error={projectsError} onRetry={reloadProjects} title="Could not load the projects" />
      </Section>
    );
  }
  if (projects?.length === 0) {
    return (
      <Section title="New schedule">
        <p className="text-sm text-text-secondary">
          A schedule reports on a project. <Link href="/" className="text-blue-200 underline underline-offset-2">Add a project</Link> first.
        </p>
      </Section>
    );
  }

  return (
    <Section title="New schedule">
      <form onSubmit={submit} className="grid gap-3 md:grid-cols-4">
        <label className="text-xs text-text-secondary md:col-span-2">
          <span className="mb-1 block">Name</span>
          <input required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">When</span>
          <select
            value={custom ? "custom" : cron}
            onChange={(e) => {
              if (e.target.value === "custom") setCustom(true);
              else {
                setCustom(false);
                setCron(e.target.value);
              }
            }}
            className={inputClass}
          >
            {SCHEDULE_PRESETS.map((p) => (
              <option key={p.cron} value={p.cron}>
                {p.label}
              </option>
            ))}
            <option value="custom">Another time (cron expression)</option>
          </select>
        </label>
        {custom && (
          <label className="text-xs text-text-secondary">
            <span className="mb-1 block">Cron expression (UTC)</span>
            <input required value={cron} onChange={(e) => setCron(e.target.value)} className={inputClass} aria-describedby="cron-help" />
            <span id="cron-help" className="mt-1 block text-[11px]">
              minute hour day month weekday; at most every 15 minutes. &ldquo;30 7 * * 1-5&rdquo; is weekdays at 07:30.
            </span>
          </label>
        )}
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Format</span>
          <select value={format} onChange={(e) => setFormat(e.target.value)} className={inputClass}>
            {REPORT_FORMATS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-text-secondary md:col-span-2">
          <span className="mb-1 block">Project</span>
          <select required value={projectId} onChange={(e) => setChosen(e.target.value)} className={inputClass}>
            <option value="" disabled>Choose a project</option>
            {(projects ?? []).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        <label className="flex items-start gap-2 text-xs text-text-secondary md:col-span-2 md:self-end">
          <input type="checkbox" checked={reanalyze} onChange={(e) => setReanalyze(e.target.checked)} className="mt-0.5" />
          <span>
            <span className="block text-text-primary">Re-analyze first</span>
            The report reflects the code at run time, and fixes made since the last analysis are verified.
          </span>
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-200 md:col-span-4">
            {error}
          </p>
        )}
        <div className="flex gap-2 md:col-span-4">
          <button type="submit" disabled={saving} className={buttonClass("primary")}>
            {saving ? "Creating…" : "Create schedule"}
          </button>
          <button type="button" onClick={onCancel} className={buttonClass("secondary")}>
            Cancel
          </button>
        </div>
      </form>
    </Section>
  );
}

function ScheduleRow({ schedule: s, canEdit, onChanged }: { schedule: ReportSchedule; canEdit: boolean; onChanged: () => void }) {
  const { projects } = useProjects();
  const project = projects?.find((p) => p.id === s.projectId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-text-primary">
            {s.name} <span className={s.status === "active" ? "text-green-200" : "text-amber-200"}>· {s.status}</span>
          </p>
          <p className="text-xs text-text-secondary">
            {project ? <Link href={`/projects/${encodeURIComponent(project.slug)}`} className="text-blue-200 underline underline-offset-2">{project.name}</Link> : "…"}
            {s.reanalyze ? ", re-analyzed first" : ""} · {describeSchedule(s.schedule, s.timezone)} · {s.formats.join(", ")} · next run {formatDateTime(s.nextRunAt)} · {s.totalRuns} runs
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => act(() => runScheduleNow(s.id))} className={buttonClass("secondary", "sm")}>
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
              Run now
            </button>
            <button type="button" disabled={busy} onClick={() => act(() => toggleSchedule(s.id))} className={buttonClass("secondary", "sm")}>
              {s.status === "active" ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
              {s.status === "active" ? "Pause" : "Resume"}
            </button>
            <ConfirmButton
              label={`Delete schedule ${s.name}`}
              consequence="It stops running, and its past runs and their report files are removed."
              confirm="Delete schedule"
              keep="Keep"
              disabled={busy}
              onConfirm={() => act(() => deleteSchedule(s.id))}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </ConfirmButton>
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-200">
          {error}
        </p>
      )}
    </li>
  );
}

export default function SchedulingPage() {
  const { user } = useAuth();
  const canEdit = hasRole(user?.role, "analyst");
  // From a project's settings ("New schedule for this project"): the form opens with it chosen
  const fromProject = useSearchParams().has("project");
  const [creating, setCreating] = useState(fromProject);
  const schedules = useApi(() => getSchedules(), []);
  const history = useApi(() => getScheduleHistory(), []);
  const refresh = () => {
    schedules.reload();
    history.reload();
  };
  // A run re-analyzing its project takes a while: follow it until it finishes
  const generating = (history.data?.data ?? []).some((r) => r.status === "generating");
  const { reload: reloadHistory } = history;
  const { reload: reloadSchedules } = schedules;
  useEffect(() => {
    if (!generating) return;
    const t = setTimeout(() => { reloadHistory(); reloadSchedules(); }, 2000);
    return () => clearTimeout(t);
  }, [generating, history.data, reloadHistory, reloadSchedules]);

  return (
    <Page
      title="Schedules"
      subtitle="Reports generated on a cron schedule"
      actions={
        canEdit && !creating ? (
          <button type="button" onClick={() => setCreating(true)} className={buttonClass("primary", "sm")}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New schedule
          </button>
        ) : undefined
      }
    >
      {creating && (
        <NewScheduleForm
          onCreated={() => {
            setCreating(false);
            refresh();
          }}
          onCancel={() => setCreating(false)}
        />
      )}
      <DataView state={schedules} loadingLabel="Loading schedules…" isEmpty={isEmptyList} empty={<EmptyState
            title="No schedules"
            description={canEdit ? "A schedule re-analyses a project at the times you choose." : "A schedule re-analyses a project at the times an analyst or admin chooses."}
            action={
              canEdit && !creating ? (
                <button type="button" onClick={() => setCreating(true)} className={buttonClass("primary", "sm")}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New schedule
                </button>
              ) : undefined
            }
          />}>
        {(list) => (
          <ul className="space-y-3">
            {list.map((s) => (
              <ScheduleRow key={s.id} schedule={s} canEdit={canEdit} onChanged={refresh} />
            ))}
          </ul>
        )}
      </DataView>

      <Section title="Run history">
        <DataView state={history} loadingLabel="Loading runs…" isEmpty={(p) => p.data.length === 0} empty={<p className="text-sm text-text-secondary">No runs yet.</p>}>
          {(page) => {
            const names = new Map((schedules.data ?? []).map((s) => [s.id, s.name]));
            return (
              <ul className="divide-y divide-white/5">
                {page.data.map((r) => (
                  <li key={r.id} className="flex flex-wrap justify-between gap-2 py-2.5 text-sm">
                    <span className="text-text-primary">
                      {names.get(r.scheduleId) ?? r.scheduleId} ({r.project.name}) · {r.status === "generating" ? "running…" : r.status}
                      {r.reanalyzed && <span className="text-text-secondary"> · re-analyzed</span>}
                      {r.error && <span className="text-red-200"> · {r.error}</span>}
                      {r.files.map((f) => (
                        <a
                          key={f.format}
                          href={f.downloadUrl}
                          className="ml-2 text-blue-200 underline underline-offset-2 hover:text-blue-100"
                          download
                        >
                          {f.format}
                        </a>
                      ))}
                    </span>
                    <span className="text-xs text-text-secondary">
                      {formatDateTime(r.startedAt)} · {formatDuration(r.durationMs)} · {formatBytes(r.sizeBytes)}
                    </span>
                  </li>
                ))}
              </ul>
            );
          }}
        </DataView>
      </Section>
    </Page>
  );
}
