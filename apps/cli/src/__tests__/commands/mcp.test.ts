/**
 * `mcp`: the built command line, started over stdio as a coding agent starts
 * it, gives an agent what the program of `apps/mcp` gives.
 */

import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

const CLI = resolve(__dirname, '../../../dist/bin.js');
const PROGRAM = resolve(__dirname, '../../../../mcp/dist/bin.js');

/** The names of the tools a program lists, and everything else it wrote where only the protocol belongs. */
async function toolsOf(...args: string[]): Promise<{ tools: string[]; stray: string[] }> {
  const child = spawn(process.execPath, args, { stdio: ['pipe', 'pipe', 'inherit'] });
  const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const stray: string[] = [];
  send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } });
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      if (!line.startsWith('{')) { stray.push(line); continue; }
      const message = JSON.parse(line) as { id?: number; result: { tools: Array<{ name: string }> } };
      if (message.id === 1) {
        send({ method: 'notifications/initialized' });
        send({ id: 2, method: 'tools/list' });
      }
      if (message.id === 2) return { tools: message.result.tools.map((t) => t.name).sort(), stray };
    }
    throw new Error('it ended before it listed its tools');
  } finally {
    child.kill();
  }
}

describe('mcp', () => {
  it('gives a coding agent the tools the program of its own gives, and writes nothing else', async () => {
    const [here, there] = await Promise.all([toolsOf(CLI, 'mcp'), toolsOf(PROGRAM)]);
    expect(here.stray).toEqual([]);
    expect(here.tools).toContain('what_next_here');
    expect(here.tools).toEqual(there.tools);
  });
});
