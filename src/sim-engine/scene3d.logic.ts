/** Lógica pura del laboratorio 3D (RF-25, ADR 0008). Decide qué se dibuja, con qué unidades, de qué fuente y en qué
 * modo declarado. La escena Three.js (`Scene3D.tsx`) solo representa este estado: aquí no hay física nueva. */
import type { EvidenceKind, Run, Scenario, ScenarioSet } from '../data/schema.ts';
import { ENGINE_LIMITS, DEFAULT_CONDITIONS, type Conditions } from './model.ts';

export const MODE_LABELS = {
  datos: 'Visualización de datos experimentales',
  exploratorio: 'Escenario exploratorio',
  validada: 'Simulación física validada: no disponible',
} as const;
export type SceneMode = 'datos' | 'exploratorio';

export type BodyId = 'orbita' | 'tierra' | 'luna' | 'marte';
/** Gravedad superficial con la precisión de la fuente citada (NASA Planetary Fact Sheet - Metric publica un decimal),
 * igual que src/data/scenarios.json. Órbita: microgravedad (~0). */
export const BODIES: Record<BodyId, {label: string; g: number; source: string; color: number}> = {
  orbita: {label: 'Órbita baja (ISS)', g: 0, source: 'NASA · las campañas FLEX y Saffire se realizaron en microgravedad orbital', color: 0x2b6cb0},
  tierra: {label: 'Tierra', g: 9.8, source: 'NASA Planetary Fact Sheet - Metric', color: 0x3f7f5f},
  luna: {label: 'Luna', g: 1.6, source: 'NASA Planetary Fact Sheet - Metric', color: 0x9a9a96},
  marte: {label: 'Marte', g: 3.7, source: 'NASA Planetary Fact Sheet - Metric', color: 0xb5562f},
};

export interface Param { value: number | null; unit: string; kind: EvidenceKind; source: string | null }
export interface SceneState {
  mode: SceneMode; body: BodyId; runId: string | null; scenarioId: string | null; title: string;
  sample: 'gota' | 'tejido' | 'mecha';
  gravity: Param; oxygen: Param; pressure: Param; flow: Param;
}

export const fmt = (x: number) => x.toLocaleString('es-EC', {maximumFractionDigits: 2});

/** Valor publicado de una medición como número positivo y finito; `null` si falta o no es un número. */
export function measurementNumber(run: Run | undefined, key: string): number | null {
  const v = run?.measurements.find(m => m.key === key)?.value;
  const n = v == null ? NaN : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function sceneFromRun(run: Run): SceneState {
  const m = (key: string): Param => {
    const x = run.measurements.find(v => v.key === key);
    if (!x || x.value === null) return {value: null, unit: key === 'flow' ? 'm/s' : key === 'pressure' ? 'kPa' : '%', kind: 'DATO PUBLICADO', source: x ? `${run.id} · ${x.sourceId}` : null};
    const n = x.normalized ?? {value: Number(x.value), unit: x.unit};
    return {value: n.value, unit: n.unit, kind: 'DATO PUBLICADO', source: `${run.id} · ${x.sourceId} (${x.value} ${x.unit})`};
  };
  return {
    mode: 'datos', body: 'orbita', runId: run.id, scenarioId: null, title: `${run.id} · ${run.investigationId}`,
    sample: run.type === 'Gota' ? 'gota' : 'tejido',
    gravity: {value: 0, unit: 'm/s²', kind: 'DATO PUBLICADO', source: BODIES.orbita.source},
    oxygen: m('oxygen'), pressure: m('pressure'), flow: m('flow'),
  };
}

export function sceneFromScenario(s: Scenario, sources: ScenarioSet['sources']): SceneState {
  const p = (x: Scenario['gravity']): Param => ({value: x.value, unit: x.unit, kind: x.assumption ? 'SUPUESTO' : 'DATO PUBLICADO',
    source: x.sourceId ? (sources.find(src => src.id === x.sourceId)?.title ?? x.sourceId) : null});
  const g = s.gravity.value;
  const body: BodyId = g < 0.5 ? 'orbita' : g < 2.5 ? 'luna' : g < 6 ? 'marte' : 'tierra';
  return {mode: 'exploratorio', body, runId: null, scenarioId: s.id, title: s.name, sample: 'mecha',
    gravity: p(s.gravity), oxygen: p(s.oxygen), pressure: p(s.pressure), flow: p(s.flow)};
}

export const RANGES = {
  oxygen: {min: 0, max: 40, label: 'oxígeno', unit: '%'},
  pressure: {min: 0, max: 200, label: 'presión', unit: 'kPa'},
  flow: {min: 0, max: 2, label: 'flujo', unit: 'm/s'},
} as const;
export type EditableKey = keyof typeof RANGES | 'body';

/** Edita un parámetro: valida el rango, lo marca SUPUESTO y pasa la escena a modo exploratorio. */
export function editScene(s: SceneState, key: EditableKey, value: number | BodyId): SceneState {
  if (key === 'body') {
    const b = BODIES[value as BodyId];
    if (!b) throw new RangeError('Cuerpo desconocido.');
    return {...s, mode: 'exploratorio', body: value as BodyId, gravity: {value: b.g, unit: 'm/s²', kind: 'DATO PUBLICADO', source: b.source}};
  }
  const r = RANGES[key];
  const v = value as number;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < r.min || v > r.max) throw new RangeError(`El valor de ${r.label} debe estar entre ${r.min}–${r.max} ${r.unit}.`);
  return {...s, mode: 'exploratorio', [key]: {value: v, unit: r.unit, kind: 'SUPUESTO', source: null}};
}

/** Flecha de gravedad: longitud logarítmica en unidades de escena (0 en microgravedad) y magnitud con unidades. */
export function gravityArrow(g: number) {
  if (g < 0.01) return {length: 0, label: '≈ 0 m/s² · microgravedad'};
  return {length: 0.25 + 0.6 * Math.log10(1 + g), label: `${fmt(g)} m/s²`};
}
export function flowArrow(flow: number | null) {
  if (flow === null) return {length: 0, label: 'flujo no reportado'};
  return {length: Math.min(1.2, 0.15 + 2.5 * flow), label: `${fmt(flow)} m/s`};
}

/** Tejido a escala real en unidades de escena (1 unidad = 10 cm). Sin tamaño publicado se usa un rectángulo genérico
 * de 40 × 50 cm, declarado como tal. */
export function fabricPlane(run: Run | undefined): {width: number; length: number; published: boolean} {
  const w = measurementNumber(run, 'sampleWidth'), l = measurementNumber(run, 'sampleLength');
  return w && l ? {width: w / 10, length: l / 10, published: true} : {width: 4, length: 5, published: false};
}

export interface Sensor { id: string; label: string; kind: EvidenceKind; note: string }
/** Las fuentes integradas no reportan la posición de los sensores: se dibujan en un esquema genérico rotulado SUPUESTO. */
export function sensorLayout(s: SceneState): Sensor[] {
  const note = 'Ubicación esquemática: las fuentes integradas no reportan la posición del sensor.';
  return [
    {id: 'camara', label: 'Cámara de vídeo', kind: 'SUPUESTO', note},
    {id: 'o2', label: 'Sensor de O₂', kind: 'SUPUESTO', note},
    {id: 'presion', label: 'Transductor de presión', kind: 'SUPUESTO', note},
    ...(s.sample === 'tejido' ? [{id: 'flujo', label: 'Anemómetro (flujo de aire)', kind: 'SUPUESTO' as const, note}] : []),
  ];
}

/** Traduce la escena al contrato del motor educativo (`model.ts`), recortando a sus límites declarados. */
export function toEngineConditions(s: SceneState): Conditions {
  const clamp = (v: number, r: {min: number; max: number}) => Math.min(r.max, Math.max(r.min, v));
  return {
    ...DEFAULT_CONDITIONS,
    pressure: clamp(s.pressure.value ?? DEFAULT_CONDITIONS.pressure, ENGINE_LIMITS.pressure),
    oxygen: clamp(s.oxygen.value ?? DEFAULT_CONDITIONS.oxygen, ENGINE_LIMITS.oxygen),
    wind: clamp(s.flow.value ?? 0, ENGINE_LIMITS.wind),
  };
}
