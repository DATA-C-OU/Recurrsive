'use client';

/**
 * Agents that act for a person: how one is connected, here and on the
 * person's own computer, and those that are, each with the button that ends it. An admin sees the same list of each
 * person's under People.
 */

import { useState, useSyncExternalStore } from 'react';
import { Bot } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { Tag } from '@/components/callout';
import { ConfirmButton } from '@/components/confirm-button';
import { ToCopy } from '@/components/to-copy';
import { DataView, isEmptyList } from '@/components/data-state';
import { Feedback, type Result } from '@/components/feedback';
import { Section } from '@/components/page';
import { useApi } from '@/hooks/useApi';
import { endAgent, getAgents, type Agent } from '@/lib/api';
import { errorMessage } from '@/lib/api/client';
import type { Role } from '@/lib/auth-context';
import { AGENT_KINDS } from '@/lib/connect-agent';
import { formatDateTime } from '@/lib/format';
import { usePersonal } from '@/lib/personal';
import { PRODUCT } from '@/lib/product';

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
/** This dashboard's address, wherever it is opened. Empty until the page is in a browser. */
const useAddress = (): string => useSyncExternalStore(never, () => window.location.origin, () => '');
const useOnWindows = (): boolean => useSyncExternalStore(never, () => /\bWindows\b/.test(navigator.userAgent), () => false);

export function ConnectAgent() {
  const address = `${useAddress()}/mcp`;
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
      <ToCopy text={text} label={`For ${kind.name}`} name={`what ${kind.name} is given`} />
      <p className="mt-3 text-sm text-muted">{kind.then}</p>
      <p className="mt-1 text-sm text-muted">In a repository that is a project here, ask it: <span className="text-ink">“What should I fix first here, and why?”</span></p>
    </Section>
  );
}

/** The one line that installs the command line, for each system: it is fetched from this address, and is the version the server here runs. */
const INSTALLERS = [
  { key: 'unix', name: 'Linux and macOS', where: 'In a terminal', line: (address: string) => `curl -fsSL ${address}/install.sh | sh` },
  { key: 'windows', name: 'Windows', where: 'In PowerShell', line: (address: string) => `irm ${address}/install.ps1 | iex` },
] as const;

/** The command line on a person's own computer: installed, signed in here, and given to an agent there. */
export function OnYourComputer() {
  const address = useAddress();
  const onWindows = useOnWindows();
  const personal = usePersonal();
  const [chosen, setChosen] = useState<(typeof INSTALLERS)[number]['key'] | null>(null);
  const is = INSTALLERS.find((i) => i.key === (chosen ?? (onWindows ? 'windows' : 'unix'))) ?? INSTALLERS[0];
  const given = { says: 'Give it to an agent on that computer, which can then ask whether an edit helped before it is pushed:', text: `claude mcp add ${PRODUCT.id} -- ${PRODUCT.command} mcp`, name: 'the line that gives it to Claude Code' };
  // The command line that opened this page is installed, and there is no server to sign in to
  if (personal) {
    return (
      <Section title="On this computer" description="An agent that runs here reads the same results as this page, and can ask whether an edit helped before it is committed.">
        <p className="mb-2 text-sm text-muted">In a terminal, for Claude Code. Another agent is given the command <code>{PRODUCT.command} mcp</code> in its own settings:</p>
        <ToCopy text={given.text} label="For Claude Code" name={given.name} />
      </Section>
    );
  }
  const steps = [
    { says: `${is.where}, install it. It comes with everything it needs, for you alone, and the same line brings it up to date:`, text: is.line(address), name: 'the line that installs it' },
    { says: 'In a project of yours, open it: the whole dashboard on your computer, with no account, or this server’s page of the project when it has it:', text: `${PRODUCT.command} open`, name: 'the line that opens it' },
    { says: 'Sign in to this server, if you want its projects there too:', text: `${PRODUCT.command} login ${address}`, name: 'the line that signs in' },
    given,
  ];
  return (
    <Section title="On your computer" description="All of it runs there as well: it analyzes what you have not pushed yet, and needs no server to do it.">
      <div role="group" aria-label="Which system" className="mb-4 flex flex-wrap gap-2">
        {INSTALLERS.map((i) => (
          <button key={i.key} type="button" aria-pressed={i.key === is.key} onClick={() => setChosen(i.key)} className={buttonClass('secondary', 'sm')}>{i.name}</button>
        ))}
      </div>
      <ol className="space-y-4">
        {steps.map((s) => (
          <li key={s.name}>
            <p className="mb-2 text-sm text-muted">{s.says}</p>
            <ToCopy text={s.text} label={s.says} name={s.name} />
          </li>
        ))}
      </ol>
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
