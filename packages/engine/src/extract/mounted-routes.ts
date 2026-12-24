/**
 * Where a route answers, when the router it is registered on is given its
 * address somewhere else: `app.use('/api', users)`, `include_router(users,
 * prefix="/users")`, `register(plugin, { prefix: '/v1' })`, often in another
 * file and through several of them. Each reader says what a file registers
 * on what, and what it mounts where (`RouterFact`, `RouterMountFact`); this
 * joins them, one way for every language.
 */

import type { AddressTextFact, EndpointFact, RouterFact, RouterMountFact } from '@recurrsive/core';
import { addUnder, appendAll } from '@recurrsive/core';
import { Declared, type GivenNames } from './given-names.js';

/** What is joined. */
export interface Mounted {
  endpoints: EndpointFact[];
  routers: readonly RouterFact[];
  mounts: readonly RouterMountFact[];
  addressTexts: readonly AddressTextFact[];
}

/** One router answers under at most this many addresses here: one mounted in more places is a pattern, not a list of routes. */
const MOST_ADDRESSES = 8;
/** Mounts followed outward from one router: more is a circle, or no address anybody could read. */
const MOST_STEPS = 200;

/** A router, by its file and how the file's reader names it (`src/users.ts#users@3`). */
export type RouterId = string;

/** The routers of a project, by the names its files call them. */
export class Routers {
  /** The routers of each file, by the names that lead to them. */
  private readonly known = new Declared<RouterId>();
  /** Those a function makes and gives back, by the names that lead to the function. */
  private readonly returned = new Declared<RouterId>();
  private readonly argumentOf = new Map<RouterId, string>();
  /** Each router's own prefix, which its routes' paths already start with. */
  readonly own = new Map<RouterId, string>();
  /** Those that are the router they are mounted on: no prefix goes before their routes. */
  private readonly parents = new Set<RouterId>();

  constructor(routers: readonly RouterFact[], private readonly names: GivenNames) {
    for (const r of routers) {
      const id = `${r.loc.file}#${r.router}`;
      if (r.prefix !== undefined) this.own.set(id, r.prefix);
      if (r.isParents) this.parents.add(id);
      if (r.argument !== undefined) this.argumentOf.set(id, r.argument);
      for (const name of [r.router, ...r.known]) this.known.add(r.loc.file, name, id);
      for (const name of r.returnedBy ?? []) this.returned.add(r.loc.file, name, id);
    }
  }

  isParents(id: RouterId): boolean {
    return this.parents.has(id);
  }

  /** The routers a file means by a name (`users@3`, `users`, `routes.users`), or by a module it loads in place (`require('./users')`). */
  meant(file: string, ref: Pick<RouterMountFact, 'router' | 'loads' | 'member' | 'returned' | 'argument'>): readonly RouterId[] {
    const found = this.named(file, ref, ref.returned ? this.returned : this.known);
    // A function may be handed several: each is the argument it is handed as
    return found.some((id) => this.argumentOf.get(id) !== ref.argument) ? found.filter((id) => this.argumentOf.get(id) === ref.argument || id === `${file}#${ref.router}`) : found;
  }

  private named(file: string, ref: Pick<RouterMountFact, 'router' | 'loads' | 'member'>, known: Declared<RouterId>): readonly RouterId[] {
    if (ref.loads) return this.names.inModule(file, ref.router, known, ref.member);
    const found = this.names.findMember(file, ref.router, known);
    // One the file imports is another's, by the name it is imported under (`app@1` for the `app` its first line imports)
    return found.length > 0 || !ref.router.includes('@') ? found : this.names.findMember(file, ref.router.replace(/@\d+$/, ''), known);
  }
}

/** The texts a project keeps for its addresses, wherever they are asked for: a constant, or a setting (`settings.API_V1`, a field of the class `settings` is an object of). */
export class AddressTexts {
  private readonly texts = new Declared<string>();

  constructor(texts: readonly AddressTextFact[], private readonly names: GivenNames) {
    for (const t of texts) this.texts.add(t.loc.file, t.name, t.text);
  }

  /** The one text a name stands for where a file writes it; undefined when none, or several, are kept under it. */
  private textOf(file: string, name: string): string | undefined {
    const found = new Set(this.names.findMember(file, name, this.texts));
    return found.size === 1 ? [...found][0] : undefined;
  }

  /** A mount's prefix: as it is written, or made of texts and names whose texts are kept somewhere. */
  prefixOf(mount: RouterMountFact): string | undefined {
    if (mount.prefix !== undefined || !mount.prefixParts) return mount.prefix;
    const parts = mount.prefixParts.map((part) => (typeof part === 'string' ? part : this.textOf(mount.loc.file, part.name)));
    return parts.every((part) => part !== undefined) ? parts.join('') : undefined;
  }
}

/** The routers of Go under which a route at `/` answers at the address itself. */
const WITHOUT_SLASH: ReadonlySet<string> = new Set(['chi', 'fiber']);
/** Whether the slash a route is registered at under a router is part of its address: in Python, and with Go's routers but for two. */
const keepsItsSlash = (e: EndpointFact): boolean => e.loc.file.endsWith('.py') || (e.loc.file.endsWith('.go') && !WITHOUT_SLASH.has(e.framework));

/** An address and what is registered under it, as one path. A route at `/` answers at the address itself, but where the slash is part of it. */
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
 * What a route is answered by may be a router that a function makes
 * (`mux.Handle("/users/", http.StripPrefix("/users", users.Routes()))`): it
 * is mounted there, and what registered it is no route of its own.
 */
function mountMade(facts: Mounted, routers: Routers): RouterMountFact[] {
  const mounts: RouterMountFact[] = [];
  const isMount = (e: EndpointFact): boolean => {
    const made = e.mayMount?.find((m) => routers.meant(e.loc.file, m).length > 0);
    delete e.mayMount;
    if (made && e.router !== undefined) mounts.push({ router: made.router, onto: e.router, prefix: made.prefix, loc: e.loc });
    return made !== undefined;
  };
  const kept = facts.endpoints.filter((e) => e.mayMount === undefined || !isMount(e));
  facts.endpoints.length = 0;
  appendAll(facts.endpoints, kept);
  return mounts;
}

/** A mount that says where a router is: under which prefix (undefined when the code makes it), on which routers. */
export interface Placed { mount: RouterMountFact; prefix: string | undefined; onto: readonly RouterId[] }

/** The mounts of each router. A test mounts the routers it asks where it likes: its mounts say nothing of the product's. */
export function mountsByRouter(mounts: readonly RouterMountFact[], routers: Routers, texts: AddressTexts, isProduct: (file: string) => boolean): Map<RouterId, Placed[]> {
  const mountsOf = new Map<RouterId, Placed[]>();
  for (const mount of mounts) {
    const { file } = mount.loc;
    if (mount.unless?.some((router) => routers.meant(file, { router }).length > 0)) continue;
    const onto = routers.meant(file, { router: mount.onto });
    const prefix = texts.prefixOf(mount);
    for (const id of routers.meant(file, mount)) {
      if (isProduct(file) || !isProduct(id.slice(0, id.indexOf('#')))) addUnder(mountsOf, id, { mount, prefix: routers.isParents(id) ? '' : prefix, onto });
    }
  }
  return mountsOf;
}

/** The addresses routers answer under. */
class Addresses {
  private readonly found = new Map<RouterId, string[]>();

  constructor(private readonly mountsOf: ReadonlyMap<RouterId, readonly Placed[]>, private readonly routers: Routers) {}

  isMounted(id: RouterId): boolean {
    return this.mountsOf.has(id);
  }

  /** What a router's own routes start with, as an address. */
  ownOf(id: RouterId): string {
    return asAddress(this.routers.own.get(id) ?? '');
  }

  /** The addresses a router is mounted under, by the fewest mounts first; none for one mounted only in a circle. */
  of(id: RouterId): string[] {
    let known = this.found.get(id);
    if (!known) this.found.set(id, known = this.follow(id));
    return known;
  }

  private follow(id: RouterId): string[] {
    const all = new Set<string>();
    const steps: Array<{ at: RouterId; under: string }> = [{ at: id, under: '' }];
    for (let i = 0; i < steps.length && i < MOST_STEPS && all.size < MOST_ADDRESSES; i++) {
      const { at, under } = steps[i]!;
      const mounts = this.mountsOf.get(at);
      // Nothing mounts it: what it is made with is where it starts
      if (!mounts) all.add(`${this.ownOf(at)}${under}`);
      for (const { mount, prefix, onto } of mounts ?? []) {
        const from = `${asAddress(prefix ?? '')}${mount.replaces ? '' : this.ownOf(at)}${under}`;
        // On what nobody can say, or under a prefix the code makes, the address is known from here on
        if (prefix === undefined || onto.length === 0) all.add(from);
        else for (const next of onto) if (steps.length < MOST_STEPS) steps.push({ at: next, under: from });
      }
    }
    return [...all].slice(0, MOST_ADDRESSES);
  }
}

/**
 * Gives each route the address it answers at, in place: before its own path,
 * those its router is mounted under, from the outermost. One mounted at
 * several has the one through the fewest mounts, and the others beside it
 * ({@link EndpointFact.otherAddresses}). What a mount's prefix is when the code makes
 * it cannot be said, and the route keeps what is known from there on.
 */
export function placeMounted(facts: Mounted, names: GivenNames, isProduct: (file: string) => boolean): void {
  const routers = new Routers(facts.routers, names);
  const mounts = [...facts.mounts, ...mountMade(facts, routers)];
  if (mounts.length === 0) return;
  const addresses = new Addresses(mountsByRouter(mounts, routers, new AddressTexts(facts.addressTexts, names), isProduct), routers);
  for (const e of facts.endpoints) {
    if (e.router === undefined) continue;
    const [id] = routers.meant(e.loc.file, { router: e.router });
    if (id === undefined) continue;
    const own = addresses.ownOf(id);
    const inFile = id.startsWith(`${e.loc.file}#`);
    if (inFile && !addresses.isMounted(id)) continue;
    // Read beside its router, a route's path has the router's own prefix already, which is in the addresses too
    const path = own !== '' && inFile && e.path.startsWith(own) ? e.path.slice(own.length) : e.path;
    const [first = own, ...others] = addresses.isMounted(id) ? addresses.of(id) : [own];
    const at = (address: string): string => joined(address, path, keepsItsSlash(e));
    e.path = at(first);
    if (others.length > 0) e.otherAddresses = others.map(at);
  }
}
