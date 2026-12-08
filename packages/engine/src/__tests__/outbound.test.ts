/**
 * What counts as an outbound call. `fetch` also decodes `data:` and `blob:`
 * URLs, which never leave the process, so there is no network call to time
 * out. Found by labelling a public repository's findings: a canvas drawing
 * turned into a file through fetch(dataURL) was reported as an HTTP call
 * without a timeout.
 */

import { describe, it, expect } from 'vitest';
import { extractTypeScript } from '../extract/typescript.js';

const outboundLines = (source: string): number[] => extractTypeScript('src/upload.ts', source).outbound.map((o) => o.loc.line);

describe('outbound calls', () => {
  it('leaves fetches of in-memory URLs', () => {
    expect(outboundLines([
      'export async function save(canvas: HTMLCanvasElement, file: File) {',
      "  const dataURL = canvas.toDataURL('image/png');",
      '  const blob = await (await fetch(dataURL)).blob();',
      '  const local = URL.createObjectURL(file);',
      '  await fetch(local);',
      "  await fetch('data:text/plain;base64,aGk=');",
      '  return blob;',
      '}',
      'export const read = (blobUrl: string) => fetch(blobUrl);',
    ].join('\n'))).toEqual([]);
  });

  it('keeps every fetch that can reach the network', () => {
    expect(outboundLines([
      'export async function load(url: string) {',
      "  const api = 'https://api.example.com/items';",
      '  await fetch(api);',
      '  await fetch(url);',
      "  await fetch(`/api/items/${1}`);",
      '}',
    ].join('\n'))).toEqual([3, 4, 5]);
  });
});
