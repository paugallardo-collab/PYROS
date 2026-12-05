/** RF-28 y RF-29 · Preferencias locales: tema y Pyro. Se guardan en localStorage y se validan al leerlas; si el
 * navegador bloquea el almacenamiento, la app sigue funcionando con los valores por defecto. */
import { useCallback, useState } from 'react';
import { THEME_KEY, applyTheme, parseTheme, type ThemePref } from './theme.logic';
import { PYRO_KEY, parsePrefs, serializePrefs, type PyroPrefs } from './pyro.logic';

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* almacenamiento bloqueado: solo esta sesión */ } };

/** Aplica el tema guardado antes del primer render para evitar un destello del tema contrario. */
export function applyStoredTheme() { applyTheme(document.documentElement, parseTheme(read(THEME_KEY))); }

export function useTheme() {
  const [theme, setThemeState] = useState<ThemePref>(() => parseTheme(read(THEME_KEY)));
  const setTheme = useCallback((t: ThemePref) => { setThemeState(t); write(THEME_KEY, t); applyTheme(document.documentElement, t); }, []);
  return {theme, setTheme};
}

export function usePyroPrefs() {
  const [prefs, setPrefs] = useState<PyroPrefs>(() => parsePrefs(read(PYRO_KEY)));
  const update = useCallback((change: (p: PyroPrefs) => PyroPrefs) => setPrefs(p => { const n = change(p); if (n !== p) write(PYRO_KEY, serializePrefs(n)); return n; }), []);
  return {prefs, update};
}
