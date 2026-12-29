/**
 * A reader beside an analysis: a thread that is handed files and gives each
 * one's facts back, as they are kept. A file it cannot read, or not in the
 * time a file of its size has, it gives nothing of: the analysis then reads
 * that one itself, and says what became of it (`readers.ts`).
 */

import { parentPort } from 'node:worker_threads';
import { asKept, forgetParses, readCodeFile } from './file-reader.js';
import type { FileAsked, FileGiven } from './readers.js';
import { Reading } from './reading.js';

const port = parentPort;
if (!port) throw new Error('a reader runs beside an analysis, in a thread of its own');

// No patience for a second, longer reading: that is the analysis's to have
const reading = new Reading(forgetParses, 0);
const encoder = new TextEncoder();

port.on('message', (files: FileAsked[]) => {
  const given = files.map((file): FileGiven => {
    const facts = reading.file({ path: file.path, bytes: file.bytes }, () => readCodeFile(file, file.followed), undefined);
    return facts ? encoder.encode(JSON.stringify(asKept(facts))) : null;
  });
  port.postMessage(given, given.flatMap((bytes) => (bytes ? [bytes.buffer] : [])));
});
