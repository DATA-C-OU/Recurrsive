/** What of an answer is not as the API's description says: one sentence for each. */

import { schemaMismatches } from '@recurrsive/core';
import { SHAPES, type Answer } from '../../routes/answers.js';

/** Refused before the operation is reached, or failed as it did not expect: any operation may answer these. */
const ANY = new Set([400, 401, 403, 413, 415, 429, 500]);

const ERROR = { $ref: '#/components/schemas/ErrorResponse' };

export function mismatches(described: Readonly<Record<string, Answer>>, status: number, contentType: string, payload: unknown): string[] {
  const answer = described[String(status)];
  if (!answer && !ANY.has(status)) return ['this status is not described'];
  const { media = [], schema } = answer ?? {};
  const kind = contentType.split(';')[0] ?? '';
  if (status < 400) {
    if (media.length === 0) return payload ? ['something is in it, and nothing is described'] : [];
    if (!media.includes(kind)) return [`it is ${kind || 'of no kind'}, not ${media.join(' or ')}`];
    if (!schema) return []; // a file
  }
  if (typeof payload !== 'string') return ['it is not a text'];
  // An event stream is described by what each of its events holds
  const said = kind === 'text/event-stream' ? [...payload.matchAll(/^data: (.*)$/gm)].map(([, data = '']) => data) : [payload];
  // Whatever else an operation says of a status it refuses with, the refusal every operation may give is one too
  const of = status < 400 ? schema : schema ? { anyOf: [schema, ERROR] } : ERROR;
  return said.flatMap((text) => schemaMismatches(JSON.parse(text), of, SHAPES));
}
