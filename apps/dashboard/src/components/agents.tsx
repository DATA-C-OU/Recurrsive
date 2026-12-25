'use client';

/**
 * Agents that act for a person: how one is connected, and those that are,
 * each with the button that ends it. An admin sees the same list of each
 * person's under People.
 */

import { useState, useSyncExternalStore } from 'react';
import { Bot } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { Tag } from '@/components/callout';
import { ConfirmButton } from '@/components/confirm-button';
import { CopyButton } from '@/components/copy-button';
import { DataView, isEmptyList } from '@/components/data-state';
import { Feedback, type Result } from '@/components/feedback';
import { Section } from '@/components/page';
import { useApi } from '@/hooks/useApi';
import { endAgent, getAgents, type Agent } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import type { Role } from '@/lib/auth-context';
import { AGENT_KINDS } from '@/lib/connect-agent';
import { formatDateTime } from '@/lib/format';

/** What an agent may do with a role, in a word and in a sentence: said where it is chosen and where it is listed. */
export const AGENT_MAY: Readonly<Record<Role, { word: string; says: string }>> = {
  viewer: { word: 'Read', says: 'What was found and why, the code around it, health and history. It changes nothing.' },
  analyst: { word: 'Read and decide', says: 'It also records decisions and starts analyses, in your name.' },
  admin: { word: 'Read, decide and administer', says: 'It also changes webhooks and reads the audit trail.' },
};

/** The same for a program that is another way to use this server, as its person: the command line. The program beside an agent on that computer asks with it too, and offers no more than reading and deciding. */
export const COMMAND_LINE_MAY: typeof AGENT_MAY = {
  viewer: { word: 'Read', says: 'Everything you may read. It changes nothing.' },
  analyst: { word: 'Read and decide', says: 'It also adds projects, records decisions and starts analyses.' },
  admin: { word: 'Everything you may do', says: 'People, connections, settings and the audit trail included.' },
};

const never = (): (() => void) => () => undefined;
/** The address an agent is given: this dashboard's, wherever it is opened. Empty until the page is in a browser. */
const useAddress = (): string => useSyncExternalStore(never, () => `${window.location.origin}/mcp`, () => '');

export function ConnectAgent() {
  const address = useAddress();
  const [chosen, setChosen] = useState(AGENT_KINDS[0]!.key);
  const kind = AGENT_KINDS.find((k) => k.key === chosen) ?? AGENT_KINDS[0]!;
  const text = kind.text(address);
  return (
    <Section title="Connect one" description="It is given this address and nothing else: it opens this dashboard, and you say what it may do.">
      <div role="group" aria-label="Which agent" className="mb-4 flex flex-wrap gap-2">
        {AGENT_KINDS.map((k) => (
          <button key={k.key} type="button" aria-pressed={k.key === kind.key} onClick={() => setChosen(k.key)} className={buttonClass('secondary', 'sm')}>
            {k.name}
          </button>
        ))}
      </div>
      {kind.opens && (
        <p className="mb-4"><a href={kind.opens(address)} className={buttonClass('primary', 'sm')}>Add to {kind.name}</a></p>
      )}
      <p className="mb-2 text-sm text-muted">{kind.opens ? `Or by hand, ${kind.where.charAt(0).toLowerCase()}${kind.where.slice(1)}` : kind.where}:</p>
      {/* On a phone the button stands below: beside the text it took the room an address needs to stand whole */}
      <div className="flex items-start gap-2 rounded-lg border border-line bg-canvas py-2 pl-3 pr-2 max-sm:flex-col max-sm:gap-1">
        <pre className="min-w-0 max-w-full flex-1 whitespace-pre-wrap wrap-anywhere py-1.5 text-sm text-ink" aria-label={`For ${kind.name}`}><code>{text}</code></pre>
        <CopyButton text={text} name={`what ${kind.name} is given`} label="Copy" />
      </div>
      <p className="mt-3 text-sm text-muted">{kind.then}</p>
      <p className="mt-1 text-sm text-muted">In a repository that is a project here, ask it: <span className="text-ink">“What should I fix first here, and why?”</span></p>
    </Section>
  );
}

/** Agents, each with the button that ends it. */
export function AgentList({ agents, onEnd }: { agents: readonly Agent[]; onEnd: (a: Agent) => Promise<void> }) {
  return (
    <ul className="divide-y divide-line">
      {agents.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
          <div className="min-w-0">
            <p className="text-ink">
              <Bot className="mr-2 inline h-4 w-4 text-muted" aria-hidden="true" />
              {a.name}
              <Tag className="ml-2">{(a.opens === 'api' ? COMMAND_LINE_MAY : AGENT_MAY)[a.role].word}</Tag>
            </p>
            <p className="text-xs text-muted">
              {a.site ? `${a.site} · ` : ''}connected {formatDateTime(a.createdAt)} · last used {a.lastUsedAt ? formatDateTime(a.lastUsedAt) : 'never'}
            </p>
          </div>
          <ConfirmButton variant="secondary" label={`End ${a.name}`} consequence="It is let in no more, at once. It can ask again." confirm={`End ${a.name}`} onConfirm={() => onEnd(a)}>End</ConfirmButton>
        </li>
      ))}
    </ul>
  );
}

/** Your own agents. */
export function YourAgents() {
  const agents = useApi(() => getAgents(), []);
  const [result, setResult] = useState<Result | null>(null);
  const end = async (a: Agent): Promise<void> => {
    setResult(null);
    try {
      await endAgent(a.id);
      setResult({ ok: true, message: `${a.name} is let in no more.` });
      agents.reload();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    }
  };
  return (
    <Section title="Yours" description="Each acts as you, up to what you let it do and never above your current role. One that is not used for 90 days ends by itself.">
      <Feedback result={result} />
      <DataView state={agents} loadingLabel="Loading your agents…" isEmpty={isEmptyList} empty={<p className="text-sm text-muted">None acts for you yet.</p>}>
        {(list) => <AgentList agents={list} onEnd={end} />}
      </DataView>
    </Section>
  );
}
