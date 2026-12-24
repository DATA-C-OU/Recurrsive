"use client";

/**
 * @module Theme choice
 *
 * Light, dark, or the same as the device: chosen in the account's menu, on
 * any page, and kept in this browser.
 */

import { useSyncExternalStore } from 'react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { chooseTheme, chosenTheme, onThemeChange, THEME_NAME, THEMES, type Theme } from '../../../../packages/brand/theme';

const ICON = { light: Sun, dark: Moon, system: Monitor } as const satisfies Record<Theme, unknown>;

/** The theme chosen in this browser; light while the page is made on the server. */
export function useTheme(): Theme {
  return useSyncExternalStore(onThemeChange, chosenTheme, () => 'light');
}

/** The themes as rows of a menu, the chosen one checked. */
export function ThemeMenu({ className }: { className: string }) {
  const theme = useTheme();
  return (
    <div role="group" aria-label="Theme" className="my-1 border-y border-line py-1">
      {THEMES.map((t) => {
        const Icon = ICON[t];
        return (
          <button key={t} type="button" role="menuitemradio" aria-checked={t === theme} onClick={() => chooseTheme(t)} className={className}>
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {THEME_NAME[t]}
            {t === theme && <Check className="ml-auto h-4 w-4 text-brand" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}
