"use client";

import { useState, type FormEvent } from "react";
import { Plus, RotateCw, Trash2 } from "lucide-react";
import { Page, Section, buttonClass, inputClass } from "@/components/page";
import { DataView, EmptyState, isEmptyList } from "@/components/data-state";
import { useApi } from "@/hooks/useApi";
import { createSecret, deleteSecret, getSecretAuditLog, getSecrets, rotateSecret, type Secret } from "@/lib/api";
import { errorMessage } from "@/lib/api/client";
import { formatDateTime } from "@/lib/format";

function NewSecretForm({ onDone }: { onDone: () => void }) {
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await createSecret({ key: key.trim(), value, description: description.trim() || undefined });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="New secret" description="Values are write-only: the API never returns them.">
      <form onSubmit={submit} className="grid gap-3 md:grid-cols-3">
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Key</span>
          <input required value={key} onChange={(e) => setKey(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Value</span>
          <input required type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} className={inputClass} />
        </label>
        <label className="text-xs text-text-secondary">
          <span className="mb-1 block">Description (optional)</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-200 md:col-span-3">
            {error}
          </p>
        )}
        <div className="flex gap-2 md:col-span-3">
          <button type="submit" disabled={saving} className={buttonClass("primary")}>
            {saving ? "Saving…" : "Save secret"}
          </button>
          <button type="button" onClick={onDone} className={buttonClass("secondary")}>
            Cancel
          </button>
        </div>
      </form>
    </Section>
  );
}

function SecretRow({ secret: s, onChanged }: { secret: Secret; onChanged: () => void }) {
  const [rotating, setRotating] = useState(false);
  const [newValue, setNewValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setRotating(false);
      setNewValue("");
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
            <code>{s.key}</code> <span className="text-xs font-normal text-text-secondary">v{s.version} · {s.backend}</span>
          </p>
          {s.description && <p className="text-sm text-text-secondary">{s.description}</p>}
          <p className="mt-0.5 text-xs text-text-secondary">
            Created {formatDateTime(s.createdAt)} by {s.createdBy} · last rotated {s.lastRotated ? formatDateTime(s.lastRotated) : "never"}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setRotating((r) => !r)} className={buttonClass("secondary", "sm")} aria-expanded={rotating}>
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            Rotate
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => act(() => deleteSecret(s.id))}
            className={buttonClass("danger", "sm")}
            aria-label={`Delete secret ${s.key}`}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
      {rotating && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() => rotateSecret(s.id, newValue));
          }}
        >
          <label className="text-xs text-text-secondary">
            <span className="mb-1 block">New value</span>
            <input required type="password" autoComplete="off" value={newValue} onChange={(e) => setNewValue(e.target.value)} className={`${inputClass} w-64`} />
          </label>
          <button type="submit" disabled={busy || !newValue} className={buttonClass("primary", "sm")}>
            Store version {s.version + 1}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-200">
          {error}
        </p>
      )}
    </li>
  );
}

export default function SecretsPage() {
  const [creating, setCreating] = useState(false);
  const secrets = useApi(() => getSecrets(), []);
  const audit = useApi(() => getSecretAuditLog(), []);
  const refresh = () => {
    secrets.reload();
    audit.reload();
  };

  return (
    <Page
      title="Secrets"
      subtitle="Credentials stored by the server (values are never shown)"
      actions={
        !creating ? (
          <button type="button" onClick={() => setCreating(true)} className={buttonClass("primary", "sm")}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New secret
          </button>
        ) : undefined
      }
    >
      {creating && (
        <NewSecretForm
          onDone={() => {
            setCreating(false);
            refresh();
          }}
        />
      )}
      <DataView state={secrets} loadingLabel="Loading secrets…" isEmpty={isEmptyList} empty={<EmptyState title="No secrets stored" />}>
        {(list) => (
          <ul className="space-y-3">
            {list.map((s) => (
              <SecretRow key={s.id} secret={s} onChanged={refresh} />
            ))}
          </ul>
        )}
      </DataView>
      <Section title="Access log">
        <DataView state={audit} loadingLabel="Loading access log…" isEmpty={isEmptyList} empty={<p className="text-sm text-text-secondary">No entries.</p>}>
          {(list) => (
            <ul className="divide-y divide-white/5">
              {list.map((a) => (
                <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                  <span className="text-text-primary">
                    <code>{a.secretKey}</code> {a.action} by {a.actor}
                  </span>
                  <span className="text-xs text-text-secondary">{formatDateTime(a.timestamp)}</span>
                </li>
              ))}
            </ul>
          )}
        </DataView>
      </Section>
    </Page>
  );
}
