"use client";

/**
 * @module Actions
 *
 * What can be done on the page that is open. A page says it once
 * (`useActions`), and everything that offers it reads it there: the palette
 * lists it, its single key does it, and `?` lists the keys. A key does
 * nothing while a person types, with a modifier held, or under a dialog or a
 * menu; and a person turns them all off, for a screen reader or a voice
 * control that sends letters of its own (WCAG 2.1.4).
 */

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useKept } from '@/hooks/useKept';

export interface Action {
  /** What it does, as a button would say it. */
  says: string;
  /** Its single key as the browser names it (`j`, `Enter`, `?`), for one done often. */
  key?: string | undefined;
  /** Done over and over, such as moving through a list: its key may be held, and nothing but its key offers it. */
  repeats?: boolean | undefined;
  run: () => void;
}

/** What an action is about, the widest first. Where two have the same key, the narrower one's is the key's. */
const SCOPES = ['anywhere', 'page', 'open', 'selected'] as const;
export type ActionScope = (typeof SCOPES)[number];

export interface ActionGroup {
  /** What they are about: "This opportunity", "3 selected". */
  name: string;
  scope: ActionScope;
  actions: readonly Action[];
}

const NONE: readonly ActionGroup[] = [];
let said: readonly ActionGroup[] = NONE;
let groups: readonly ActionGroup[] = NONE;
const listeners = new Set<() => void>();

/** The narrowest first. A key a narrower one has is that one's alone: what is listed is what a key does. */
function change(next: readonly ActionGroup[]): void {
  said = next;
  const taken = new Set<string>();
  const keyed = (a: Action): Action => {
    if (a.key === undefined) return a;
    if (taken.has(a.key)) return { ...a, key: undefined };
    taken.add(a.key);
    return a;
  };
  // Parts of a page that speak of the same thing are one group
  const joined: ActionGroup[] = [];
  for (const g of next) {
    const same = joined.findIndex((j) => j.scope === g.scope && j.name === g.name);
    if (same < 0) joined.push(g);
    else joined[same] = { ...g, actions: [...joined[same]!.actions, ...g.actions] };
  }
  groups = joined
    .toSorted((a, b) => SCOPES.indexOf(b.scope) - SCOPES.indexOf(a.scope))
    .map((g) => ({ ...g, actions: g.actions.map(keyed) }));
  for (const listener of [...listeners]) listener();
}

/** What can be done on this page now, by what it is about. */
export function useActionGroups(): readonly ActionGroup[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => groups,
    () => NONE,
  );
}

/** Whether single keys act, and the way to change it; kept in this browser. */
export function useKeysOn(): [boolean, (on: boolean) => void] {
  const [kept, keep] = useKept('shortcuts', ['on', 'off']);
  return [kept === 'on', (on) => keep(on ? 'on' : 'off')];
}

/** Say what can be done while this is on the page. What cannot be done now is left out by not giving it. */
export function useActions(scope: ActionScope, name: string, actions: readonly Action[]): void {
  // The list changes when what it says does, not each time a page draws; what one runs is always the latest
  const latest = useRef(actions);
  // Said as the page is drawn, not a moment after: a key pressed the instant its list shows does what the list says
  useLayoutEffect(() => {
    latest.current = actions;
  });
  const words = JSON.stringify(actions.map((a) => [a.says, a.key ?? null, a.repeats === true]));
  useLayoutEffect(() => {
    const named: ReadonlyArray<[string, string | null, boolean]> = JSON.parse(words);
    if (named.length === 0) return;
    const group: ActionGroup = {
      name,
      scope,
      actions: named.map(([says, key, repeats]) => ({ says, key: key ?? undefined, repeats, run: () => latest.current.find((a) => a.says === says)?.run() })),
    };
    change([...said, group]);
    return () => change(said.filter((g) => g !== group));
  }, [scope, name, words]);
}

/** Whether a key pressed there is text, or belongs to what is open over the page. */
function belongsElsewhere(target: EventTarget | null): boolean {
  if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input:not([type="checkbox"]), textarea, select'))) return true;
  return document.querySelector('[role="dialog"], [role="menu"]') !== null;
}

/** The one listener for single keys: mounted once, for every page. */
export function useActionKeys(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || belongsElsewhere(e.target)) return;
      // Enter and Space already press what has the focus
      if (e.key === 'Enter' && e.target instanceof HTMLElement && e.target.closest('a, button, summary, input')) return;
      const found = groups.flatMap((g) => g.actions).find((a) => a.key === e.key);
      if (!found) return;
      e.preventDefault();
      // Held, a key acts once unless it is one to go on with
      if (!e.repeat || found.repeats) found.run();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [on]);
}
