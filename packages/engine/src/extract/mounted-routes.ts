/**
 * Where a route answers, when the router it is registered on is given its
 * address somewhere else: `app.use('/api', users)`, `include_router(users,
 * prefix="/users")`, `register(plugin, { prefix: '/v1' })`, often in another
 * file and through several of them. Each reader says what a file registers
 * on what, and what it mounts where (`RouterFact`, `RouterMountFact`); this
 * joins them, one way for every language.
 */

import type { EndpointFact, ExportFact, ImportFact, RouterFact, RouterMountFact } from '@recurrsive/core';
import { addUnder } from '@recurrsive/core';

/** What is joined. */
export interface Mounted {
  endpoints: EndpointFact[];
  routers: readonly RouterFact[];
  mounts: readonly RouterMountFact[];
  imports: readonly ImportFact[];
  exports: readonly ExportFact[];
}

/** One router answers under at most this many addresses here: one mounted in more places is a pattern, not a list of routes. */
const MOST_ADDRESSES = 8;
/** Mounts followed outward from one router: more is a circle, or no address anybody could read. */
const MOST_STEPS = 200;

/** A router, by its file and how the file's reader names it (`src/users.ts#users@3`). */
type RouterId = string;

class Routers {
  /** The routers of each file, by the names that lead to them. */
  private readonly known = new Map<string, Map<string, RouterId[]>>();
  /** Each router's own prefix, which its routes' paths already start with. */
  readonly own = new Map<RouterId, string>();
  private readonly bindings = new Map<string, Map<string, { imp: ImportFact; exported: string }>>();
  private readonly passed = new Map<string, Array<{ as: string; name: string; from: string }>>();
  private readonly exported = new Map<string, Map<string, string>>();
  private readonly loaded = new Map<string, string>();

  constructor({ routers, imports, exports }: Mounted) {
    for (const r of routers) {
      const id = `${r.loc.file}#${r.router}`;
      if (r.prefix !== undefined) this.own.set(id, r.prefix);
      const names = this.known.get(r.loc.file) ?? new Map<string, RouterId[]>();
      this.known.set(r.loc.file, names);
      for (const name of [r.router, ...r.known]) addUnder(names, name, id);
    }
    for (const imp of imports) {
      if (!imp.resolved || imp.typeOnly) continue;
      this.loaded.set(`${imp.file}\0${imp.specifier}`, imp.resolved);
      for (const [as, name] of Object.entries(imp.reexport ?? {})) addUnder(this.passed, imp.file, { as, name, from: imp.resolved });
      if (!imp.bindings) continue;
      const own = this.bindings.get(imp.file) ?? new Map();
      this.bindings.set(imp.file, own);
      for (const [local, exported] of Object.entries(imp.bindings)) own.set(local, { imp, exported });
    }
    for (const e of exports) {
      const names = this.exported.get(e.file) ?? new Map<string, string>();
      this.exported.set(e.file, names);
      names.set(e.name, e.local ?? e.name);
    }
  }

  /** The routers a file means by a name (`users@3`, `users`, `routes.users`), or by a module it loads in place (`require('./users')`). */
  meant(file: string, ref: Pick<RouterMountFact, 'router' | 'loads'>, seen = new Set<string>()): RouterId[] {
    if (ref.loads) {
      const target = this.loaded.get(`${file}\0${ref.router}`);
      return target === undefined ? [] : this.given(target, '*', seen);
    }
    const key = `${file}\0${ref.router}`;
    if (seen.has(key)) return [];
    seen.add(key);
    const own = this.known.get(file)?.get(ref.router);
    if (own) return own;
    const [root = '', ...rest] = ref.router.split('.');
    const binding = this.bindings.get(file)?.get(root);
    if (!binding) return [];
    const target = binding.imp.resolved!;
    if (binding.exported !== '*') return rest.length === 0 ? this.given(target, binding.exported, seen) : [];
    // A module kept whole: one name of it, or what it is itself (`const users = require('./users')`)
    return rest.length === 0 ? this.given(target, '*', seen) : this.given(target, rest.join('.'), seen);
  }

  /** The routers a module gives under a name, through what it passes on from others. */
  private given(file: string, name: string, seen: Set<string>): RouterId[] {
    // Two modules may pass each other on
    const asked = `${file}\0${name}\0given`;
    if (seen.has(asked)) return [];
    seen.add(asked);
    const whole = name === '*' || name === 'default';
    const own = this.known.get(file)?.get(name) ?? (whole ? this.known.get(file)?.get(name === '*' ? 'default' : '*') : undefined);
    if (own) return own;
    const local = this.exported.get(file)?.get(name === '*' ? 'default' : name);
    if (local !== undefined && local !== name) return this.meant(file, { router: local }, seen);
    const through = (this.passed.get(file) ?? []).flatMap((p) => (p.as === name ? this.given(p.from, p.name, seen) : p.as === '*' && !whole ? this.given(p.from, name, seen) : []));
    // Python gives whatever a module imports, too
    return through.length > 0 || whole ? through : this.meant(file, { router: name }, seen);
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
  const routers = new Routers(facts);
  const mountsOf = new Map<RouterId, Array<{ mount: RouterMountFact; onto: RouterId[] }>>();
  for (const mount of facts.mounts) {
    const { file } = mount.loc;
    const onto = routers.meant(file, { router: mount.onto });
    for (const id of routers.meant(file, mount)) {
      if (isProduct(file) || !isProduct(id.slice(0, id.indexOf('#')))) addUnder(mountsOf, id, { mount, onto });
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
      for (const { mount, onto } of mounts ?? []) {
        const from = `${asAddress(mount.prefix ?? '')}${mount.replaces ? '' : ownOf(at)}${under}`;
        // On what nobody can say, or under a prefix the code makes, the address is known from here on
        if (mount.prefix === undefined || onto.length === 0) all.add(from);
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
