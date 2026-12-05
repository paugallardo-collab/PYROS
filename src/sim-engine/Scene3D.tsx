/** Laboratorio 3D (RF-25, RF-30, RF-31, ADR 0008). Se carga con import() diferido: Three.js no entra en el fragmento principal.
 * Laboratorio completo a escala real (1 unidad = 10 cm) con la llama en volumen calculada por el motor educativo
 * (`lab3d.scene.ts`). Los datos manipulables, la telemetría y las vistas se muestran como un HUD dentro de la escena.
 * La escena solo representa el estado de scene3d.logic.ts y lab3d.logic.ts: cada vista declara su modo y la simulación
 * validada figura como «no disponible». */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Catalog, Run, ScenarioSet } from '../data/schema';
import { EvidenceTag } from '../frontend/EvidenceTag';
import { prefersReducedMotion } from '../frontend/viewmodels/useSimulation';
import { STEPS_PER_SECOND, sampleField } from './model';
import { BODIES, MODE_LABELS, RANGES, editScene, flowArrow, fmt, measurementNumber, gravityArrow, sceneFromRun, sceneFromScenario, toEngineConditions, type BodyId, type EditableKey, type Param, type SceneState } from './scene3d.logic';
import { dropletBurn, flameExtent, flamePalette, labEquipment, labViews } from './lab3d.logic';
import { buildLab, type LabScene, type ViewId } from './lab3d.scene';

const SNAPSHOT_TICK = 5 * STEPS_PER_SECOND;
/** Tamaño de la muestra respecto al publicado: todo se dibuja a escala real (1 unidad = 10 cm). */
export function sampleNote(sample: SceneState['sample'], run: Run | undefined): string {
  if (sample === 'gota') { const d = measurementNumber(run, 'initialDiameter'); return d ? `gota a escala real de ${fmt(d)} mm (diámetro inicial publicado)` : 'gota esquemática de 2 mm (diámetro no reportado)'; }
  if (sample === 'tejido') { const w = measurementNumber(run, 'sampleWidth'), l = measurementNumber(run, 'sampleLength'); return w && l ? `muestra a escala real de ${fmt(w)} × ${fmt(l)} cm (publicada)` : 'muestra de tejido genérica de 40 × 50 cm (tamaño no reportado)'; }
  return 'vela esquemática de 2 cm de diámetro';
}

const num = (v: number, d = 2) => v.toLocaleString('es-EC', {maximumFractionDigits: d});

/** Parámetro del HUD: deslizador para el ajuste rápido y campo exacto con borrador local (se puede vaciar y reescribir).
 * Solo un número finito dentro del rango llega a la escena. */
function ParamControl({name, field, p, step, onCommit}: {name: string; field: keyof typeof RANGES; p: Param; step: number; onCommit: (key: EditableKey, v: number) => void}) {
  const id = useId();
  const [draft, setDraft] = useState(p.value === null ? '' : String(p.value));
  useEffect(() => { setDraft(p.value === null ? '' : String(p.value)); }, [p.value]);
  const r = RANGES[field], label = `${name} (${p.unit})`;
  const reading = p.value === null ? 'no reportado' : `${num(p.value)} ${p.unit}`;
  return <div className="hud-param">
    <div className="hud-param-head"><label htmlFor={id}>{label}</label><output htmlFor={id} className={p.value === null ? 'hud-missing' : ''}>{reading}</output></div>
    <input id={id} type="range" min={r.min} max={r.max} step={step} value={p.value ?? r.min} aria-valuetext={reading}
      onChange={e => onCommit(field, e.target.valueAsNumber)}/>
    <div className="hud-param-foot">
      <input type="number" min={r.min} max={r.max} step={step} value={draft} placeholder="no reportado" aria-label={`${label}, valor exacto`}
        onChange={e => { setDraft(e.target.value); const n = e.target.valueAsNumber; if (Number.isFinite(n)) onCommit(field, n); }}/>
      <span className="hud-kind">{p.kind}</span>
    </div>
  </div>;
}

/** Panel del HUD con su título visible como nombre accesible. */
function HudPanel({title, className, children}: {title: string; className: string; children: ReactNode}) {
  const id = useId();
  return <div className={'hud-panel ' + className} role="group" aria-labelledby={id}><p id={id} className="hud-title">{title}</p>{children}</div>;
}

/** Renderizador por software (SwiftShader, llvmpipe…): se usa el modo de bajo coste. */
function isSoftwareRenderer(renderer: THREE.WebGLRenderer): boolean {
  const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  return /swiftshader|llvmpipe|software/i.test(name);
}

const HUD_BREAK = 760;

function Viewport({state, run, label, onFallback, panels, telemetry}: {state: SceneState; run: Run | undefined; label: string; onFallback: () => void; panels: ReactNode; telemetry: ReactNode}) {
  const host = useRef<HTMLDivElement>(null);
  const hud = useRef<HTMLParagraphElement>(null);
  const view = useRef<{renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera; controls: OrbitControls; environment: THREE.Texture | null; lowPower: boolean; dirty: boolean} | null>(null);
  const lab = useRef<LabScene | null>(null);
  const latest = useRef(state);
  latest.current = state;
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const [paused, setPaused] = useState(reduced);
  const [active, setActive] = useState<ViewId | null>('recipiente');
  const clock = useRef({elapsed: reduced ? 2 : 0, paused: reduced});
  clock.current.paused = paused;
  const views = useMemo(() => labViews(state, run), [state, run]);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({antialias: true, powerPreference: 'high-performance'}); } catch { onFallback(); return; }
    const lowPower = isSoftwareRenderer(renderer);
    // Con renderizador por software, el trazado de la llama a pantalla completa es caro: se dibuja a media resolución.
    renderer.setPixelRatio(lowPower ? 0.5 : Math.min(2, window.devicePixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !lowPower; renderer.shadowMap.type = THREE.PCFShadowMap;
    let environment: THREE.Texture | null = null;
    if (!lowPower) { const pmrem = new THREE.PMREMGenerator(renderer); environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; pmrem.dispose(); }
    const camera = new THREE.PerspectiveCamera(45, 1, 0.005, 3000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !reduced;
    controls.minDistance = 0.08; controls.maxDistance = 13;
    // La cámara se queda dentro del módulo, delante del rack.
    controls.minAzimuthAngle = -Math.PI * 0.45; controls.maxAzimuthAngle = Math.PI * 0.45;
    controls.maxPolarAngle = Math.PI * 0.62;
    el.append(renderer.domElement);
    renderer.domElement.setAttribute('aria-hidden', 'true');
    const v = {renderer, camera, controls, environment, lowPower, dirty: true};
    view.current = v;
    const onChange = () => { v.dirty = true; };
    const onStart = () => setActive(null);
    controls.addEventListener('change', onChange);
    controls.addEventListener('start', onStart);
    // Con el HUD superpuesto la escena necesita altura; en anchos estrechos el HUD baja bajo la escena.
    const resize = () => {
      const w = el.clientWidth, h = w < HUD_BREAK ? Math.max(340, Math.round(w * 0.62)) : Math.min(760, Math.max(540, Math.round(w * 0.58)));
      renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); v.dirty = true;
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(el);
    const lost = (e: Event) => { e.preventDefault(); onFallback(); };
    renderer.domElement.addEventListener('webglcontextlost', lost);
    // Render bajo demanda: solo cuando la cámara se mueve o el motor avanza un paso (1/12 s).
    let frame = 0, last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (!clock.current.paused) clock.current.elapsed += dt;
      controls.update();
      const l = lab.current;
      if (l) {
        const step = l.update(clock.current.elapsed);
        if (step.changed && hud.current) hud.current.textContent = step.hud;
        if (step.changed || v.dirty) { l.frame(camera); renderer.render(l.scene, camera); v.dirty = false; }
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame); ro.disconnect();
      controls.removeEventListener('change', onChange); controls.removeEventListener('start', onStart);
      renderer.domElement.removeEventListener('webglcontextlost', lost);
      controls.dispose(); environment?.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); view.current = null;
    };
  }, [onFallback, reduced]);
  const go = useCallback((id: ViewId) => {
    const v = view.current, l = lab.current;
    if (!v || !l) return;
    const pose = l.views[id];
    v.camera.fov = pose.fov; v.camera.updateProjectionMatrix(); v.renderer.toneMappingExposure = pose.exposure;
    v.camera.position.set(...pose.position); v.controls.target.set(...pose.target); v.controls.update(); v.dirty = true;
    setActive(id);
  }, []);
  // El laboratorio se construye por cuerpo y muestra; cambiar un parámetro solo actualiza la llama y los vectores.
  const build = `${state.body}:${state.sample}:${state.runId ?? state.scenarioId}`;
  const framing = `${state.sample}:${state.runId ?? state.scenarioId}`;
  const lastFraming = useRef('');
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const l = buildLab(latest.current, run, v.environment, v.lowPower);
    lab.current = l;
    const first = l.update(clock.current.elapsed);
    if (hud.current) hud.current.textContent = first.hud;
    // Cambiar de muestra o de corrida recoloca la cámara; cambiar de entorno conserva el punto de vista.
    if (lastFraming.current !== framing) { lastFraming.current = framing; go('recipiente'); }
    v.dirty = true;
    return () => { if (lab.current === l) lab.current = null; l.dispose(); };
  }, [build, framing, run, go]);
  useEffect(() => { lab.current?.setState(state); if (view.current) view.current.dirty = true; }, [state]);
  return <div className="scene3d-view">
    <div className={'scene3d-stage' + (active === 'video' ? ' is-video' : '')}>
      <div ref={host} className="scene3d-canvas" role="img" aria-label={label}/>
      {active === 'video' && <div className="hud-visor" aria-hidden="true"><span className="hud-rec">REC · CAM 1</span><span className="hud-fov">campo de visión {views.video.fov}°</span></div>}
      <div className="hud">
        {panels}
        <HudPanel title="Telemetría" className="hud-telemetria">
          {telemetry}
          <p ref={hud} className="scene3d-hud" aria-hidden="true"/>
        </HudPanel>
        <HudPanel title="Vista" className="hud-vistas">
          <div className="hud-buttons">
            {(Object.keys(views) as ViewId[]).map(id => <button key={id} type="button" className="hud-btn" aria-pressed={active === id} onClick={() => go(id)}>{views[id].label}</button>)}
            <button type="button" className="hud-btn hud-btn-clock" aria-pressed={paused} onClick={() => setPaused(p => !p)}>{paused ? 'Reanudar' : 'Pausar'}</button>
          </div>
          <p className="hud-hint">Arrastra para girar · rueda para acercar</p>
        </HudPanel>
      </div>
    </div>
  </div>;
}

function ParamRow({label, p}: {label: string; p: SceneState['oxygen']}) {
  return <tr><th scope="row">{label}</th><td>{p.value === null ? <span className="missing">no reportado</span> : `${p.value.toLocaleString('es-EC', {maximumFractionDigits: 3})} ${p.unit}`}</td><td><EvidenceTag kind={p.kind}/></td><td className="note">{p.source ?? 'Editado en este escenario'}</td></tr>;
}

export default function Lab3D({catalog, scenarios}: {catalog: Catalog; scenarios: ScenarioSet}) {
  const [origin, setOrigin] = useState(`run:${catalog.runs[0].id}`);
  const base = useMemo(() => {
    const [kind, id] = origin.split(':');
    if (kind === 'run') return sceneFromRun(catalog.runs.find(r => r.id === id)!);
    return sceneFromScenario(scenarios.scenarios.find(s => s.id === id)!, scenarios.sources);
  }, [origin, catalog, scenarios]);
  const [state, setState] = useState(base);
  const [error, setError] = useState('');
  useEffect(() => { setState(base); setError(''); }, [base]);
  // Sin sonda previa: si el navegador no crea el renderizador WebGL o pierde el contexto, `Viewport` pide la tabla.
  const [fallback, setFallback] = useState(false);
  const onFallback = useCallback(() => setFallback(true), []);
  const run = state.runId ? catalog.runs.find(r => r.id === state.runId) : undefined;
  const note = sampleNote(state.sample, run);
  // La plataforma publicada solo describe la corrida en su entorno real (órbita); en otro cuerpo el hábitat es esquemático.
  const platform = run && state.body === 'orbita' ? (catalog.investigations.find(i => i.id === run.investigationId)?.platform ?? 'plataforma no reportada') : 'hábitat esquemático';
  const edit = (key: EditableKey, value: number | BodyId) => { try { setState(s => editScene(s, key, value)); setError(''); } catch (e) { setError((e as Error).message); } };
  const g = gravityArrow(state.gravity.value ?? 0), f = flowArrow(state.flow.value);
  const equipment = labEquipment(state);
  // Descripción accesible con el campo del motor en t = 5 s: no cambia con cada paso de la animación.
  const snapshot = useMemo(() => sampleField(toEngineConditions(state), state.gravity.value ?? 0, SNAPSHOT_TICK), [state]);
  const burn = state.sample === 'gota' ? dropletBurn(run, 0) : null;
  const size = flameExtent(state, run, null), palette = flamePalette(run);
  const label = `Escena 3D: laboratorio completo en ${BODIES[state.body].label}, ${platform}, ${state.sample === 'tejido' ? 'túnel de flujo' : 'cámara de combustión'} con ${note}. ${snapshot.extinguished ? 'Sin llama: oxígeno por debajo del umbral educativo.' : `Llama en volumen del motor educativo, relación alto/ancho ${snapshot.aspect.toFixed(2)} en t = 5 s.`}`;
  const panels = <>
    <HudPanel title="Misión" className="hud-mision">
      <label className="hud-field">Partir de<select value={origin} onChange={e => setOrigin(e.target.value)}>
        <optgroup label="Ensayos publicados (datos)">{catalog.runs.map(r => <option key={r.id} value={`run:${r.id}`}>{r.id} · {r.title}</option>)}</optgroup>
        <optgroup label="Plantillas de escenario (exploratorio)">{scenarios.scenarios.map(s => <option key={s.id} value={`sc:${s.id}`}>{s.name}</option>)}</optgroup>
      </select></label>
      <label className="hud-field">Entorno<select value={state.body} onChange={e => edit('body', e.target.value as BodyId)}>
        {(Object.keys(BODIES) as BodyId[]).map(b => <option key={b} value={b}>{BODIES[b].label} · {gravityArrow(BODIES[b].g).label}</option>)}</select></label>
    </HudPanel>
    <HudPanel title="Parámetros" className="hud-parametros">
      <ParamControl name="Oxígeno" field="oxygen" p={state.oxygen} step={0.5} onCommit={edit}/>
      <ParamControl name="Presión" field="pressure" p={state.pressure} step={0.5} onCommit={edit}/>
      <ParamControl name="Flujo de aire" field="flow" p={state.flow} step={0.05} onCommit={edit}/>
      {error && <p className="hud-error" role="alert">{error}</p>}
      <button type="button" className="hud-btn hud-btn-wide" onClick={() => { setState(base); setError(''); }}>Restaurar {base.runId ?? 'plantilla'}</button>
    </HudPanel>
  </>;
  const telemetry = <ul className="hud-readings">
    <li><span className="hud-sw hud-sw-g" aria-hidden="true"/>Gravedad: {g.label}</li>
    <li><span className="hud-sw hud-sw-f" aria-hidden="true"/>Flujo de aire: {f.label}</li>
  </ul>;
  return <section className="panel lab3d" aria-labelledby="lab3d-title">
    <div className="panel-top"><h2 id="lab3d-title">Laboratorio 3D</h2>
      <p className="modes" aria-live="polite"><span className={'mode mode-' + state.mode}>{MODE_LABELS[state.mode]}</span> <span className="mode mode-off">{MODE_LABELS.validada}</span></p></div>
    {fallback ? <>
      <p className="notice" role="status">Este navegador no ofrece WebGL: se muestran los parámetros de la escena en tabla. Las cámaras 2D siguen disponibles con Canvas 2D.</p>
      <div className="hud hud-static">{panels}<HudPanel title="Telemetría" className="hud-telemetria">{telemetry}</HudPanel></div>
    </> : <Viewport state={state} run={run} label={label} onFallback={onFallback} panels={panels} telemetry={telemetry}/>}
    <ul className="legend3d">
      <li><span className="sw sw-s"/> Escala real, 1 unidad = 10 cm: la barra blanca del banco mide 10 cm{state.sample === 'gota' ? ' y la de junto a la gota, 1 cm' : ''}; {note}.</li>
      <li>Vectores: gravedad en amarillo y flujo de aire en celeste, proporcionales a su valor.</li>
      <li>Llama en volumen: campo del motor educativo paso a paso (1/12 s), {size.mode === 'revolucion' ? 'girado alrededor del eje vertical' : 'extruido a lo ancho de la muestra'}. Tamaño: {size.note} <EvidenceTag kind={size.kind}/>; {palette.note} <EvidenceTag kind={palette.kind}/>. No es un modelo validado de combustión.</li>
      {burn && <li>Gota: ley d² con la tasa publicada de {fmt(measurementNumber(run, 'burnRate') ?? 0)} mm²/s hasta el diámetro de extinción publicado de {fmt(measurementNumber(run, 'extinctionDiameter') ?? 0)} mm <EvidenceTag kind="DATO PUBLICADO"/>. Dura {fmt(burn.duration)} s; el catálogo publica {fmt(burn.publishedBurnTime ?? 0)} s.</li>}
      {state.sample === 'tejido' && <li>Posición de la llama sobre la muestra y zona quemada: esquemáticas, porque el catálogo no reporta la velocidad de propagación <EvidenceTag kind="SUPUESTO"/>.</li>}
      <li>«Cámara de vídeo» muestra lo que ve la cámara dibujada a través de la ventana; su posición es esquemática <EvidenceTag kind="SUPUESTO"/>.</li>
    </ul>
    <div className="table-scroll"><table className="breakdown"><caption>Parámetros de la escena: {state.title}</caption>
      <thead><tr><th>Parámetro</th><th>Valor</th><th>Origen</th><th>Fuente</th></tr></thead>
      <tbody><ParamRow label="Gravedad" p={state.gravity}/><ParamRow label="Oxígeno" p={state.oxygen}/><ParamRow label="Presión" p={state.pressure}/><ParamRow label="Flujo de aire" p={state.flow}/></tbody></table></div>
    <details><summary>Equipo y sensores ({equipment.length}) · geometría esquemática</summary><ul>{equipment.map(s => <li key={s.id}><EvidenceTag kind={s.kind}/> {s.label}. {s.note}</li>)}</ul></details>
    <p className="body-note">Gráficas del ensayo: {run ? `ninguna tabla experimental PSI de ${run.investigationId} está ingerida todavía (ver «Datos PSI»); cuando se ingiera, sus columnas se podrán graficar desde allí.` : 'una plantilla no tiene tabla experimental.'}</p>
  </section>;
}
