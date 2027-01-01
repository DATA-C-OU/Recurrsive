'use client';

/**
 * The language model everything here asks: chosen once by an admin, with a
 * key of their own or one that runs on their computer. The provider's own
 * list of models shows that it takes the key, before anything is kept or
 * spent. And where there is none, one line that says what it would do.
 */

import Link from 'next/link';
import { useState } from 'react';
import { Check, Trash2, WandSparkles } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { ConfirmButton } from '@/components/confirm-button';
import { DataView } from '@/components/data-state';
import { Feedback, type Result } from '@/components/feedback';
import { Section, inputClass } from '@/components/page';
import { useApi } from '@/hooks/useApi';
import { readAssistant, useAssistant } from '@/hooks/useAssistant';
import { chooseModel, forgetModel, getModel, getModelOffers, type ModelAsked, type ModelInUse, type ModelProvider } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import { useAuth } from '@/lib/auth-context';
import { formatCount, formatDateTime } from '@/lib/format';
import { hasRole } from '@/lib/navigation';
import { usePersonal } from '@/lib/personal';
import { PRODUCT } from '@/lib/product';
import { sent, type Held } from '@/lib/sent';

type Offered = Awaited<ReturnType<typeof getModelOffers>>['models'][number];

const inList = (m: Offered) => <option key={m.id} value={m.id}>{m.name === m.id ? m.name : `${m.name} (${m.id})`}</option>;

/** A list of many makers' models, as OpenRouter's is, under the name of each: an id there begins with its maker's. */
function byMaker(models: readonly Offered[]): Array<[string, Offered[]]> {
  const makers = new Map<string, Offered[]>();
  for (const m of models) {
    const maker = m.id.includes('/') ? m.id.slice(0, m.id.indexOf('/')) : '';
    const its = makers.get(maker);
    if (its) its.push(m);
    else makers.set(maker, [m]);
  }
  return [...makers].sort(([a], [b]) => (a < b ? -1 : 1));
}

/** The provider's models, once it took the key: one is chosen, and only then is anything kept. */
function PickOne({ asked, offers, onChosen }: { asked: ModelAsked; offers: Awaited<ReturnType<typeof getModelOffers>>; onChosen: (model: ModelInUse) => void }) {
  const [model, setModel] = useState(offers.usual ?? '');
  const makers = byMaker(offers.models);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(held: Held) {
    setSaving(true);
    setError(null);
    try {
      onChosen(await chooseModel({ ...asked, model: held('model', setModel) }));
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => sent(e, save)} className="flex flex-wrap items-end gap-2 border-t border-line pt-4" aria-label="Choose the model">
      <label className="min-w-60 flex-1 text-xs text-muted">
        <span className="mb-1 block">Model</span>
        <select name="model" required value={model} onChange={(e) => setModel(e.target.value)} className={inputClass}>
          {offers.usual === null && <option value="">Choose one of {formatCount(offers.models.length)}</option>}
          {makers.length > 1
            ? makers.map(([maker, models]) => <optgroup key={maker} label={maker}>{models.map(inList)}</optgroup>)
            : offers.models.map(inList)}
        </select>
      </label>
      <button type="submit" disabled={saving} className={buttonClass('primary')}>
        <Check className="h-4 w-4" aria-hidden="true" />
        {saving ? 'Saving…' : 'Use this model'}
      </button>
      {error && <p role="alert" className="w-full text-sm text-danger">{error}</p>}
    </form>
  );
}

/** Whose model, and the key for it. */
function ChooseForm({ providers, before, onChosen }: { providers: readonly ModelProvider[]; before: ModelInUse | null; onChosen: (model: ModelInUse) => void }) {
  const [id, setId] = useState(before?.provider.id ?? providers[0]?.id ?? '');
  const [key, setKey] = useState('');
  const [address, setAddress] = useState(before?.base_url ?? '');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ asked: ModelAsked; offers: Awaited<ReturnType<typeof getModelOffers>> } | null>(null);
  const provider = providers.find((p) => p.id === id);
  /** The key saved for the same provider stands until another is typed. */
  const hasKeyOf = (whose: string) => before?.has_key === true && before.provider.id === whose;
  const change = (set: (value: string) => void) => (value: string) => { set(value); setFound(null); setError(null); };

  async function ask(held: Held) {
    const from = held('provider', setId);
    const provider = providers.find((p) => p.id === from);
    if (!provider) return;
    const typed = provider.needs_key ? held('key', setKey).trim() : '';
    const at = provider.needs_address ? held('address', setAddress).trim() : '';
    const missing = provider.needs_address && !at ? 'Give the address of its API.' : provider.needs_key && !provider.needs_address && !typed && !hasKeyOf(from) ? `Paste a key of ${provider.name}.` : null;
    setError(missing);
    if (missing) return;
    const asked: ModelAsked = { provider: provider.id, ...(typed ? { key: typed } : {}), ...(at ? { base_url: at } : {}) };
    setAsking(true);
    try {
      setFound({ asked, offers: await getModelOffers(asked) });
    } catch (err) {
      setFound(null);
      setError(errorMessage(err));
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={(e) => sent(e, ask)} className="space-y-4" aria-label="Connect a language model" noValidate>
        <fieldset>
          <legend className="mb-2 text-xs text-muted">From</legend>
          <div className="flex flex-wrap gap-2">
            {providers.map((p) => (
              <label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-edge px-3 text-sm text-ink has-checked:border-accent has-checked:bg-fill @3xl/page:min-h-9">
                <input type="radio" name="provider" value={p.id} checked={p.id === id} onChange={() => change(setId)(p.id)} className="accent-accent" />
                {p.name}
              </label>
            ))}
          </div>
        </fieldset>
        {provider?.needs_address && (
          <label className="block max-w-xl text-xs text-muted">
            <span className="mb-1 block">Address of its API, which speaks OpenAI&apos;s protocol</span>
            <input name="address" type="url" value={address} onChange={(e) => change(setAddress)(e.target.value)} className={inputClass} placeholder="https://models.example.com/v1" autoComplete="off" spellCheck={false} />
          </label>
        )}
        {provider?.needs_key && (
          <div className="max-w-xl">
            <label className="block text-xs text-muted">
              <span className="mb-1 block">{provider.needs_address ? 'Key, if it asks for one' : 'Key'}</span>
              <input name="key" type="password" value={key} onChange={(e) => change(setKey)(e.target.value)} className={inputClass} placeholder={hasKeyOf(provider.id) ? 'The one saved stays until you paste another' : undefined} autoComplete="off" spellCheck={false} />
            </label>
            {provider.keys_at && <p className="mt-1 text-xs text-muted"><a href={provider.keys_at} target="_blank" rel="noopener noreferrer" className="text-link">Get a key from {provider.name}</a>. What is asked is paid to them.</p>}
          </div>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        {!found && <button type="submit" disabled={asking} className={buttonClass('primary')}>{asking ? 'Asking for its models…' : provider?.needs_key ? 'Check the key' : 'See its models'}</button>}
      </form>
      {found && provider && (
        <>
          <p role="status" className="text-sm text-ink"><Check className="mr-1.5 inline h-4 w-4 text-ok" aria-hidden="true" />{provider.needs_address ? 'It' : provider.name.split(',')[0]} {found.asked.key || hasKeyOf(provider.id) ? 'takes the key.' : 'answers.'}</p>
          <PickOne key={`${found.asked.provider} ${found.offers.usual}`} asked={found.asked} offers={found.offers} onChosen={onChosen} />
        </>
      )}
    </div>
  );
}

const WHAT_IT_DOES = 'You ask about your projects in your own words, each finding is explained against the code, and fixes are written that the rules then prove.';

export function ModelSettings({ onChanged }: { /** What else on the page depends on there being one. */ onChanged: () => void }) {
  const model = useApi(() => getModel(), []);
  const personal = usePersonal();
  const [changing, setChanging] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const settled = (said: string) => {
    setChanging(false);
    setResult({ ok: true, message: said });
    model.reload();
    void readAssistant();
    onChanged();
  };

  async function forget() {
    setResult(null);
    try {
      await forgetModel();
      settled('Forgotten, and its key with it.');
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  }

  return (
    <Section
      title="Language model"
      description={`Optional: nothing that is found, ranked or judged depends on one. With one: ${WHAT_IT_DOES.charAt(0).toLowerCase()}${WHAT_IT_DOES.slice(1)}`}
    >
      <DataView state={model} loadingLabel="Reading which model is asked…">
        {({ in_use: now, providers }) => (
          <div className="space-y-4">
            {now && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 text-sm">
                  <p className="text-ink"><WandSparkles className="mr-2 inline h-4 w-4 text-muted" aria-hidden="true" /><strong className="font-medium">{now.name}</strong>, from {now.provider.name}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {now.from === 'environment'
                      ? <>Set where {personal ? 'this was opened' : 'this server runs'} (<code>{PRODUCT.setting('LLM_API_KEY')}</code>), and changed there.</>
                      : <>{now.base_url && <>At {now.base_url}. </>}{now.saved_at ? `Chosen ${formatDateTime(now.saved_at)} by ${now.saved_by}. ` : 'Your terminal and your agents on this computer ask it too. '}{now.has_key ? `Its key is ${personal ? 'kept for you alone' : 'stored encrypted'} and never shown.` : 'It needs no key.'}</>}
                  </p>
                </div>
                {now.from === 'saved' && !changing && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => { setResult(null); setChanging(true); }} className={buttonClass('secondary', 'sm')}>Change</button>
                    <ConfirmButton label="Forget this model" consequence="Nothing is asked of a model until another is chosen. What it wrote stays." confirm="Forget it" keep="Keep" onConfirm={forget}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></ConfirmButton>
                  </div>
                )}
              </div>
            )}
            {(!now || changing) && <ChooseForm providers={providers} before={now} onChosen={(m) => settled(`${m.name} is asked from now on.`)} />}
            <Feedback result={result} />
          </div>
        )}
      </DataView>
    </Section>
  );
}

/** Where a model would do something and none is chosen: what, and where an admin chooses one. Nothing for anybody else. */
export function ChooseAModel({ does = WHAT_IT_DOES }: { does?: string }) {
  const { user } = useAuth();
  const assistant = useAssistant();
  if (assistant?.not !== 'NO_MODEL' || !hasRole(user?.role, 'admin')) return null;
  return (
    <p className="text-sm text-muted" data-testid="choose-a-model">
      <WandSparkles className="mr-2 inline h-4 w-4" aria-hidden="true" />
      <Link href="/settings#model" className="text-link">Choose a language model</Link>, if you like: {does.charAt(0).toLowerCase()}{does.slice(1)}
    </p>
  );
}
