/**
 * Where a route answers, when the router it is registered on is given its
 * address somewhere else: `app.use('/api', users)`, `include_router(users,
 * prefix="/users")`, `register(plugin, { prefix: '/v1' })`, often in another
 * file and through several of them. Each reader says what a file registers
 * on what, and what it mounts where (`RouterFact`, `RouterMountFact`); this
 * joins them, one way for every language.
 */

import type { AddressTextFact, EndpointFact, ExportFact, ImportFact, ModuleObjectFact, RouterFact, RouterMountFact } from '@recurrsive/core';
import { addUnder } from '@recurrsive/core';
import { GivenNames, type Declares } from './given-names.js';

/** What is joined. */
export interface Mounted {
  endpoints: EndpointFact[];
  routers: readonly RouterFact[];
  mounts: readonly RouterMountFact[];
  imports: readonly ImportFact[];
  exports: readonly ExportFact[];
  addressTexts: readonly AddressTextFact[];
  objects: readonly ModuleObjectFact[];
}

/** One router answers under at most this many addresses here: one mounted in more places is a pattern, not a list of routes. */
const MOST_ADDRESSES = 8;
/** Mounts followed outward from one router: more is a circle, or no address anybody could read. */
const MOST_STEPS = 200;

/** A router, by its file and how the file's reader names it (`src/users.ts#users@3`). */
type RouterId = string;

/** What each name of a file's top level is an object of. */
type Objects = Declares<{ file: string; of: string }>;

class Routers {
  /** The routers of each file, by the names that lead to them. */
  private readonly known = new Map<string, Map<string, RouterId[]>>();
  /** Each router's own prefix, which its routes' paths already start with. */
  readonly own = new Map<RouterId, string>();
  private readonly declares: Declares<RouterId> = (file, name) => this.known.get(file)?.get(name);

  constructor(routers: readonly RouterFact[], private readonly names: GivenNames, private readonly objects: Objects) {
    for (const r of routers) {
      const id = `${r.loc.file}#${r.router}`;
      if (r.prefix !== undefined) this.own.set(id, r.prefix);
      const names = this.known.get(r.loc.file) ?? new Map<string, RouterId[]>();
      this.known.set(r.loc.file, names);
      for (const name of [r.router, ...r.known]) addUnder(names, name, id);
    }
  }

  /** The routers a file means by a name (`users@3`, `users`, `routes.users`), or by a module it loads in place (`require('./users')`). */
  meant(file: string, ref: Pick<RouterMountFact, 'router' | 'loads'>): readonly RouterId[] {
    return ref.loads ? this.names.inModule(file, ref.router, this.declares) : this.names.findMember(file, ref.router, this.declares, this.objects);
  }
}

/** The texts a project keeps for its addresses, wherever they are asked for: a constant, or a setting (`settings.API_V1`, a field of the class `settings` is an object of). */
class AddressTexts {
  private readonly texts = new Map<string, string[]>();

  constructor(texts: readonly AddressTextFact[], private readonly names: GivenNames, private readonly objects: Objects) {
    for (const t of texts) addUnder(this.texts, `${t.loc.file}\0${t.name}`, t.text);
  }

  /** The one text a name stands for where a file writes it; undefined when none, or several, are kept under it. */
  private textOf(file: string, name: string): string | undefined {
    const found = new Set(this.names.findMember(file, name, (at, asked) => this.texts.get(`${at}\0${asked}`), this.objects));
    return found.size === 1 ? [...found][0] : undefined;
  }

  /** A mount's prefix: as it is written, or made of texts and names whose texts are kept somewhere. */
  prefixOf(mount: RouterMountFact): string | undefined {
    if (mount.prefix !== undefined || !mount.prefixParts) return mount.prefix;
    const parts = mount.prefixParts.map((part) => (typeof part === 'string' ? part : this.textOf(mount.loc.file, part.name)));
    return parts.every((part) => part !== undefined) ? parts.join('') : undefined;
  }
}

/** An address and what is registered under it, as one path. A route at `/` answers at the address itself, but in Python, where the slash is part of it. */
function joined(address: string, path: string, keepsSlash: boolean): string {
  if (address === '') return path;
  if (path === '' || (path === '/' && !keepsSlash)) return address;
  return `${address}${path.startsWith('/') ? '' : '/'}${path}`;
}

/** An address as it is written before a path: one slash first, none last. */
const asAddress = (prefix: string): string => {
  const inner = prefix.replace(/^\/+|\/+$/g, '');
  return inner === '' ? '' : `/${inner}`;
};

/**
 * Gives each route the address it answers at, in place: before its own path,
 * those its router is mounted under, from the outermost. One mounted at
 * several has the one through the fewest mounts, and the others beside it
 * ({@link EndpointFact.otherAddresses}). What a mount's prefix is when the code makes
 * it cannot be said, and the route keeps what is known from there on.
 *
 * @param isProduct - A test mounts the routers it asks where it likes: its mounts say nothing of the product's.
 */
export function placeMounted(facts: Mounted, isProduct: (file: string) => boolean): void {
  if (facts.mounts.length === 0) return;
  const names = new GivenNames(facts.imports, facts.exports);
  const kept = new Map<string, Array<{ file: string; of: string }>>();
  for (const o of facts.objects) addUnder(kept, `${o.loc.file}\0${o.name}`, { file: o.loc.file, of: o.of });
  const objects: Objects = (file, name) => kept.get(`${file}\0${name}`);
  const routers = new Routers(facts.routers, names, objects);
  const texts = new AddressTexts(facts.addressTexts, names, objects);
  const mountsOf = new Map<RouterId, Array<{ mount: RouterMountFact; prefix: string | undefined; onto: readonly RouterId[] }>>();
  for (const mount of facts.mounts) {
    const { file } = mount.loc;
    const onto = routers.meant(file, { router: mount.onto });
    const prefix = texts.prefixOf(mount);
    for (const id of routers.meant(file, mount)) {
      if (isProduct(file) || !isProduct(id.slice(0, id.indexOf('#')))) addUnder(mountsOf, id, { mount, prefix, onto });
    }
  }
  const found = new Map<RouterId, string[]>();
  const ownOf = (id: RouterId): string => asAddress(routers.own.get(id) ?? '');
  /** The addresses a router is mounted under, by the fewest mounts first; none for one mounted only in a circle. */
  const addressesOf = (id: RouterId): string[] => {
    const known = found.get(id);
    if (known) return known;
    const all = new Set<string>();
    const steps: Array<{ at: RouterId; under: string }> = [{ at: id, under: '' }];
    for (let i = 0; i < steps.length && i < MOST_STEPS && all.size < MOST_ADDRESSES; i++) {
      const { at, under } = steps[i]!;
      const mounts = mountsOf.get(at);
      // Nothing mounts it: what it is made with is where it starts
      if (!mounts) all.add(`${ownOf(at)}${under}`);
      for (const { mount, prefix, onto } of mounts ?? []) {
        const from = `${asAddress(prefix ?? '')}${mount.replaces ? '' : ownOf(at)}${under}`;
        // On what nobody can say, or under a prefix the code makes, the address is known from here on
        if (prefix === undefined || onto.length === 0) all.add(from);
        else for (const next of onto) if (steps.length < MOST_STEPS) steps.push({ at: next, under: from });
      }
    }
    const addresses = [...all].slice(0, MOST_ADDRESSES);
    found.set(id, addresses);
    return addresses;
  };
  for (const e of facts.endpoints) {
    if (e.router === undefined) continue;
    const [id] = routers.meant(e.loc.file, { router: e.router });
    if (id === undefined) continue;
    const own = ownOf(id);
    const inFile = id.startsWith(`${e.loc.file}#`);
    if (inFile && !mountsOf.has(id)) continue;
    // Read beside its router, a route's path has the router's own prefix already, which is in the addresses too
    const path = own !== '' && inFile && e.path.startsWith(own) ? e.path.slice(own.length) : e.path;
    const [first = own, ...others] = mountsOf.has(id) ? addressesOf(id) : [own];
    const at = (address: string): string => joined(address, path, e.loc.file.endsWith('.py'));
    e.path = at(first);
    if (others.length > 0) e.otherAddresses = others.map(at);
  }
}
