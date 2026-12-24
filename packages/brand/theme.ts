/**
 * Light, dark, or what the device says: a person's choice, kept in their
 * browser and nowhere else. Light until they choose. The website and the
 * product share this; tokens.css says what each name of a color is in each.
 */

export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];

/** What each is called where it is chosen. */
export const THEME_NAME: Readonly<Record<Theme, string>> = { light: 'Light', dark: 'Dark', system: 'Same as device' };

const KEY = 'recurrsive-theme';
const CHANGED = 'recurrsive-theme-changed';

/**
 * Written into the page before anything is drawn, so that a dark page is
 * never seen light first. It does what {@link chosenTheme} and `apply` do,
 * in the least the browser has to read.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('${KEY}');if(t==='dark'||t==='system')document.documentElement.dataset.theme=t}catch(e){}`;

/** What was chosen in a browser that keeps nothing (a private window, a policy): it holds until the page is left. */
let held: Theme | undefined;

/** The theme this browser's owner chose. */
export function chosenTheme(): Theme {
  if (held) return held;
  try {
    const kept = localStorage.getItem(KEY);
    return THEMES.find((t) => t === kept) ?? 'light';
  } catch {
    return 'light';
  }
}

/** Draw the page in the theme chosen, and the browser's own bar around it. */
function apply(): void {
  const theme = chosenTheme();
  if (theme === 'light') delete document.documentElement.dataset['theme'];
  else document.documentElement.dataset['theme'] = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.body).backgroundColor);
}

/** Choose a theme: every open page of this site is drawn in it at once. */
export function chooseTheme(theme: Theme): void {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    held = theme;
  }
  dispatchEvent(new Event(CHANGED));
}

/** Be told when the theme changes, here or in another tab. The page follows it for as long as somebody listens. */
export function onThemeChange(listener: () => void): () => void {
  const device = matchMedia('(prefers-color-scheme: dark)');
  const changed = (): void => {
    apply();
    listener();
  };
  const elsewhere = (e: StorageEvent): void => {
    if (e.key === KEY || e.key === null) changed();
  };
  addEventListener(CHANGED, changed);
  addEventListener('storage', elsewhere);
  device.addEventListener('change', changed);
  apply();
  return () => {
    removeEventListener(CHANGED, changed);
    removeEventListener('storage', elsewhere);
    device.removeEventListener('change', changed);
  };
}
