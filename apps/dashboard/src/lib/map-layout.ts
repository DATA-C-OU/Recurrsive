/**
 * Where each part of the system map is drawn: what imports above what it
 * imports, as the map's layers say, few to a row, and in each row where the
 * lines cross least. Pure: the same map is drawn the same way every time.
 */

import type { PartUse, SystemMap } from './api';

/** The most parts side by side. */
export const PER_ROW = 6;

export interface MapLayout {
  /** The parts, row by row from the top. */
  rows: string[][];
  /** The parts that import nothing on the map and that nothing on it imports. */
  alone: string[];
  /** Imports that a longer way already says (a imports b, b imports c, and a imports c): drawn when one of the two is asked about. */
  implied: ReadonlySet<PartUse>;
}

/** The place of a row's nth part, as a share of the width: rows are centered. */
export const across = (n: number, of: number): number => 50 + ((n - (of - 1) / 2) * 100) / PER_ROW;

export function layoutOf(map: Pick<SystemMap, 'parts' | 'uses'>): MapLayout {
  const connected = new Set(map.uses.flatMap((u) => [u.from, u.to]));
  const layerOf = new Map(map.parts.map((p) => [p.path, p.layer]));
  const down = map.uses.filter((u) => layerOf.get(u.from)! < layerOf.get(u.to)!);

  const layers: string[][] = [];
  for (const part of map.parts) if (connected.has(part.path)) (layers[part.layer] ??= []).push(part.path);
  let rows = layers.filter((row) => row !== undefined);
  // Each part goes to the middle of what it is connected to in the rows above, then in those below, a few times over
  const beside = new Map(map.parts.map((p) => [p.path, new Set<string>()]));
  for (const u of map.uses) { beside.get(u.from)?.add(u.to); beside.get(u.to)?.add(u.from); }
  for (let pass = 0; pass < 6; pass++) {
    const at = new Map(rows.flatMap((row) => row.map((path, i) => [path, across(i, row.length)] as const)));
    const rowOf = new Map(rows.flatMap((row, r) => row.map((path) => [path, r] as const)));
    rows = rows.map((row, r) => {
      const middle = new Map(row.map((path) => {
        const near = [...beside.get(path)!].filter((other) => (pass % 2 === 0 ? rowOf.get(other)! < r : rowOf.get(other)! > r)).map((other) => at.get(other)!);
        return [path, near.length > 0 ? near.reduce((a, b) => a + b, 0) / near.length : at.get(path)!];
      }));
      return [...row].sort((a, b) => middle.get(a)! - middle.get(b)! || row.indexOf(a) - row.indexOf(b));
    });
  }

  // What can be reached from a part in more than one step
  const next = new Map<string, string[]>();
  for (const u of down) {
    const to = next.get(u.from);
    if (to) to.push(u.to);
    else next.set(u.from, [u.to]);
  }
  const beyond = (from: string): Set<string> => {
    const seen = new Set<string>();
    const queue = (next.get(from) ?? []).flatMap((to) => next.get(to) ?? []);
    for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
      if (seen.has(at)) continue;
      seen.add(at);
      for (const to of next.get(at) ?? []) queue.push(to);
    }
    return seen;
  };
  const far = new Map(map.parts.map((p) => [p.path, beyond(p.path)]));
  return {
    rows: rows.flatMap((row) => Array.from({ length: Math.ceil(row.length / PER_ROW) }, (_, i) => row.slice(i * PER_ROW, (i + 1) * PER_ROW))),
    alone: map.parts.filter((p) => !connected.has(p.path)).map((p) => p.path),
    implied: new Set(down.filter((u) => far.get(u.from)!.has(u.to))),
  };
}

/** What a part is called: the folder it is in, and its own name. What is left of a folder whose larger folders are parts says so. */
export function partName(path: string, within: string | null): { in: string; name: string } {
  const here = within !== null && path.startsWith(`${within}/`) ? path.slice(within.length + 1) : path;
  const left = /^(?:(.*)\/)?\*$/.exec(here);
  const named = left ? left[1] ?? '' : here;
  const cut = named.lastIndexOf('/') + 1;
  const name = named.slice(cut);
  return { in: named.slice(0, cut), name: left ? (name === '' ? 'the rest' : `${name}, the rest`) : name };
}
