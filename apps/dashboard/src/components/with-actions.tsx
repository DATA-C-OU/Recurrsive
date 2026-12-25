"use client";

/**
 * @module With actions
 *
 * What every page has: the palette (Ctrl K, ⌘K or `/`), the list of the keys
 * that do something on the page that is open (`?`), and what can be done
 * anywhere.
 */

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { CommandPalette } from '@/components/command-palette';
import { copyText } from '@/components/copy-button';
import { Dialog } from '@/components/dialog';
import { Switch } from '@/components/switch';
import { buttonClass } from '@/components/button-class';
import { Kbd } from '@/components/kbd';
import { useTheme } from '@/components/theme-choice';
import { useActionGroups, useActionKeys, useActions, useKeysOn } from '@/hooks/useActions';
import { say } from '@/lib/said';
import { chooseTheme, THEMES, type Theme } from '../../../../packages/brand/theme';

type Open = 'palette' | 'keys' | null;

const Opener = createContext<(open: Open) => void>(() => undefined);

/** Opens the palette or the list of keys, from anywhere inside `WithActions`. */
export const useOpen = (): ((open: Open) => void) => useContext(Opener);

const noSubscription = () => () => {};

/** The key held with K, as the person's own keyboard labels it (Ctrl until the browser says). */
export function useHeldKey(): string {
  return useSyncExternalStore(
    noSubscription,
    () => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl'),
    () => 'Ctrl',
  );
}

const THEME_ACTION: Readonly<Record<Theme, string>> = { light: 'Use the light theme', dark: 'Use the dark theme', system: 'Use the same theme as the device' };

export function WithActions({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open>(null);
  const [on] = useKeysOn();
  const theme = useTheme();
  const held = useHeldKey();
  useActionKeys(on);
  useActions('anywhere', 'Anywhere', [
    { key: '/', says: `Search, go to a page, or do something (or ${held} K)`, run: () => setOpen('palette') },
    { key: '?', says: 'List the keyboard shortcuts', run: () => setOpen('keys') },
    { says: 'Copy the link to this page', run: () => void copyText(window.location.href).then((ok) => say({ text: ok ? 'Link copied.' : 'The link could not be copied: copy it from the address bar.' })) },
    ...THEMES.filter((t) => t !== theme).map((t) => ({ says: THEME_ACTION[t], run: () => chooseTheme(t) })),
  ]);

  // With a key held it is no letter a person types: it opens from a field too, and whatever is turned off
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      setOpen((now) => (now === 'palette' ? null : 'palette'));
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const close = useMemo(() => () => setOpen(null), []);
  return (
    <Opener.Provider value={setOpen}>
      {children}
      {open === 'palette' && <CommandPalette onClose={close} />}
      {open === 'keys' && <KeysDialog onClose={close} />}
    </Opener.Provider>
  );
}

function KeysDialog({ onClose }: { onClose: () => void }) {
  const groups = useActionGroups()
    .map((g) => ({ ...g, actions: g.actions.filter((a) => a.key !== undefined) }))
    .filter((g) => g.actions.length > 0);
  const [on, setOn] = useKeysOn();
  return (
    <Dialog label="Keyboard shortcuts" onClose={onClose} className="max-w-md">
      <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3">
        <h2 className="text-sm font-semibold text-ink">Keyboard shortcuts</h2>
        <Switch checked={on} onChange={setOn} label="Use keyboard shortcuts" />
      </div>
      <div className="max-h-[55vh] space-y-4 overflow-y-auto px-5 py-4">
        {groups.map((g) => (
          <section key={g.name}>
            <h3 className="mb-1 text-xs font-medium text-muted">{g.name}</h3>
            <dl className="space-y-1.5 text-sm">
              {g.actions.map((a) => (
                <div key={a.says} className="flex items-center justify-between gap-4">
                  <dt className="text-ink">{a.says}</dt>
                  <dd><Kbd always>{a.key}</Kbd></dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        {!on && <p className="text-sm text-muted">They are off in this browser: a key does nothing until they are on again.</p>}
      </div>
      <div className="border-t border-line px-5 py-3 text-right">
        <button type="button" onClick={onClose} className={buttonClass('secondary', 'sm')}>Close</button>
      </div>
    </Dialog>
  );
}
