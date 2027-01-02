#!/usr/bin/env node
/**
 * @module cli/bin
 *
 * Entry point for the CLI executable.
 *
 * This shebang-prefixed module imports the Commander program from
 * `./index.js`, wires up top-level error handling, and invokes
 * `parseAsync` on `process.argv`.
 *
 * @packageDocumentation
 */

import { createProgram } from './index.js';
import { commandNoPipeline } from './local/pipeline.js';
import { failureOf, tellOf } from './output/failure.js';
import { bold, red, dim } from './output/terminal.js';

/** A failure as the person meets it: the machine's refusal in words, a defect of ours with its trace. */
function fail(err: unknown, defectIs: string): never {
  const failure = failureOf(err);
  process.stderr.write(`\n${red(bold(failure.defect ? `✖ ${defectIs}:` : '✖'))} ${failure.message}\n`);
  for (const line of failure.detail) process.stderr.write(`${failure.defect ? dim(line) : `  ${line}`}\n`);
  if (failure.defect) process.stderr.write(`\n${tellOf(process.argv)}\n`);
  process.exit(1);
}

// Catch unhandled rejections that escape Commander's error handling
process.on('unhandledRejection', (reason) => fail(reason, 'Unhandled rejection'));

async function main(): Promise<void> {
  commandNoPipeline();
  const program = createProgram();

  try {
    await program.parseAsync(process.argv);
  } catch (err: unknown) {
    fail(err, 'Fatal error');
  }
}

main();
