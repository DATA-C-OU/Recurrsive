/**
 * Text one file keeps and another uses. A file's own reading says of a text
 * put into a page, a shell or `eval` that it would be written in the code but
 * for the names other files give it ({@link DangerousCallFact.writtenIf}), and
 * of each constant it exports whether it is such text
 * ({@link ExportFact.written}). Here the project's files are joined: a text
 * all of whose names are such constants is written in the code, whichever
 * file it is in; so is HTML a function of another file made safe
 * ({@link ExportFact.safeMarkup}), asked for as `render()`. A name that
 * nothing in the project declares, or that holds anything else, keeps it
 * dynamic.
 */

import type { DangerousCallFact, ExportFact } from '@recurrsive/core';
import { Declared, type GivenNames } from './given-names.js';

/** A constant that is text, or a function that gives safe markup, or would be but for the names of other files it is made with. */
interface KeptText { file: string; names: readonly string[]; known?: boolean }

export function joinWrittenTexts(facts: { dangerous: readonly DangerousCallFact[]; exports: readonly ExportFact[] }, given: GivenNames): void {
  const asking = facts.dangerous.filter((d) => d.writtenIf);
  if (asking.length === 0) return;
  const kept = new Declared<KeptText>();
  const giving = new Declared<KeptText>();
  for (const e of facts.exports) {
    if (e.written) kept.add(e.file, e.local ?? e.name, { file: e.file, names: e.written });
    if (e.safeMarkup) giving.add(e.file, e.local ?? e.name, { file: e.file, names: e.safeMarkup });
  }

  const areWritten = (file: string, names: readonly string[]): boolean => names.every((name) => {
    const found = name.endsWith('()') ? given.find(file, name.slice(0, -2), giving) : given.find(file, name, kept);
    return found.length > 0 && found.every(isWritten);
  });
  const isWritten = (text: KeptText): boolean => {
    if (text.known === undefined) {
      text.known = false; // two files that ask each other hold no text
      text.known = areWritten(text.file, text.names);
    }
    return text.known;
  };
  for (const d of asking) if (areWritten(d.loc.file, d.writtenIf!)) d.dynamic = false;
}
