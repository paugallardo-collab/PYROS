import { useEffect, useRef, useState, type RefObject } from 'react';
import { DEFAULT_CONDITIONS, gravity, samplePair, STEPS_PER_SECOND, type Conditions, type Environment, type FramePair } from '../../sim-engine/model';
import { parseSnapshot, SNAPSHOT_KEY } from './simulation.logic';

type Numeric = keyof Omit<Conditions, 'fuel'>;
export const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Pide fotogramas al Web Worker (o al motor en el hilo principal si el worker falla) con un reloj común. */
function useFrames(c: Conditions, a: Environment, b: Environment, running: boolean, speed: number, clock: RefObject<number>, epoch: number) {
  const [pair, setPair] = useState<FramePair>(() => samplePair(c, gravity[a], gravity[b], clock.current));
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    let worker: Worker | undefined;
    const render = (frame: FramePair) => {
      if (!alive) return;
      clock.current = frame.tick; setPair(frame);
      if (running) timer = setTimeout(() => request(frame.tick + 1), 1000 / STEPS_PER_SECOND / speed);
    };
    function request(tick: number) {
      if (!alive) return;
      if (worker) worker.postMessage({conditions: c, left: gravity[a], right: gravity[b], tick});
      else render(samplePair(c, gravity[a], gravity[b], tick));
    }
    try {
      worker = new Worker(new URL('../../sim-engine/engine.worker.ts', import.meta.url), {type: 'module'});
      worker.onmessage = (event: MessageEvent<FramePair>) => render(event.data);
      worker.onerror = () => { worker?.terminate(); worker = undefined; request(clock.current); };
    } catch { worker = undefined; }
    request(clock.current);
    return () => { alive = false; clearTimeout(timer); worker?.terminate(); };
  }, [c, a, b, running, speed, clock, epoch]);
  return pair;
}

/** ViewModel del Simulation Lab: hipótesis del jurado, reloj, cámaras, condiciones y sesión guardada. */
export function useSimulation(jury: boolean) {
  const [choice, setChoice] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(!jury);
  // Con «reducir movimiento» la exploración arranca en pausa; el usuario la inicia con Reanudar o Espacio.
  const [running, setRunning] = useState(() => !jury && !prefersReducedMotion());
  const [left, setLeft] = useState<Environment>('earth');
  const [right, setRight] = useState<Environment>('space');
  const [conditions, setConditions] = useState<Conditions>({...DEFAULT_CONDITIONS});
  const [speed, setSpeed] = useState(1);
  const [epoch, setEpoch] = useState(0);
  const [notice, setNotice] = useState('');
  const clock = useRef(jury ? 0 : 4 * STEPS_PER_SECOND);
  const pair = useFrames(conditions, left, right, running && revealed, speed, clock, epoch);

  const restart = () => { clock.current = 0; setEpoch(e => e + 1); };
  const reset = () => { restart(); setRunning(false); };
  const reveal = () => { restart(); setRevealed(true); setRunning(true); };
  const retry = () => { reset(); setRevealed(false); setChoice(null); };
  const toggle = () => setRunning(x => !x);
  const update = (key: Numeric, value: number) => setConditions(c => ({...c, [key]: value}));
  const setFuel = (fuel: Conditions['fuel']) => setConditions(c => ({...c, fuel}));

  useEffect(() => {
    if (!revealed) return;
    function shortcuts(e: KeyboardEvent) {
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || e.repeat ||
        (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,button,a,summary,[contenteditable]'))) return;
      if (e.code === 'Space') { e.preventDefault(); setRunning(x => !x); }
      else if (e.key.toLowerCase() === 'r') { clock.current = 0; setEpoch(n => n + 1); setRunning(false); }
    }
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  }, [revealed]);

  function save() {
    try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({left, right, conditions, tick: pair.tick})); setNotice('Sesión de cámara guardada.'); }
    catch { setNotice('El navegador no permitió guardar la sesión.'); }
  }
  function load() {
    try {
      const s = parseSnapshot(localStorage.getItem(SNAPSHOT_KEY));
      setLeft(s.left); setRight(s.right); setConditions(s.conditions);
      clock.current = s.tick; setEpoch(e => e + 1); setRunning(false); setNotice('Sesión recuperada en pausa.');
    } catch (e) { setNotice(e instanceof Error ? e.message : 'No se pudo recuperar la sesión.'); }
  }
  return {
    choice, setChoice, revealed, running, left, setLeft, right, setRight, conditions, speed, setSpeed, notice, pair,
    reset, reveal, retry, toggle, update, setFuel, save, load,
  };
}
