"use client";

/**
 * @module WebhookForm
 *
 * Where the server posts what happens. An address is enough: the form of what
 * is posted is that of the service the address is one of, and what is sent
 * follows from who reads it, said before it is added. Whoever wants something
 * else chooses it under the address. The same form changes a webhook.
 */

import { useId, useState, type ReactNode } from 'react';
import { buttonClass } from '@/components/button-class';
import { More } from '@/components/opens';
import { inputClass } from '@/components/page';
import { createWebhook, updateWebhook, type Webhook, type WebhookEventType, type WebhookFormat, type WebhookInput, type WebhookSettings } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useProjects } from '@/lib/projects-context';
import { sent, type Held } from '@/lib/sent';

const SEVERITIES = [
  ['critical', 'Critical only'],
  ['high', 'High and up'],
  ['medium', 'Medium and up'],
  ['low', 'Low and up'],
  ['info', 'All of them'],
] as const;

/** Where each service gives the address of one of its channels. */
const WHERE: ReadonlyArray<{ name: string; path: string; docs?: string }> = [
  { name: 'Slack', path: 'an app of your workspace, Incoming Webhooks, Add New Webhook', docs: 'https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/' },
  { name: 'Microsoft Teams', path: 'the channel’s menu, Workflows, the one that posts when a webhook request is received', docs: 'https://learn.microsoft.com/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook' },
  { name: 'Google Chat', path: 'the space’s menu, Apps & integrations, Webhooks', docs: 'https://developers.google.com/workspace/chat/quickstart/webhooks' },
  { name: 'Discord', path: 'the channel’s settings, Integrations, Webhooks' },
];

/** The form of an address: that of the service whose addresses look like it, or JSON (the first). */
export function formatOf(address: string, formats: readonly WebhookFormat[]): WebhookFormat {
  return formats.find((f) => f.address !== null && new RegExp(f.address, 'i').test(address)) ?? formats[0]!;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-xs text-muted">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

/** What was chosen for a webhook; what was not follows its address. */
type Chosen = Partial<WebhookSettings> & {
  /** Another signing secret, or one for the first time. */
  secret: string;
  /** The projects it is about, by id; null for every one. */
  only: string[] | null;
};

/** Every project, those to come too, or the ones ticked. */
function WhichProjects({ only, onChange }: { only: string[] | null; onChange: (only: string[] | null) => void }) {
  const { projects } = useProjects();
  const name = useId();
  return (
    <fieldset className="text-sm text-ink @3xl/page:col-span-2">
      <legend className="mb-2 text-xs text-muted">Projects</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <label className="flex items-center gap-2">
          <input type="radio" name={name} checked={only === null} onChange={() => onChange(null)} />
          Every project, those to come too
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name={name} checked={only !== null} onChange={() => onChange([])} disabled={!projects?.length} />
          Only these
        </label>
      </div>
      {only && (
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
          {(projects ?? []).map((p) => (
            <label key={p.id} className="flex items-center gap-2">
              <input type="checkbox" checked={only.includes(p.id)} onChange={(e) => onChange(e.target.checked ? [...only, p.id] : only.filter((id) => id !== p.id))} />
              {p.name}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

/** What it is sent: the form, the events, from which severity, of which projects, and what signs it. */
function Choices({ sent, chosen, onChoose, events, formats, signed }: {
  /** What it is sent as things stand: what was chosen, over what its form brings. */
  sent: WebhookSettings;
  chosen: Chosen;
  onChoose: (chosen: Chosen) => void;
  events: readonly WebhookEventType[];
  formats: readonly WebhookFormat[];
  /** It has a signing secret already. */
  signed: boolean;
}) {
  return (
    <div className="grid gap-4 @3xl/page:grid-cols-2">
      <Field label="Sent as">
        <select value={sent.format} onChange={(e) => onChoose({ ...chosen, format: e.target.value })} className={inputClass}>
          {formats.map((f) => <option key={f.format} value={f.format}>{f.format === 'json' ? 'JSON, for a system' : `A message in ${f.name}`}</option>)}
        </select>
      </Field>
      <Field label="New opportunities, and those with more occurrences">
        <select value={sent.min_severity} onChange={(e) => onChoose({ ...chosen, min_severity: e.target.value })} className={inputClass}>
          {SEVERITIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </Field>
      <fieldset className="@3xl/page:col-span-2">
        <legend className="mb-2 text-xs text-muted">Events</legend>
        <div className="grid gap-2 @3xl/page:grid-cols-2">
          {events.map((ev) => (
            <label key={ev.event} className="flex items-start gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={sent.events.includes(ev.event)}
                onChange={(e) => onChoose({ ...chosen, events: events.map((x) => x.event).filter((x) => (x === ev.event ? e.target.checked : sent.events.includes(x))) })}
                className="mt-1"
              />
              <span className="block first-letter:uppercase">
                {ev.name}
                <span className="block text-xs text-muted">{ev.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <WhichProjects only={chosen.only} onChange={(only) => onChoose({ ...chosen, only })} />
      {sent.format === 'json' && (
        <Field label={signed ? 'Another signing secret (leave empty to keep the one it has)' : 'Signing secret (optional)'}>
          <input name="secret" type="password" autoComplete="off" value={chosen.secret} onChange={(e) => onChoose({ ...chosen, secret: e.target.value })} className={inputClass} />
        </Field>
      )}
    </div>
  );
}

/** Where each service gives the address of a channel, for whoever has not one yet. */
function WhereToFindIt() {
  return (
    <More summary="Where to find a channel’s address" className="text-xs text-muted">
      <ul className="space-y-1 pl-4.5">
        {WHERE.map(({ name, path, docs }) => (
          <li key={name}>
            {docs ? <a href={docs} target="_blank" rel="noreferrer" className="text-link">{name}</a> : <span className="text-ink">{name}</span>}: {path}
          </li>
        ))}
      </ul>
    </More>
  );
}

/** What an address brings by itself, said before it is added. */
function AsItComes({ format }: { format: WebhookFormat }) {
  return (
    <p role="status" className="text-sm text-ink">
      {format.format === 'json' ? 'As JSON' : `As messages in ${format.name}`}: {format.sends.charAt(0).toLowerCase()}{format.sends.slice(1)}.
    </p>
  );
}

/** What is asked of the server: what was chosen, and nothing of what was not. */
function askedFor({ secret, only, ...settings }: Chosen, format: string, changing: boolean): WebhookInput {
  return { ...settings, ...(changing || only ? { projects: only } : {}), ...(format === 'json' && secret ? { secret } : {}) };
}

const NOTHING_CHOSEN: Chosen = { secret: '', only: null };
const chosenFor = (webhook: Webhook): Chosen => ({ events: webhook.events, min_severity: webhook.min_severity, secret: '', only: webhook.projects?.map((p) => p.id) ?? null });

export function WebhookForm({ webhook, events, formats, onSaved, onCancel }: {
  /** The one being changed; none for a new one. */
  webhook?: Webhook;
  events: readonly WebhookEventType[];
  formats: readonly WebhookFormat[];
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [chosen, setChosen] = useState<Chosen>(webhook ? chosenFor(webhook) : NOTHING_CHOSEN);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** What an address is sent, and as what: what was chosen and, for the rest, what its kind of address brings. */
  const sentTo = (to: string) => {
    // Another address brings its own form, as the first one did
    const named = chosen.format ?? (to === '' ? webhook?.format : undefined);
    const format = formats.find((f) => f.format === named) ?? formatOf(to, formats);
    return { format, brings: { format: format.format, events: chosen.events ?? format.events, min_severity: chosen.min_severity ?? format.min_severity } };
  };
  const address = typed.trim();
  const { format, brings } = sentTo(address);

  async function submit(held: Held) {
    const to = held('url', setTyped).trim();
    // The secret is drawn among the choices, and read here like every field written in the form
    const secret = held('secret', (written) => setChosen((before) => (before.secret === written ? before : { ...before, secret: written })));
    const now = sentTo(to);
    const missing = now.brings.events.length === 0 ? 'Choose at least one event for it to be sent.'
      : chosen.only?.length === 0 ? 'Choose at least one project, or every project.'
        : null;
    setError(missing);
    if (missing) return;
    setSaving(true);
    const input = askedFor({ ...chosen, secret }, now.format.format, webhook !== undefined);
    try {
      await (webhook ? updateWebhook(webhook.id, { ...input, ...(to ? { url: to } : {}) }) : createWebhook({ url: to, ...input }));
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  const choices = <Choices sent={brings} chosen={chosen} onChoose={setChosen} events={events} formats={formats} signed={webhook?.signed === true} />;
  const words = webhook
    ? { form: `Change webhook ${webhook.address}`, address: 'Another address (leave empty to keep the one it has)', save: 'Save changes', saving: 'Saving…' }
    : { form: 'New webhook', address: 'Address: a channel’s incoming webhook, or a URL of your own', save: 'Add webhook', saving: 'Adding…' };

  return (
    <form onSubmit={(e) => sent(e, submit)} className="space-y-4" aria-label={words.form}>
      <Field label={words.address}>
        <input
          name="url"
          type="url"
          required={!webhook}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={webhook?.address ?? 'https://hooks.slack.com/services/…'}
          autoComplete="off"
          spellCheck={false}
          className={inputClass}
        />
      </Field>
      {webhook ? choices : (
        <>
          <WhereToFindIt />
          {address !== '' && chosen === NOTHING_CHOSEN && <AsItComes format={format} />}
          <More summary="Choose what it is sent" className="text-sm"><div className="pt-3">{choices}</div></More>
        </>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saving} className={buttonClass('primary')}>
          {saving ? words.saving : words.save}
        </button>
        <button type="button" onClick={onCancel} className={buttonClass('secondary')}>
          Cancel
        </button>
        {!webhook && <span className="text-xs text-muted">It is sent a test at once.</span>}
      </div>
    </form>
  );
}
