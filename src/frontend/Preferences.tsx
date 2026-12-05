/** RF-28 y RF-29 · Panel de preferencias (popover nativo: se cierra con Escape o al pulsar fuera). Reúne el tema y
 * la vuelta de Pyro cuando se ha ocultado. */
import { THEMES, themeLabel, type ThemePref } from './viewmodels/theme.logic';
import type { PyroPrefs } from './viewmodels/pyro.logic';

export function Preferences({theme, setTheme, prefs, update}: {theme: ThemePref; setTheme: (t: ThemePref) => void; prefs: PyroPrefs; update: (f: (p: PyroPrefs) => PyroPrefs) => void}) {
  return <div id="preferencias" popover="auto" className="prefs-pop" role="dialog" aria-labelledby="prefs-title">
    <h2 id="prefs-title">Preferencias</h2>
    <fieldset><legend>Tema</legend>
      {THEMES.map(t => <label key={t} className="check"><input type="radio" name="tema" checked={theme === t} onChange={() => setTheme(t)}/>{themeLabel(t)}</label>)}
    </fieldset>
    <fieldset><legend>Pyro</legend>
      <label className="check"><input type="checkbox" checked={!prefs.hidden} onChange={e => update(p => ({...p, hidden: !e.target.checked}))}/>Mostrar a Pyro</label>
      <label className="check"><input type="checkbox" checked={prefs.voice} onChange={e => update(p => ({...p, voice: e.target.checked}))}/>Leer sus burbujas en voz alta</label>
      <label className="check"><input type="checkbox" checked={prefs.still} onChange={e => update(p => ({...p, still: e.target.checked}))}/>Sin animación</label>
    </fieldset>
    <p className="body-note">Se guardan solo en este navegador.</p>
  </div>;
}
