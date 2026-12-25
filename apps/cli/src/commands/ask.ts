/**
 * @module @recurrsive/cli/commands/ask
 *
 * `recurrsive ask <question>`: a question in the person's own words, answered
 * by the server's assistant from what it holds, with their rights. A change
 * the answer proposes happens when they say yes to it, as on the dashboard.
 */

import { createInterface } from 'node:readline/promises';
import type { Command } from 'commander';
import { apiGet, apiPost, apiStream, namedProject, projectHere, resolveServerUrl } from '../config.js';
import { reportApiError } from '../api-errors.js';
import { dashboardOf } from '../sign-in.js';
import { bold, cyan, dim, error, success, warning } from '../output/terminal.js';

/** A change an answer proposes. */
interface Card { id: string; says: string; about: Array<{ title: string }>; reason: string | null; state: 'open' | 'done' | 'failed' | 'dismissed'; why: string | null }

/** An answer, once it is made. */
interface Answer { text: string; cards: Card[]; model: string | null; unfinished: string | null; why: string | null }

/** What is told while an answer is made: what of it is shown here. */
type Told = { is: 'conversation'; id: string } | { is: 'step'; step: { says: string } } | { is: 'done'; message: Answer } | { is: 'other' };

/** An answer's Markdown as a terminal shows it: what is strong is, and a link is its words and where it leads. */
export function inTerminal(markdown: string, dashboard: string | null): string {
  return markdown
    .replace(/\[([^\]]+)\]\((\/[^)\s]*)\)/g, (_, words: string, path: string) => (dashboard ? `${words} ${dim(`(${dashboard}${path})`)}` : words))
    .replace(/\*\*([^*]+)\*\*/g, (_, words: string) => bold(words))
    .replace(/`([^`]+)`/g, (_, code: string) => cyan(code));
}

/** Asks whether to do what a card says; only at a terminal, where somebody can answer. */
async function settle(conversation: string, card: Card): Promise<void> {
  const what = `${bold(card.says)}${card.about.length > 0 ? `: ${card.about.map((a) => a.title).join('; ')}` : ''}`;
  console.log(`\n  ${what}${card.reason ? `\n  ${dim(`With the reason: ${card.reason}`)}` : ''}`);
  if (!process.stdin.isTTY) return void console.log(dim('  Proposed, and not done: say yes to it at a terminal, or in the dashboard.'));
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  const yes = /^y(es)?$/i.test((await lines.question('  Do it? [y/N] ')).trim());
  lines.close();
  const settled = await apiPost<Card>(`/api/v1/ask/conversations/${conversation}/cards/${card.id}`, { do: yes ? 'press' : 'dismiss' });
  if (settled.state === 'failed') {
    error(`It could not be done: ${settled.why ?? 'the server does not say why'}`);
    process.exitCode = 1;
  } else if (settled.state === 'done') success(`Done: ${card.says}`);
  else console.log(dim('  Not done.'));
}

/** Register the `ask` command. */
export function registerAskCommand(program: Command): void {
  program
    .command('ask')
    .description('Ask the server\'s assistant in your own words: what to fix first, why the gate fails, whether a finding is real')
    .argument('<question...>', 'The question, in any language')
    .option('-c, --continue', 'Go on with your last conversation')
    .option('--json', 'Output the answer as JSON, and do nothing it proposes')
    .action(async (words: string[], opts: { continue?: boolean; json?: boolean }) => {
      try {
        const server = resolveServerUrl();
        const [last] = opts.continue ? await apiGet<Array<{ id: string }>>('/api/v1/ask/conversations?limit=1') : [];
        const project = last ? undefined : namedProject() ?? await projectHere(server);
        let conversation = '';
        const made: Answer[] = [];
        await apiStream<Told>('/api/v1/ask', { question: words.join(' '), ...(last ? { conversation: last.id } : project ? { project } : {}) }, (event) => {
          if (event.is === 'conversation') conversation = event.id;
          else if (event.is === 'step') process.stderr.write(dim(`  ${event.step.says}…\n`));
          else if (event.is === 'done') made.push(event.message);
        });
        const [answer] = made;
        if (!answer) throw new Error('The server ended without an answer. Ask again.');
        if (opts.json) return void console.log(JSON.stringify({ conversation, ...answer }, null, 2));
        if (answer.text) console.log(`\n${inTerminal(answer.text, await dashboardOf(server))}\n`);
        if (answer.unfinished) {
          warning(answer.why ?? 'The answer is not whole.');
          process.exitCode = 1;
        }
        if (answer.model) console.log(dim(`  Written by ${answer.model}: it can be wrong.`));
        for (const card of answer.cards.filter((c) => c.state === 'open')) await settle(conversation, card);
      } catch (err) {
        reportApiError('Not answered', err);
      }
    });
}
