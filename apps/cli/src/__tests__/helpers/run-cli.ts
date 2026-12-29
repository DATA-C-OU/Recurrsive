/**
 * Run the real CLI program in-process and capture what it prints.
 */

import { vi } from 'vitest';
import { createProgram } from '../../index.js';
import { PRODUCT } from '#core';

class ExitError extends Error {
  constructor(readonly code: number | undefined) {
    super(`exit ${code}`);
  }
}

export interface CliResult {
  /** stdout + stderr, ANSI colors stripped. */
  output: string;
  exitCode: number;
}

/**
 * Run `<args>` with `process.cwd()` reporting `cwd`.
 * `process.exit` is intercepted; `process.exitCode` is captured and reset.
 */
export async function runCli(cwd: string, ...args: string[]): Promise<CliResult> {
  const lines: string[] = [];
  const capture = (...a: unknown[]): void => void lines.push(a.map(String).join(' '));
  const spies = [
    vi.spyOn(console, 'log').mockImplementation(capture),
    vi.spyOn(console, 'error').mockImplementation(capture),
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
      lines.push(String(chunk));
      return true;
    }),
    vi.spyOn(process, 'cwd').mockReturnValue(cwd),
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new ExitError(code);
    }) as never),
  ];
  process.exitCode = 0;
  let exitCode = 0;
  try {
    await createProgram().exitOverride().parseAsync(['node', PRODUCT.id, ...args]);
    exitCode = Number(process.exitCode ?? 0);
  } catch (e) {
    if (e instanceof ExitError) exitCode = e.code ?? 0;
    else throw e;
  } finally {
    for (const s of spies) s.mockRestore();
    process.exitCode = 0;
  }
  return { output: lines.join('\n').replace(/\u001b\[[0-9;]*m/g, ''), exitCode };
}
