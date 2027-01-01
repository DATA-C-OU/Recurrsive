/** Asking a person something in the terminal. */

import { createInterface } from 'node:readline';

const ENDS = new Set(['\n', '\r', '\u0004']);
const ERASES = new Set(['\u007F', '\b']);

/** What was typed so far with one more piece of input, which is a key or all of what was pasted; done at the first line's end. */
export function typed(before: string, piece: string): { text: string; done: boolean; stopped: boolean } {
  let text = before;
  for (const ch of piece) {
    if (ENDS.has(ch)) return { text, done: true, stopped: false };
    if (ch === '\u0003') return { text, done: false, stopped: true };
    text = ERASES.has(ch) ? text.slice(0, -1) : ch < ' ' ? text : text + ch;
  }
  return { text, done: false, stopped: false };
}

/** A line of input whose characters are not shown. */
function hidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(question);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf-8');
    let input = '';
    const onData = (piece: string): void => {
      const now = typed(input, piece);
      if (now.stopped) {
        process.stdin.setRawMode(false);
        process.exit(130);
      }
      // As many stars as there are characters: a paste is seen to have arrived whole
      process.stdout.write(now.text.length >= input.length ? '*'.repeat(now.text.length - input.length) : '\b \b'.repeat(input.length - now.text.length));
      input = now.text;
      if (!now.done) return;
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.removeListener('data', onData);
      process.stdout.write('\n');
      resolve(input);
    };
    process.stdin.on('data', onData);
  });
}

/** Prompt for a line of input; hides typed characters when `isSecret` and stdin is a terminal. */
export function prompt(question: string, isSecret = false): Promise<string> {
  if (isSecret && process.stdin.isTTY) return hidden(question);
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

/** Read all of stdin (for a secret given by a script), without the trailing newline. */
export async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  return Buffer.concat(chunks).toString('utf-8').replace(/\r?\n$/, '');
}
