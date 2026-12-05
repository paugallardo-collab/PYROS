/** RF-28 · Preferencia de tema. «Sistema» no fija atributo: manda `prefers-color-scheme` mediante `light-dark()` en
 * tokens.css. «Claro» y «Oscuro» fijan `data-theme` en <html>, que cambia `color-scheme`. */
export const THEMES = ['system', 'light', 'dark'] as const;
export type ThemePref = typeof THEMES[number];
export const THEME_KEY = 'pyros-tema';

const LABELS: Record<ThemePref, string> = {system: 'Según el sistema', light: 'Claro', dark: 'Oscuro'};
export const themeLabel = (t: ThemePref) => LABELS[t];

/** Valida lo que se lee del navegador: cualquier valor desconocido vuelve a «sistema». */
export function parseTheme(raw: string | null): ThemePref {
  return (THEMES as readonly string[]).includes(raw ?? '') ? raw as ThemePref : 'system';
}
export function nextTheme(t: ThemePref): ThemePref {
  return THEMES[(THEMES.indexOf(t) + 1) % THEMES.length];
}
export function applyTheme(root: {setAttribute(k: string, v: string): void; removeAttribute(k: string): void}, t: ThemePref) {
  if (t === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
}
