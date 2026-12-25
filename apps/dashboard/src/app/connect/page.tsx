/**
 * @module An agent asks
 *
 * Where a program that was given this server's address sends its person: who
 * asks, where the answer goes, and what it may do. Whoever is not signed in
 * signs in first and comes back here. The server checks what the program asks
 * with, both when it is shown and when it is answered.
 */

'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AGENT_MAY, COMMAND_LINE_MAY } from '@/components/agents';
import { AuthCard, authButtonClass } from '@/components/auth-card';
import { buttonClass } from '@/components/button-class';
import { Callout } from '@/components/callout';
import { DataView } from '@/components/data-state';
import { useApi } from '@/hooks/useApi';
import { answerAgent, getAgentAsking, type AgentAsking, type AgentAsks } from '@/lib/api';
import { ApiError, errorMessage } from '@/lib/api/client';
import { useAuth, type Role } from '@/lib/auth-context';

/** Where the answer goes, in words. */
function goesTo({ kind, name }: AgentAsking['answered_at']): string {
  if (kind === 'site') return name;
  return /^(?:localhost|127\.|\[)/.test(name) ? 'a program on this computer' : `the program on this computer that opens ${name}: addresses`;
}

/** The most it is let do unless its person says otherwise: an agent decides, where they may, and never administers; at the command line it is the person who does. */
const usual = ({ roles, opens }: AgentAsking): Role => (opens === 'api' ? roles.at(-1) : roles.find((r) => r === 'analyst')) ?? 'viewer';

function Question({ asking, onAnswer }: { asking: AgentAsking; onAnswer: (role: Role | null) => Promise<void> }) {
  const { user } = useAuth();
  const [role, setRole] = useState<Role>(usual(asking));
  const may = asking.opens === 'api' ? COMMAND_LINE_MAY : AGENT_MAY;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answer = (said: Role | null) => {
    setBusy(true);
    setError(null);
    onAnswer(said).catch((err: unknown) => {
      setError(errorMessage(err));
      setBusy(false);
    });
  };
  return (
    <>
      <h2 className="mb-2 text-lg font-semibold text-ink">Let {asking.name} act for you?</h2>
      <p className="mb-5 text-sm text-muted">
        {asking.site ? <>It is a program of <span className="font-medium text-ink">{asking.site}</span>.</> : 'The name is what it calls itself.'}{' '}
        The answer goes to <span className="font-medium text-ink">{goesTo(asking.answered_at)}</span>. Go on only if you have just started this yourself.
        {asking.opens === 'api' && ' A coding agent on that computer can use it too, to read and to decide.'}
      </p>
      <fieldset disabled={busy} className="mb-5">
        <legend className="mb-2 text-sm font-medium text-ink">What it may do</legend>
        <div className="space-y-2">
          {asking.roles.map((r) => (
            <label key={r} className="grid cursor-pointer grid-cols-[auto_1fr] gap-x-3 rounded-lg border border-line p-3 text-sm has-checked:border-brand has-checked:bg-brand/5">
              <input type="radio" name="role" value={r} checked={r === role} onChange={() => setRole(r)} aria-labelledby={`may-${r}`} aria-describedby={`means-${r}`} className="row-span-2 mt-0.5 self-start" />
              <span id={`may-${r}`} className="font-medium text-ink">{may[r].word}</span>
              <span id={`means-${r}`} className="text-muted">{may[r].says}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && <Callout tone="danger" role="alert" className="mb-4">{error}</Callout>}
      <div className="space-y-2">
        <button type="button" disabled={busy} onClick={() => answer(role)} className={authButtonClass}>Allow</button>
        <button type="button" disabled={busy} onClick={() => answer(null)} className={`${buttonClass('secondary')} w-full`}>Do not allow</button>
      </div>
      <p className="mt-4 text-center text-xs text-muted">You are signed in as {user?.username}. You can end it any time under Agents.</p>
    </>
  );
}

/** Said once the answer is on its way: a program that opens addresses of its own leaves this page where it is. */
function Answered({ name, allowed }: { name: string; allowed: boolean }) {
  return (
    <div role="status">
      <h2 className="mb-2 text-lg font-semibold text-ink">{allowed ? `${name} may act for you` : `${name} may not act for you`}</h2>
      <p className="text-sm text-muted">Go back to it: this page can be closed.</p>
      <p className="mt-4 text-sm"><Link href="/agents" className="text-link">Your agents</Link></p>
    </div>
  );
}

export default function ConnectPage() {
  const params = useSearchParams();
  const asks: AgentAsks = Object.fromEntries(params);
  const asking = useApi(() => getAgentAsking(asks), [params.toString()], { enabled: params.size > 0 });
  const [said, setSaid] = useState<Role | null | undefined>(undefined);

  const answer = async (role: Role | null): Promise<void> => {
    const to = await answerAgent(asks, role);
    setSaid(role);
    window.location.assign(to);
  };

  return (
    <AuthCard title="An agent asks" subtitle="What to fix first, with the evidence.">
      {params.size === 0 ? (
        <Callout tone="info" title="Nothing asks here">This page is opened by an agent that you connect. <Link href="/agents" className="text-link">Connect one</Link></Callout>
      ) : asking.error instanceof ApiError && asking.error.code === 'AGENT_REFUSED' ? (
        <Callout tone="warning" role="alert" title="This cannot be allowed">{asking.error.message}</Callout>
      ) : (
        <DataView state={asking} loadingLabel="Reading who asks…" errorTitle="Who asks could not be read">
          {(a) => (said === undefined ? <Question asking={a} onAnswer={answer} /> : <Answered name={a.name} allowed={said !== null} />)}
        </DataView>
      )}
    </AuthCard>
  );
}
