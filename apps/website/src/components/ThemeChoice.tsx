'use client';

import { useSyncExternalStore } from 'react';
import { chooseTheme, chosenTheme, onThemeChange, THEME_NAME, THEMES } from '../../../../packages/brand/theme';

/** Light, dark, or as the device: the choice is kept in this browser and sent nowhere. */
export function ThemeChoice() {
  const theme = useSyncExternalStore(onThemeChange, chosenTheme, () => 'light');
  return (
    <fieldset className="theme-choice">
      <legend>Theme</legend>
      {THEMES.map((t) => (
        <label key={t}>
          <input type="radio" name="theme" value={t} checked={t === theme} onChange={() => chooseTheme(t)} />
          <span>{THEME_NAME[t]}</span>
        </label>
      ))}
    </fieldset>
  );
}
