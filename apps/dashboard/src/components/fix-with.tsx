/**
 * @module Fix with
 *
 * Hands an opportunity to the person's own coding agent: opened there with
 * the prompt filled in, or copied for any other. What is handed over can be
 * read here first.
 */

import { SquareTerminal } from 'lucide-react';
import { buttonClass } from '@/components/button-class';
import { CopyButton } from '@/components/copy-button';
import { More } from '@/components/opens';
import { AGENTS } from '@/lib/agents';

export function FixWith({ prompt, github }: { prompt: string; github: string | null }) {
  return (
    <div className="mt-4 space-y-2" data-testid="fix-with">
      <div className="flex flex-wrap items-center gap-2">
        {/* An app on this computer: a phone has none to open */}
        {AGENTS.map((agent) => (
          <a key={agent.name} href={agent.open(prompt, github)} className={`${buttonClass('secondary', 'sm')} max-sm:hidden`}>
            <SquareTerminal className="h-3.5 w-3.5" aria-hidden="true" />
            Fix with {agent.name}
          </a>
        ))}
        <CopyButton text={prompt} name="the prompt for a coding agent" label="Copy the prompt" />
      </div>
      <p className="text-xs text-muted max-sm:hidden">Opens the app on this computer, in your clone of the repository where it knows one. Nothing is sent until you send it there.</p>
      <More summary="Read what is handed over" className="text-xs">
        <pre className="max-h-96 overflow-auto rounded-lg border border-edge bg-code p-3 text-xs whitespace-pre-wrap wrap-anywhere text-ink" tabIndex={0} role="region" aria-label="The prompt for a coding agent">{prompt}</pre>
      </More>
    </div>
  );
}
