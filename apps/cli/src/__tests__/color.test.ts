/**
 * Where the CLI writes color: on a terminal that shows it, never into a file
 * or a pipe, where a person would read the codes among the words.
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import { showsColor } from '../output/terminal.js';

const terminal = { isTTY: true, hasColors: () => true };
const file = {};

describe('whether a stream shows color', () => {
  it('a terminal does, a file or a pipe does not', () => {
    expect(showsColor(terminal, {})).toBe(true);
    expect(showsColor(file, {})).toBe(false);
  });

  it('a terminal that cannot, does not', () => {
    expect(showsColor({ isTTY: true, hasColors: () => false }, { TERM: 'dumb' })).toBe(false);
  });

  it('NO_COLOR turns it off when it says something, as no-color.org defines it', () => {
    expect(showsColor(terminal, { NO_COLOR: '1' })).toBe(false);
    expect(showsColor(terminal, { NO_COLOR: '' })).toBe(true);
  });

  it('FORCE_COLOR decides either way, for a log that renders the codes', () => {
    expect(showsColor(file, { FORCE_COLOR: '1' })).toBe(true);
    expect(showsColor(terminal, { FORCE_COLOR: '0' })).toBe(false);
  });
});

describe('the words the CLI prints', () => {
  const as = (stdout: boolean, stderr: boolean): void => {
    vi.stubEnv('FORCE_COLOR', undefined);
    vi.stubEnv('NO_COLOR', undefined);
    vi.stubEnv('TERM', 'xterm-256color');
    for (const [stream, isTTY] of [[process.stdout, stdout], [process.stderr, stderr]] as const) {
      restore.push([stream, Object.getOwnPropertyDescriptor(stream, 'isTTY')]);
      Object.defineProperty(stream, 'isTTY', { value: isTTY, configurable: true });
    }
    vi.resetModules();
  };
  const restore: Array<[NodeJS.WriteStream, PropertyDescriptor | undefined]> = [];
  afterEach(() => {
    for (const [stream, was] of restore.splice(0)) {
      if (was) Object.defineProperty(stream, 'isTTY', was);
      else Reflect.deleteProperty(stream, 'isTTY');
    }
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('carry no codes when either stream is not a terminal', async () => {
    for (const [stdout, stderr] of [[false, false], [false, true], [true, false]] as const) {
      as(stdout, stderr);
      const { bold, red } = await import('../output/terminal.js');
      expect(red(bold('refused')), `stdout ${stdout}, stderr ${stderr}`).toBe('refused');
    }
  });

  it('are colored when both are', async () => {
    as(true, true);
    const { bold } = await import('../output/terminal.js');
    expect(bold('refused')).toBe('\u001b[1mrefused\u001b[22m');
  });
});
