"use client";

/**
 * @module Shortcuts help
 *
 * The keys that do something on the page that is open, listed by `?` or from
 * the account's menu, and the switch that turns them off.
 */

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { Dialog } from '@/components/dialog';
import { Switch } from '@/components/switch';
import { buttonClass } from '@/components/button-class';
import { useShortcutGroups, useShortcutKeys, useShortcuts, useShortcutsOn } from '@/lib/shortcuts';

const OpenList = createContext<() => void>(() => undefined);

/** Opens the list of keys, from anywhere inside `WithShortcuts`. */
export const useOpenShortcuts = (): (() => void) => useContext(OpenList);

/** Listen for the keys, and list them when asked. */
export function WithShortcuts({ children }: { children: ReactNode }) {
  const [listed, setListed] = useState(false);
  const [on] = useShortcutsOn();
  const open = useCallback(() => setListed(true), []);
  useShortcutKeys(on);
  useShortcuts('anywhere', 'Anywhere', [{ key: '?', says: 'List these keys', run: open }]);
  return (
    <OpenList.Provider value={open}>
      {children}
      {listed && <ShortcutsDialog onClose={() => setListed(false)} />}
    </OpenList.Provider>
  );
}

function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const groups = useShortcutGroups();
  const [on, setOn] = useShortcutsOn();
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
              {g.shortcuts.map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-4">
                  <dt className="text-ink">{s.says}</dt>
                  <dd><kbd className="rounded border border-edge bg-raised px-1.5 py-0.5 font-sans text-xs text-ink">{s.key}</kbd></dd>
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
