"use client";

import { SCHEDULE_PRESETS, describeSchedule } from "@/lib/schedule";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { useProjects } from "@/lib/projects-context";
import { useEffect, useId, useState } from "react";
import { Pause, Pencil, Play, Plus, Trash2, Zap } from "lucide-react";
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
  updateSchedule,
  REPORT_FORMATS,
  type ReportSchedule,
} from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import { useAuth } from "@/lib/auth-context";
import { hasRole } from "@/lib/navigation";
import { formatBytes, formatDateTime, formatDuration } from "@/lib/format";
import { sent, type Held } from "@/lib/sent";

/**
 * The one form of a schedule: a new one, or the one being changed (its
 * project then stays: a schedule's runs are reports of that project).
 */
function ScheduleForm({ schedule, onSaved, onCancel }: { schedule?: ReportSchedule; onSaved: () => void; onCancel: () => void }) {
  const title = schedule ? `Edit ${schedule.name}` : "New schedule";
  const [name, setName] = useState(schedule?.name ?? "");
  const [cron, setCron] = useState(schedule?.schedule ?? SCHEDULE_PRESETS[0]!.cron);
  // A preset, or the expression typed when none fits
  const [custom, setCustom] = useState(schedule !== undefined && !SCHEDULE_PRESETS.some((p) => p.cron === schedule.schedule));
  // Every format the schedule writes: one file of each at every run
  const [formats, setFormats] = useState<string[]>(schedule?.formats ?? ["html"]);
  const { projects, error: projectsError, reload: reloadProjects } = useProjects();
  // A project's settings link here with ?project=<slug>; a workspace of one project needs no choosing
  const wanted = useSearchParams().get("project");
  const preset = projects?.find((p) => p.slug === wanted) ?? (projects?.length === 1 ? projects[0] : undefined);
  const [chosen, setChosen] = useState<string | null>(null);
  const projectId = schedule?.projectId ?? chosen ?? preset?.id ?? "";
  const [reanalyze, setReanalyze] = useState(schedule?.reanalyze ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Several forms can be open at once (a new schedule, one being changed): each names its own help
  const cronHelp = useId();

  async function submit(held: Held) {
    // Its name as written, and its time: written when it is another time, chosen otherwise
    const [called, when] = [held("name", setName).trim(), (custom ? held("cron", setCron) : cron).trim()];
    if (formats.length === 0) {
      setError("Choose at least one format: a run writes one file of each.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const said = { name: called, schedule: when, formats, reanalyze };
      if (schedule) await updateSchedule(schedule.id, said);
      else await createSchedule({ ...said, projectId });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (!projects && projectsError) {
    return (
      <Section title={title}>
        <ErrorState error={projectsError} onRetry={reloadProjects} title="Could not load the projects" />
      </Section>
    );
  }
  if (!schedule && projects?.length === 0) {
    return (
      <Section title={title}>
        <p className="text-sm text-muted">
          A schedule reports on a project. <Link href="/" className="text-link">Add a project</Link> first.
        </p>
      </Section>
    );
  }

  return (
    <Section title={title}>
      <form onSubmit={(e) => sent(e, submit)} className="grid gap-3 @3xl/page:grid-cols-4" aria-label={title}>
        <label className="text-xs text-muted @3xl/page:col-span-2">
          <span className="mb-1 block">Name</span>
          <input name="name" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-muted">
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
          <label className="text-xs text-muted">
            <span className="mb-1 block">Cron expression (UTC)</span>
            <input name="cron" required value={cron} onChange={(e) => setCron(e.target.value)} className={inputClass} aria-describedby={cronHelp} />
            <span id={cronHelp} className="mt-1 block text-xs">
              minute hour day month weekday; at most every 15 minutes. &ldquo;30 7 * * 1-5&rdquo; is weekdays at 07:30.
            </span>
          </label>
        )}
        <fieldset className="text-xs text-muted @3xl/page:col-span-2">
          <legend className="mb-1 block">Formats (a run writes one file of each)</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1.5">
            {REPORT_FORMATS.map((f) => (
              <label key={f} className="flex items-center gap-1.5 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={formats.includes(f)}
                  onChange={(e) => setFormats(REPORT_FORMATS.filter((x) => (x === f ? e.target.checked : formats.includes(x))))}
                />
                {f}
              </label>
            ))}
          </div>
        </fieldset>
        {schedule ? (
          <p className="text-xs text-muted @3xl/page:col-span-2">
            <span className="mb-1 block">Project</span>
            <span className="block py-2 text-sm text-ink">{projects?.find((p) => p.id === schedule.projectId)?.name ?? "…"}</span>
            A schedule keeps its project: its runs are reports of it.
          </p>
        ) : (
          <label className="text-xs text-muted @3xl/page:col-span-2">
            <span className="mb-1 block">Project</span>
            <select required value={projectId} onChange={(e) => setChosen(e.target.value)} className={inputClass}>
              <option value="" disabled>Choose a project</option>
              {(projects ?? []).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
        )}
        <label className="flex items-start gap-2 text-xs text-muted @3xl/page:col-span-2 @3xl/page:self-end">
          <input type="checkbox" checked={reanalyze} onChange={(e) => setReanalyze(e.target.checked)} className="mt-0.5" />
          <span>
            <span className="block text-ink">Re-analyze first</span>
            The report reflects the code at run time, and fixes made since the last analysis are verified.
          </span>
        </label>
        {error && (
          <p role="alert" className="text-sm text-danger @3xl/page:col-span-4">
            {error}
          </p>
        )}
        <div className="flex gap-2 @3xl/page:col-span-4">
          <button type="submit" disabled={saving} className={buttonClass("primary")}>
            {schedule ? (saving ? "Saving…" : "Save changes") : saving ? "Creating…" : "Create schedule"}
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
  const [editing, setEditing] = useState(false);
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

  if (editing) {
    return (
      <li>
        <ScheduleForm
          schedule={s}
          onSaved={() => {
            setEditing(false);
            onChanged();
          }}
          onCancel={() => setEditing(false)}
        />
      </li>
    );
  }

  return (
    <li className="rounded-lg border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-ink">
            {s.name} <span className={s.status === "active" ? "text-success" : "text-warning"}>· {s.status}</span>
          </p>
          <p className="text-xs text-muted">
            {project ? <Link href={`/projects/${encodeURIComponent(project.slug)}`} className="text-link">{project.name}</Link> : "…"}
            {s.reanalyze ? ", re-analyzed first" : ""} · {describeSchedule(s.schedule, s.timezone)} · {s.formats.join(", ")} · next run {formatDateTime(s.nextRunAt)} · {s.totalRuns} runs
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => act(() => runScheduleNow(s.id))} className={buttonClass("secondary", "sm")}>
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
              Run now
            </button>
            <button type="button" disabled={busy} onClick={() => act(() => updateSchedule(s.id, { status: s.status === "active" ? "paused" : "active" }))} className={buttonClass("secondary", "sm")}>
              {s.status === "active" ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
              {s.status === "active" ? "Pause" : "Resume"}
            </button>
            <button type="button" disabled={busy} onClick={() => setEditing(true)} className={buttonClass("secondary", "sm")} aria-label={`Edit schedule ${s.name}`}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Edit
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
        <p role="alert" className="mt-2 text-sm text-danger">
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
  const { projects } = useProjects();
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

  // What a schedule is of comes first: with no project there is nothing to schedule
  const add = !canEdit || creating ? undefined : projects?.length === 0 ? (
    <Link href="/" className={buttonClass("primary", "sm")}>Add a project first</Link>
  ) : (
    <button type="button" onClick={() => setCreating(true)} className={buttonClass("primary", "sm")}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      New schedule
    </button>
  );

  return (
    <Page
      title="Schedules"
      subtitle="Reports at the times you choose, each after its project is analyzed again"
      // With none, the empty page has the button
      actions={schedules.data?.length ? add : undefined}
    >
      {creating && (
        <ScheduleForm
          onSaved={() => {
            setCreating(false);
            refresh();
          }}
          onCancel={() => setCreating(false)}
        />
      )}
      <DataView state={schedules} loadingLabel="Loading schedules…" isEmpty={isEmptyList} empty={<EmptyState
            title="No schedules"
            description={canEdit ? "A schedule analyzes a project again at the times you choose and keeps the report of each run here." : "A schedule analyzes a project again at the times an analyst or admin chooses and keeps the report of each run here."}
            action={add}
          />}>
        {(list) => (
          <ul className="space-y-3">
            {list.map((s) => (
              <ScheduleRow key={s.id} schedule={s} canEdit={canEdit} onChanged={refresh} />
            ))}
          </ul>
        )}
      </DataView>

      {/* While there is no schedule there is no run to look for */}
      {((schedules.data?.length ?? 0) > 0 || (history.data?.data.length ?? 0) > 0) && (
        <Section title="Run history">
          <DataView state={history} loadingLabel="Loading runs…" isEmpty={(p) => p.data.length === 0} empty={<p className="text-sm text-muted">No runs yet.</p>}>
            {(page) => {
              const names = new Map((schedules.data ?? []).map((s) => [s.id, s.name]));
              return (
                <ul className="divide-y divide-line">
                  {page.data.map((r) => (
                    <li key={r.id} className="flex flex-wrap justify-between gap-2 py-2.5 text-sm">
                      <span className="text-ink">
                        {names.get(r.scheduleId) ?? r.scheduleId} ({r.project.name}) · {r.status === "generating" ? "running…" : r.status}
                        {r.reanalyzed && <span className="text-muted"> · re-analyzed</span>}
                        {r.error && <span className="text-danger"> · {r.error}</span>}
                        {r.files.map((f) => (
                          <a
                            key={f.format}
                            href={f.downloadUrl}
                            className="ml-2 text-link"
                            download
                          >
                            {f.format}
                          </a>
                        ))}
                      </span>
                      <span className="text-xs text-muted">
                        {formatDateTime(r.startedAt)} · {formatDuration(r.durationMs)} · {formatBytes(r.sizeBytes)}
                      </span>
                    </li>
                  ))}
                </ul>
              );
            }}
          </DataView>
        </Section>
      )}
    </Page>
  );
}
