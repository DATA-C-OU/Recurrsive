/**
 * The parts a system is made of, and which part imports which: the map a
 * person draws of a project to explain it, read from its files and imports.
 *
 * A part is a package, where a project has several; in a project that is one
 * package it is a folder, opened until none holds more than a third of the
 * code. Parts stand in layers, what imports above what it imports. Where two
 * or more import each other round in a circle, the lighter way is said to go
 * against the order, with the files that make it so: those are what to
 * change for the circle to open.
 *
 * Any folder can be mapped the same way (`within`): its own parts, and the
 * parts outside it that they import or that import them.
 *
 * Deterministic: the same files and imports give the same map.
 */

import { addUnder, counted, inTextOrder, languageName, plural } from '@recurrsive/core';

/** What a map is drawn from. */
export interface PartsInput {
  /** The product's own source files. */
  readonly files: ReadonlyArray<{ readonly path: string; readonly language: string; readonly lines: number }>;
  /** The packages of the repository, by their directory (`''` for its root). */
  readonly packages: ReadonlyArray<{ readonly dir: string; readonly name: string }>;
  /** Which file imports what: another file, or a package by its name. */
  readonly imports: ReadonlyArray<{ readonly from: string; readonly to: string; readonly package?: boolean }>;
  /** The source files in languages whose imports are not read: on no map, and counted. */
  readonly unread?: readonly string[];
}

/** One part of a system. */
export interface Part {
  /** Where it is: a directory, or `directory/*` for what is left of one whose larger folders are parts of their own. */
  path: string;
  /** The package's name, when the part is one. */
  package?: string;
  files: number;
  lines: number;
  /** The languages it is written in, by name, the most used first. */
  languages: string[];
  /** The folders in it: with any, it can be mapped by itself. */
  folders: number;
  /** Its place from the top: what imports it stands above. Parts that nothing imports are at 0. */
  layer: number;
  /** Of a folder's map: a part outside the folder. */
  outside?: true;
}

/** One part importing another. */
export interface PartUse {
  from: string;
  to: string;
  /** How many of its files do. */
  files: number;
  /** Those files, the first ten by name, each with what it imports there: a file, or a package. */
  by: Array<{ file: string; imports: string }>;
  /** It goes against the order the other imports give, and closes a circle. */
  against?: true;
}

/** The parts of a system and what they import of each other. */
export interface SystemMap {
  /** The folder it is a map of; null for the whole project. */
  within: string | null;
  parts: Part[];
  uses: PartUse[];
  /** The parts that import each other round in a circle, each circle once. */
  circles: string[][];
  /** Source files there in languages whose imports are not read: they are on no map. */
  unread: number;
}

/** The most parts a map has: more cannot be read at once, and any part can be opened. */
const MOST = 16;
/** Fewer than this say little: folders are opened until there are as many, where there are. */
const FEWEST = 5;
/** A part with more than this share of the files is opened. */
const LARGE = 1 / 3;
/** Files named of what one part imports of another. */
const NAMED = 10;

interface Folder {
  path: string;
  /** Files directly in it. */
  own: string[];
  folders: Map<string, Folder>;
  /** Files in it, at any depth. */
  count: number;
}

const folder = (path: string): Folder => ({ path, own: [], folders: new Map(), count: 0 });
const under = (path: string, dir: string): boolean => dir === '' || path === dir || path.startsWith(`${dir}/`);

function treeOf(paths: readonly string[]): Folder {
  const root = folder('');
  for (const path of paths) {
    let at = root;
    at.count++;
    const names = path.split('/');
    for (const name of names.slice(0, -1)) {
      let next = at.folders.get(name);
      if (!next) at.folders.set(name, next = folder(at.path === '' ? name : `${at.path}/${name}`));
      at = next;
      at.count++;
    }
    at.own.push(path);
  }
  return root;
}

function folderAt(root: Folder, path: string): Folder | undefined {
  let at: Folder | undefined = root;
  for (const name of path === '' ? [] : path.split('/')) at = at?.folders.get(name);
  return at;
}

function filesIn(at: Folder, into: string[] = []): string[] {
  for (const path of at.own) into.push(path);
  for (const next of at.folders.values()) filesIn(next, into);
  return into;
}

/** A folder with nothing but one folder in it says no more than that one, unless it is a package. */
function innermost(at: Folder, packages: ReadonlySet<string>): Folder {
  let here = at;
  while (!packages.has(here.path) && here.own.length === 0 && here.folders.size === 1) here = [...here.folders.values()][0]!;
  return here;
}

/** The files of each part of a folder, by the part's path. */
function divided(root: Folder, scope: Folder, packageDirs: ReadonlySet<string>): Map<string, string[]> {
  const below = [...packageDirs].filter((dir) => dir !== scope.path && under(dir, scope.path) && folderAt(root, dir) !== undefined);
  // Several packages are the parts; the folders of one are, otherwise
  const packages = new Set(below.length > 1 ? below : []);
  const above = new Set(below.length > 1 ? below.flatMap((dir) => ancestors(dir)) : []);
  const start = innermost(scope, packages);
  const parts = new Map<string, string[]>();
  const areas = new Map<string, Folder>([[start.path, start]]);
  const opened = new Set<string>();
  const first = (a: Folder, b: Folder): number => Number(above.has(b.path) || packages.has(b.path)) - Number(above.has(a.path) || packages.has(a.path)) || b.count - a.count || inTextOrder(a.path, b.path);

  const next = (): Folder | undefined => [...areas.values()]
    .filter((a) => !opened.has(a.path) && a.folders.size > 0)
    .sort(first)
    .find((a) => a === start || above.has(a.path) || (packages.size === 0 && (areas.size + parts.size < FEWEST || a.count > scope.count * LARGE)));

  for (let at = next(); at; at = next()) {
    opened.add(at.path);
    // Its folders, the packages and the largest first, as many as there is room for; what is left of it is one part more
    const inside = [...at.folders.values()].map((f) => innermost(f, packages)).sort(first);
    const room = MOST - (areas.size - 1) - parts.size;
    const fits = inside.length + (at.own.length > 0 ? 1 : 0) <= room;
    const shown = fits ? inside : inside.slice(0, Math.max(0, room - 1));
    if (shown.length === 0 || (shown.length < 2 && at !== start)) continue; // no room to say more of it than that it is there
    const rest = [...at.own, ...inside.slice(shown.length).flatMap((f) => filesIn(f))];
    areas.delete(at.path);
    for (const f of shown) areas.set(f.path, f);
    if (rest.length > 0) parts.set(at.path === '' ? '*' : `${at.path}/*`, rest);
  }
  for (const area of areas.values()) parts.set(area.path, filesIn(area));
  return parts;
}

/** The directories above one, the root (`''`) included. */
function ancestors(dir: string): string[] {
  const names = dir.split('/');
  return names.map((_, i) => names.slice(0, i).join('/'));
}

type Weights = ReadonlyMap<string, ReadonlyMap<string, number>>;

/**
 * The parts in an order that puts what imports before what it imports, with
 * as few files as can be found that import the other way: what nothing
 * imports first and what imports nothing last (Eades, Lin and Smyth), then
 * each part moved to where the fewest go against it, while that helps.
 */
function ordered(parts: readonly string[], weight: Weights): string[] {
  const left = new Set([...parts].sort(inTextOrder));
  const files = (from: string, to: string): number => weight.get(from)?.get(to) ?? 0;
  const front: string[] = [];
  const back: string[] = [];
  while (left.size > 0) {
    const known = [...left].map((part) => ({ part, out: 0, into: 0 }));
    for (const k of known) for (const other of left) { k.out += files(k.part, other); k.into += files(other, k.part); }
    const last = known.filter((k) => k.out === 0);
    const top = known.filter((k) => k.into === 0);
    const taken = last.length > 0 ? last : top.length > 0 ? top : [known.reduce((a, b) => (b.out - b.into > a.out - a.into ? b : a))];
    for (const { part } of taken) {
      if (last.length > 0) back.unshift(part);
      else front.push(part);
      left.delete(part);
    }
  }
  const order = [...front, ...back];
  for (let moved = true; moved;) {
    moved = false;
    for (const part of [...order]) {
      const at = order.indexOf(part);
      order.splice(at, 1);
      // What goes against the order with the part first of all, then as it passes each of the others
      let cost = order.reduce((n, other) => n + files(other, part), 0);
      const costs = [cost, ...order.map((other) => (cost += files(part, other) - files(other, part)))];
      const least = costs.reduce((a, b) => Math.min(a, b));
      const to = costs[at] === least ? at : costs.indexOf(least);
      order.splice(to, 0, part);
      moved ||= to !== at;
    }
  }
  return order;
}

/** The parts that can each be reached from the other along what imports what: each circle of two or more, in the order given. */
function circlesOf(parts: readonly string[], weight: Weights): string[][] {
  const reached = new Map(parts.map((from) => {
    const seen = new Set<string>();
    const queue = [from];
    for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
      for (const to of weight.get(at)?.keys() ?? []) if (!seen.has(to)) { seen.add(to); queue.push(to); }
    }
    return [from, seen];
  }));
  const taken = new Set<string>();
  return parts.flatMap((part) => {
    if (taken.has(part)) return [];
    const circle = parts.filter((other) => other === part || (reached.get(part)?.has(other) && reached.get(other)?.has(part)));
    circle.forEach((p) => taken.add(p));
    return circle.length > 1 ? [circle] : [];
  });
}

/** A map being made: which part each file is in, and which parts lie outside the folder mapped. */
interface Division {
  partOf: Map<string, string>;
  inside: string[];
  outside: Set<string>;
}

/** The parts of a folder, or of the whole; and of a folder, the parts of the whole that lie beside it. */
function division(root: Folder, scope: Folder, dirs: ReadonlySet<string>): Division {
  const own = divided(root, scope, dirs);
  const partOf = new Map([...own].flatMap(([part, paths]) => paths.map((path) => [path, part] as const)));
  const outside = new Set<string>();
  for (const [part, paths] of scope === root ? [] : divided(root, root, dirs)) {
    const others = paths.filter((path) => !partOf.has(path));
    // The part that holds the folder stands for what is beside the folder in it
    const name = others.length < paths.length && !part.endsWith('*') ? `${part}/*` : part;
    if (others.length > 0 && !own.has(name)) outside.add(name);
    for (const path of others) partOf.set(path, name);
  }
  return { partOf, inside: [...own.keys()], outside };
}

/** For each part, what it imports: by part, the files that do and what each of them imports there. */
type Imports = Map<string, Map<string, Map<string, string>>>;

function importsBetween({ partOf, outside }: Division, root: Folder, { packages, imports }: PartsInput): Imports {
  // A package imported by its name is the part its directory is in, where that is one part
  const packagePart = new Map<string, string>();
  for (const { dir, name } of packages) {
    const at = folderAt(root, dir);
    const [first, ...more] = new Set(at ? filesIn(at).map((path) => partOf.get(path)) : []);
    if (first !== undefined && more.length === 0) packagePart.set(name, first);
  }
  const by: Imports = new Map();
  for (const { from, to, package: named } of imports) {
    const a = partOf.get(from);
    const b = named ? packagePart.get(to) : partOf.get(to);
    if (a === undefined || b === undefined || a === b || (outside.has(a) && outside.has(b))) continue;
    const uses = by.get(a) ?? by.set(a, new Map()).get(a)!;
    const importing = uses.get(b) ?? uses.set(b, new Map()).get(b)!;
    // Of several, the first by name: the same whatever order they are read in
    if (!importing.has(from) || inTextOrder(to, importing.get(from)!) < 0) importing.set(from, to);
  }
  return by;
}

/** What is left of a folder: files with nothing in common but their place, so imports to and from it are no order between parts and close no circle. */
const isLeft = (part: string): boolean => part.endsWith('*');

/** The order of the parts, and the weights of the imports between those that are more than what is left of a folder. */
function placed(shown: readonly string[], by: Imports): { order: string[]; real: Weights } {
  const all = [...by].flatMap(([from, uses]) => [...uses].map(([to, importing]) => ({ from, to, files: importing.size, real: !isLeft(from) && !isLeft(to) })));
  const weights = (uses: typeof all, times: number): Weights => {
    const weight = new Map<string, Map<string, number>>();
    for (const u of uses) (weight.get(u.from) ?? weight.set(u.from, new Map()).get(u.from)!).set(u.to, u.real ? u.files * times : u.files);
    return weight;
  };
  // One file between two parts counts for more than every file to and from what is left
  const most = 1 + all.reduce((n, u) => (u.real ? n : n + u.files), 0);
  return { order: ordered(shown, weights(all, most)), real: weights(all.filter((u) => u.real), 1) };
}

/** How far each part stands from the top: under everything that imports it, in the order given. */
function layersOf(order: readonly string[], by: Imports, upward: (from: string, to: string) => boolean): Map<string, number> {
  const layer = new Map(order.map((part) => [part, 0]));
  for (const from of order) {
    for (const to of by.get(from)?.keys() ?? []) if (!upward(from, to)) layer.set(to, Math.max(layer.get(to)!, layer.get(from)! + 1));
  }
  return layer;
}

/** What each part holds: its files, lines and languages. */
function contentsOf(partOf: ReadonlyMap<string, string>, files: PartsInput['files']): Map<string, Pick<Part, 'files' | 'lines' | 'languages'>> {
  const held = new Map<string, Array<PartsInput['files'][number]>>();
  for (const f of files) addUnder(held, partOf.get(f.path) ?? '', f);
  return new Map([...held].map(([part, its]) => {
    const lines = new Map<string, number>();
    for (const f of its) lines.set(f.language, (lines.get(f.language) ?? 0) + f.lines);
    const languages = [...lines].sort((a, b) => b[1] - a[1] || inTextOrder(a[0], b[0])).map(([language]) => languageName(language));
    return [part, { files: its.length, lines: its.reduce((n, f) => n + f.lines, 0), languages }];
  }));
}

/** The map of a project, or of one folder of it. A folder that holds no source file has a map with no parts. */
export function mapOf(input: PartsInput, within: string | null = null): SystemMap {
  const { files, packages } = input;
  const unread = (input.unread ?? []).filter((path) => under(path, within ?? '')).length;
  const root = treeOf(files.map((f) => f.path));
  const scope = within === null ? root : folderAt(root, within);
  if (!scope || scope.count === 0) return { within, parts: [], uses: [], circles: [], unread };

  const divisions = division(root, scope, new Set(packages.map((p) => p.dir)));
  const { partOf, inside, outside } = divisions;
  const by = importsBetween(divisions, root, input);
  const connected = new Set([...by].flatMap(([from, uses]) => [from, ...uses.keys()]));
  const { order, real } = placed([...inside, ...[...outside].filter((part) => connected.has(part))], by);
  const place = new Map(order.map((part, i) => [part, i]));
  const upward = (from: string, to: string): boolean => place.get(from)! > place.get(to)!;
  const layer = layersOf(order, by, upward);
  const contents = contentsOf(partOf, files);
  const nameOf = new Map(packages.map((p) => [p.dir, p.name]));

  const parts = order.map((path): Part => {
    const name = nameOf.get(path);
    return {
      path, ...(name ? { package: name } : {}), ...contents.get(path)!,
      folders: isLeft(path) ? 0 : folderAt(root, path)?.folders.size ?? 0, layer: layer.get(path)!, ...(outside.has(path) ? { outside: true as const } : {}),
    };
  }).sort((a, b) => a.layer - b.layer || b.files - a.files || inTextOrder(a.path, b.path));
  const uses = order.flatMap((from) => [...(by.get(from) ?? [])].map(([to, importing]): PartUse => ({
    from, to, files: importing.size,
    by: [...importing].sort(([a], [b]) => inTextOrder(a, b)).slice(0, NAMED).map(([file, imports]) => ({ file, imports })),
    ...(upward(from, to) && !isLeft(from) && !isLeft(to) ? { against: true as const } : {}),
  }))).sort((a, b) => inTextOrder(a.from, b.from) || inTextOrder(a.to, b.to));
  return { within, parts, uses, circles: circlesOf(order, real), unread };
}

/** The part of a map that a file is in; undefined when it is in none (a test, a script, a file outside the folder mapped). */
export function partAt(map: Pick<SystemMap, 'parts'>, path: string): string | undefined {
  let found: string | undefined;
  let deepest = -1;
  for (const part of map.parts) {
    const dir = part.path.replace(/\/?\*$/, '');
    if (dir.length > deepest && under(path, dir)) [found, deepest] = [part.path, dir.length];
  }
  return found;
}

/** The files that close a circle, one line for each two parts: `events imports routes, against the order: events/a.ts imports routes/b.ts`. */
export function circleWords(map: SystemMap): string[] {
  return map.uses.flatMap(({ from, to, files, by, against }) => (against
    ? [`${from} imports ${to}, against the order: ${by.map((a) => `${a.file} imports ${a.imports}`).join('; ')}${files > by.length ? `; and ${plural(files - by.length, 'more file')}` : ''}`]
    : []));
}

/** A map in words, a part at a time from the top: what each is, and what it imports. For whoever reads text: a terminal, an agent. */
export function mapWords(map: SystemMap): Array<{ path: string; is: string; imports: string }> {
  return map.parts.map((part) => {
    const uses = map.uses.filter((u) => u.from === part.path).sort((a, b) => b.files - a.files || inTextOrder(a.to, b.to));
    return {
      path: part.path,
      is: `${plural(part.files, 'file')}, ${part.languages.join(', ')}${part.outside ? ', outside this folder' : ''}`,
      imports: uses.map((u) => `${u.to} (${counted(u.files)}${u.against ? ', against the order' : ''})`).join(', '),
    };
  });
}
