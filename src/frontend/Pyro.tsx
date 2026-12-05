/** RF-29 · Pyro, llama astronauta en diseño plano. Ofrece la burbuja de cada pantalla una sola vez; al pulsarlo se
 * vuelve a ver la ayuda de la pantalla actual. Voz apagada por defecto. Nunca cubre la pantalla ni atrapa el foco. */
import { useEffect, useRef, useState } from 'react';
import { markSeen, nextTip, speakTip, tipFor, type PyroContext, type PyroPrefs, type Tip } from './viewmodels/pyro.logic';

export function PyroFigure() {
  return <svg className="pyro-figure" aria-hidden="true" viewBox="0 0 64 72" width="56" height="63">
    <ellipse className="pyro-suit" cx="32" cy="64" rx="15" ry="7"/>
    <rect className="pyro-suit" x="16" y="51" width="32" height="9" rx="4.5"/>
    <line className="pyro-ring" x1="45" y1="9" x2="50" y2="3"/><circle className="pyro-antenna" cx="51" cy="2.5" r="2.2"/>
    <g className="pyro-flame">
      <path className="pyro-outer" d="M32 12C38 20 44 26 44 35C44 42 38.6 47 32 47C25.4 47 20 42 20 35C20 29 24 26 26 21C27 25 29 27 30 27C29 22 30 17 32 12Z"/>
      <path className="pyro-core" d="M32 26C35 30 38 33 38 37.5C38 41 35.3 43.5 32 43.5C28.7 43.5 26 41 26 37.5C26 34 29 31 32 26Z"/>
      <ellipse className="pyro-eye" cx="29.2" cy="36.5" rx="1.4" ry="2"/><ellipse className="pyro-eye" cx="34.8" cy="36.5" rx="1.4" ry="2"/>
      <path className="pyro-smile" d="M29.6 40.2Q32 42.2 34.4 40.2"/>
    </g>
    <circle className="pyro-glass" cx="32" cy="31" r="24"/>
    <path className="pyro-shine" d="M17 24a16 16 0 0 1 9-10"/>
  </svg>;
}

const voice = () => typeof window === 'undefined' ? undefined : window.speechSynthesis;
const Utter = () => typeof window === 'undefined' ? undefined : window.SpeechSynthesisUtterance;
// Activación de usuario del navegador: speakTip no lee una burbuja automática antes del primer gesto.
const activated = () => typeof navigator === 'undefined' || (navigator.userActivation?.hasBeenActive ?? true);

export function Pyro({context, prefs, update}: {context: PyroContext; prefs: PyroPrefs; update: (f: (p: PyroPrefs) => PyroPrefs) => void}) {
  const [tip, setTip] = useState<Tip | null>(null);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  // Al cambiar de pantalla se cierra la burbuja anterior y, si la de esta pantalla no se ha visto, se ofrece una vez.
  useEffect(() => {
    voice()?.cancel();
    const next = nextTip(context, prefsRef.current);
    setTip(next);
    if (next) { update(p => markSeen(p, next.id)); speakTip(next, prefsRef.current, voice(), Utter(), activated()); }
  }, [context, update]);
  if (prefs.hidden) return null;
  const close = () => { voice()?.cancel(); setTip(null); };
  const toggle = () => { if (tip) { close(); return; } const t = tipFor(context); setTip(t); if (t) speakTip(t, prefs, voice(), Utter()); };
  // Región viva persistente: existe antes de que cambie el texto, así el lector de pantalla anuncia cada burbuja.
  return <aside className={'pyro' + (prefs.still ? ' is-still' : '') + (tip ? ' is-talking' : '')} aria-label="Pyro, ayudante">
    <p className="sr" aria-live="polite">{tip?.text ?? ''}</p>
    {tip && <div className="pyro-bubble" id="pyro-bubble">
      <p>{tip.text}</p>
      <div className="pyro-actions">
        <button className="btn primary" onClick={close}>Entendido</button>
        <button className="btn quiet" aria-pressed={prefs.voice} onClick={() => { if (prefs.voice) voice()?.cancel(); else speakTip(tip, {...prefs, voice: true}, voice(), Utter()); update(p => ({...p, voice: !p.voice})); }}>{prefs.voice ? 'Silenciar' : 'Leer en voz alta'}</button>
        <button className="btn quiet" aria-pressed={prefs.still} onClick={() => update(p => ({...p, still: !p.still}))}>Sin animación</button>
        <button className="text-link" onClick={() => { close(); update(p => ({...p, hidden: true})); }}>Ocultar a Pyro</button>
      </div>
    </div>}
    <button className="pyro-button" aria-expanded={!!tip} aria-controls={tip ? 'pyro-bubble' : undefined} aria-label={tip ? 'Cerrar la ayuda de Pyro' : 'Pyro: ver la ayuda de esta pantalla'} onClick={toggle}><PyroFigure/></button>
  </aside>;
}
