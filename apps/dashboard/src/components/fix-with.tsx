/**
 * @module Fix with
 *
 * Hands an opportunity to the person's own coding agent: opened there with
 * the prompt filled in, or copied for any other. What is handed over can be
 * read here first.
 */

import { SquareTerminal } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { CopyButton, copyText } from '@/components/copy-button';
import { More } from '@/components/opens';
import { useActions } from '@/hooks/useActions';
import { AGENTS } from '@/lib/agents';
import { PHONE, useMediaQuery } from '@/lib/media';
import { say } from '@/lib/said';

export function FixWith({ prompt, github }: { prompt: string; github: string | null }) {
  // An app on this computer: a phone has none to open
  const agents = useMediaQuery(PHONE) ? [] : AGENTS;
  useActions('open', 'This opportunity', [
    ...agents.map((agent) => ({ says: `Fix with ${agent.name}`, run: () => window.location.assign(agent.open(prompt, github)) })),
    { says: 'Copy the prompt for a coding agent', run: () => void copyText(prompt).then((ok) => say({ text: ok ? 'Prompt copied.' : 'The prompt could not be copied: open “Read what is handed over” and copy it there.' })) },
  ]);
  return (
    <div className="mt-4 space-y-2" data-testid="fix-with">
      <div className="flex flex-wrap items-center gap-2">
        {agents.map((agent) => (
          <a key={agent.name} href={agent.open(prompt, github)} className={buttonClass('secondary', 'sm')}>
            <SquareTerminal className="h-3.5 w-3.5" aria-hidden="true" />
            Fix with {agent.name}
          </a>
        ))}
        <CopyButton text={prompt} name="the prompt for a coding agent" label="Copy the prompt" />
      </div>
      {agents.length > 0 && <p className="text-xs text-muted">Opens the app on this computer, in your clone of the repository where it knows one. Nothing is sent until you send it there.</p>}
      <More summary="Read what is handed over" className="text-xs">
        <pre className="max-h-96 overflow-auto rounded-lg border border-edge bg-code p-3 text-xs whitespace-pre-wrap wrap-anywhere text-ink" tabIndex={0} role="region" aria-label="The prompt for a coding agent">{prompt}</pre>
      </More>
    </div>
  );
}
