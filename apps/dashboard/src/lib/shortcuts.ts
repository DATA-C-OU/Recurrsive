"use client";

/**
 * @module Shortcuts
 *
 * What a single key does on the page that is open. A page says its keys once
 * (`useShortcuts`); one listener runs them and `?` lists them. A key does
 * nothing while a person types, with a modifier held, or under a dialog or a
 * menu; and a person turns them all off, for a screen reader or a voice
 * control that sends letters of its own (WCAG 2.1.4).
 */

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useKept } from '@/hooks/useKept';

export interface Shortcut {
  /** The key as the browser names it: `j`, `Enter`, `?`. */
  key: string;
  /** What it does, for the list. */
  says: string;
  run: () => void;
}

/** What a key is about, the widest first. Where two say the same key, the narrower one's is the key's. */
const SCOPES = ['anywhere', 'page', 'open', 'selected'] as const;
export type ShortcutScope = (typeof SCOPES)[number];

interface Group {
  name: string;
  scope: ShortcutScope;
  shortcuts: readonly Shortcut[];
}

let said: readonly Group[] = [];
let groups: readonly Group[] = [];
const listeners = new Set<() => void>();
const NONE: readonly Group[] = [];

/** The narrowest first, and in each only the keys no narrower one has: what is listed is what a key does. */
function change(next: readonly Group[]): void {
  said = next;
  const taken = new Set<string>();
  groups = next
    .toSorted((a, b) => SCOPES.indexOf(b.scope) - SCOPES.indexOf(a.scope))
    .map((g) => ({ ...g, shortcuts: g.shortcuts.filter((s) => !taken.has(s.key) && taken.add(s.key)) }))
    .filter((g) => g.shortcuts.length > 0);
  for (const listener of [...listeners]) listener();
}

/** The keys that do something on this page now, by what they are about. */
export function useShortcutGroups(): readonly Group[] {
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
export function useShortcutsOn(): [boolean, (on: boolean) => void] {
  const [kept, keep] = useKept('shortcuts', ['on', 'off']);
  return [kept === 'on', (on) => keep(on ? 'on' : 'off')];
}

/** Say what keys do while this is on the page. One that does nothing now is left out by not giving it. */
export function useShortcuts(scope: ShortcutScope, name: string, shortcuts: readonly Shortcut[]): void {
  // The list changes when the keys do, not each time a page draws; what a key runs is always the latest
  const latest = useRef(shortcuts);
  useEffect(() => {
    latest.current = shortcuts;
  });
  const keys = JSON.stringify(shortcuts.map((s) => [s.key, s.says]));
  useEffect(() => {
    const named: ReadonlyArray<[string, string]> = JSON.parse(keys);
    if (named.length === 0) return;
    const group: Group = { name, scope, shortcuts: named.map(([key, says]) => ({ key, says, run: () => latest.current.find((s) => s.key === key)?.run() })) };
    change([...said, group]);
    return () => change(said.filter((g) => g !== group));
  }, [scope, name, keys]);
}

/** Whether a key pressed there is text, or belongs to what is open over the page. */
function belongsElsewhere(target: EventTarget | null): boolean {
  if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input:not([type="checkbox"]), textarea, select'))) return true;
  return document.querySelector('[role="dialog"], [role="menu"]') !== null;
}

/** The one listener: mounted once, for every page. */
export function useShortcutKeys(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat && e.key !== 'j' && e.key !== 'k' || belongsElsewhere(e.target)) return;
      // Enter and Space already press what has the focus
      if (e.key === 'Enter' && e.target instanceof HTMLElement && e.target.closest('a, button, summary, input')) return;
      const found = groups.flatMap((g) => g.shortcuts).find((s) => s.key === e.key);
      if (!found) return;
      e.preventDefault();
      found.run();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [on]);
}
